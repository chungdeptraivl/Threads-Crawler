import type { BrowserContext, Page, Response } from 'playwright';
import { BROWSER_DEFAULTS, THREADS, THREADS_PAGE_MARKERS } from '../config/constants.js';
import type { ExtractedPost } from '../models/post.model.js';
import type { PageCrawlStatus } from '../models/page.model.js';
import { errorMessage, logger } from '../utils/logger.js';
import { isTransientError, retry, sleep } from '../utils/retry.js';
import { extractPostCode } from '../utils/url-normalizer.js';
import { extractHasNextPage, extractPostsFromDocuments, parsePayload } from './post-extractor.js';
import { extractFollowers, extractPostMetrics, parseViews } from './metrics-extractor.js';
import type { PostMetrics } from '../models/metrics.model.js';
import type { BrowserManager } from './browser.js';

export interface ProfileCrawlOptions {
  maxPosts: number;
  maxScrolls: number;
  navTimeoutMs: number;
  /**
   * Receives each newly discovered batch of posts in feed order (newest first).
   * Return false to stop loading older posts (incremental crawling).
   */
  onPosts?: (batch: ExtractedPost[]) => boolean;
}

export interface ProfileCrawlResult {
  status: PageCrawlStatus;
  posts: ExtractedPost[];
  message: string;
}

export interface PostFetchResult {
  status: 'OK' | 'LOGIN_REQUIRED' | 'NOT_FOUND' | 'ERROR';
  post: ExtractedPost | null;
  message: string;
}

/** Collects post JSON from data islands and network responses, preserving arrival order. */
class PostCollector {
  readonly posts: ExtractedPost[] = [];
  private readonly seen = new Set<string>();
  private readonly queue: unknown[][] = [];
  private readonly pending = new Set<Promise<void>>();
  hasNextPage: boolean | undefined;

  constructor(private readonly author: string) {}

  onResponse = (response: Response): void => {
    if (!response.url().includes(THREADS_PAGE_MARKERS.graphqlUrlFragment) || !response.ok()) return;
    const task = response
      .text()
      .then((text) => {
        if (text.includes(THREADS_PAGE_MARKERS.postPayloadMarker)) this.queue.push(parsePayload(text));
      })
      .catch(() => undefined) // response bodies of navigated-away pages are unavailable; harmless
      .finally(() => this.pending.delete(task));
    this.pending.add(task);
  };

  async settle(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }

  /** Adds documents in order and returns the posts that were not seen before. */
  ingest(docs: unknown[]): ExtractedPost[] {
    const fresh: ExtractedPost[] = [];
    for (const post of extractPostsFromDocuments(docs, this.author)) {
      if (this.seen.has(post.postId)) continue;
      this.seen.add(post.postId);
      this.posts.push(post);
      fresh.push(post);
    }
    const hasNext = extractHasNextPage(docs);
    if (hasNext !== undefined) this.hasNextPage = hasNext;
    return fresh;
  }

  /** Ingests the network payloads that arrived since the last call. */
  async flush(): Promise<ExtractedPost[]> {
    await this.settle();
    const docs = this.queue.splice(0, this.queue.length).flat();
    return docs.length > 0 ? this.ingest(docs) : [];
  }
}

async function readEmbeddedDocuments(page: Page, contains: string = THREADS_PAGE_MARKERS.postPayloadMarker): Promise<unknown[]> {
  const texts = await page.$$eval(
    THREADS_PAGE_MARKERS.embeddedJsonSelector,
    (els, marker) => els.map((e) => e.textContent ?? '').filter((t) => t.includes(marker)),
    contains,
  );
  return texts.flatMap((t) => parsePayload(t));
}

function isLoginUrl(url: string): boolean {
  try {
    return new URL(url).pathname.startsWith(THREADS_PAGE_MARKERS.loginPathPrefix);
  } catch {
    return false;
  }
}

async function dialogVisible(page: Page): Promise<boolean> {
  return page
    .locator(THREADS_PAGE_MARKERS.dialogSelector)
    .first()
    .isVisible()
    .catch(() => false);
}

/** A blocking login dialog, or the inline "Log in to see more from <user>" prompt at the end of the feed. */
async function loginPromptVisible(page: Page): Promise<boolean> {
  if (await dialogVisible(page)) return true;
  return page
    .getByText(THREADS_PAGE_MARKERS.loginToSeeMoreText)
    .first()
    .isVisible()
    .catch(() => false);
}

export class PageCrawler {
  constructor(private readonly browser: BrowserManager) {}

  private async open(context: BrowserContext, navTimeoutMs: number): Promise<Page> {
    const page = await context.newPage();
    page.setDefaultTimeout(navTimeoutMs);
    return page;
  }

  private async navigate(page: Page, url: string, navTimeoutMs: number): Promise<void> {
    await retry(
      async () => {
        const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: navTimeoutMs });
        const status = res?.status() ?? 0;
        if (status >= 500 || status === 429) {
          throw Object.assign(new Error(`Threads responded with HTTP ${status}`), { status });
        }
      },
      {
        retries: 2,
        baseDelayMs: 5_000,
        maxDelayMs: 30_000,
        shouldRetry: isTransientError,
        onRetry: (err, attempt) => logger.warn({ url, attempt, err: errorMessage(err) }, 'Navigation failed, retrying'),
      },
    );
    await sleep(BROWSER_DEFAULTS.settleMs);
  }

  /** Crawls a profile feed from newest to oldest within the limits. */
  async crawlProfile(target: { url: string; username: string }, opts: ProfileCrawlOptions): Promise<ProfileCrawlResult> {
    const context = await this.browser.newContext();
    const collector = new PostCollector(target.username);
    try {
      const page = await this.open(context, opts.navTimeoutMs);
      page.on('response', collector.onResponse);
      await this.navigate(page, target.url, opts.navTimeoutMs);

      if (isLoginUrl(page.url())) {
        return {
          status: 'LOGIN_REQUIRED',
          posts: [],
          message: this.browser.authenticated
            ? 'Threads redirected to login although a session was provided: the session expired or the profile does not exist / is private.'
            : 'Threads redirected to login: the profile does not exist, is private, or Threads requires login for it.',
        };
      }

      let wantMore = true;
      const deliver = (batch: ExtractedPost[]): void => {
        if (batch.length > 0 && opts.onPosts && wantMore) wantMore = opts.onPosts(batch);
      };

      // Server-rendered posts are the top of the feed; network pages come after them.
      deliver(collector.ingest(await readEmbeddedDocuments(page)));
      deliver(await collector.flush());

      let loginWall = false;
      let promptDismissed = false;
      let idleSteps = 0;
      for (let step = 0; step < opts.maxScrolls; step++) {
        if (!wantMore || collector.posts.length >= opts.maxPosts || collector.hasNextPage === false) break;

        if (await dialogVisible(page)) {
          if (promptDismissed) {
            // The prompt came back and blocks the feed: this is Threads' login wall. Stop safely.
            loginWall = true;
            break;
          }
          // A dismissible sign-up prompt; close it like a visitor would (Escape). Never fill or bypass login.
          await page.keyboard.press('Escape');
          promptDismissed = true;
          await sleep(1_000);
          if (await dialogVisible(page)) {
            loginWall = true;
            break;
          }
        }

        await page.mouse.move(BROWSER_DEFAULTS.viewport.width / 2, BROWSER_DEFAULTS.viewport.height / 2);
        await page.mouse.wheel(0, BROWSER_DEFAULTS.scrollStepPx);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await sleep(BROWSER_DEFAULTS.scrollWaitMs);

        const fresh = await collector.flush();
        deliver(fresh);
        if (fresh.length > 0) {
          idleSteps = 0;
          continue;
        }
        if (await loginPromptVisible(page)) {
          loginWall = true;
          break;
        }
        idleSteps++;
        if (idleSteps >= 3) break; // nothing new after several attempts: end of reachable feed
      }
      // Feed says there are older posts but none could be loaded: that is the login wall too.
      if (!loginWall && wantMore && collector.hasNextPage === true && collector.posts.length < opts.maxPosts && idleSteps >= 3) {
        loginWall = true;
      }

      const posts = collector.posts.slice(0, opts.maxPosts);
      if (posts.length === 0) {
        const postLinks = await page.locator(THREADS_PAGE_MARKERS.postLinkSelector).count().catch(() => 0);
        if (postLinks > 0) {
          return {
            status: 'STRUCTURE_CHANGED',
            posts,
            message: `Page shows ${postLinks} post links but no post data could be parsed: Threads' data format changed, update post-extractor.ts.`,
          };
        }
        if (loginWall || (await dialogVisible(page))) {
          return { status: 'LOGIN_WALL', posts, message: 'Threads shows a login wall before any post could be read.' };
        }
        return { status: 'NO_POSTS', posts, message: 'The profile has no visible posts.' };
      }
      if (loginWall) {
        return {
          status: 'LOGIN_WALL',
          posts,
          message: `Collected ${posts.length} newest posts; Threads requires login to load older posts. Stopped safely.`,
        };
      }
      const why = !wantMore
        ? 'incremental stop (reached already-stored posts)'
        : posts.length >= opts.maxPosts
          ? `limit CRAWLER_MAX_POSTS=${opts.maxPosts}`
          : collector.hasNextPage === false
            ? 'end of feed'
            : 'no more posts loaded';
      return { status: 'SUCCESS', posts, message: `Collected ${posts.length} posts (${why}).` };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  /** Loads a single post page (used to refresh incomplete posts whose media URLs may have expired). */
  async fetchPost(postUrl: string, authorUsername: string, navTimeoutMs: number): Promise<PostFetchResult> {
    const code = extractPostCode(postUrl);
    if (!code) return { status: 'ERROR', post: null, message: `Invalid post URL: ${postUrl}` };
    const context = await this.browser.newContext();
    const collector = new PostCollector(authorUsername);
    try {
      const page = await this.open(context, navTimeoutMs);
      page.on('response', collector.onResponse);
      await this.navigate(page, postUrl, navTimeoutMs);
      if (isLoginUrl(page.url())) return { status: 'LOGIN_REQUIRED', post: null, message: 'Threads redirected to login' };
      collector.ingest(await readEmbeddedDocuments(page));
      await collector.flush();
      const post = collector.posts.find((p) => p.code === code) ?? null;
      return post
        ? { status: 'OK', post, message: '' }
        : { status: 'NOT_FOUND', post: null, message: 'Post not found (deleted, or no longer public)' };
    } catch (err) {
      return { status: 'ERROR', post: null, message: errorMessage(err) };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  /** Reads the public counters of a post: likes, replies, reposts… from its data, views from the page text. */
  async fetchPostMetrics(
    postUrl: string,
    navTimeoutMs: number,
  ): Promise<{ status: PostFetchResult['status']; metrics: PostMetrics | null; message: string }> {
    const code = extractPostCode(postUrl);
    if (!code) return { status: 'ERROR', metrics: null, message: `Invalid post URL: ${postUrl}` };
    const context = await this.browser.newContext();
    try {
      const page = await this.open(context, navTimeoutMs);
      await this.navigate(page, postUrl, navTimeoutMs);
      if (isLoginUrl(page.url())) return { status: 'LOGIN_REQUIRED', metrics: null, message: 'Threads redirected to login' };
      const metrics = extractPostMetrics(await readEmbeddedDocuments(page), code);
      if (!metrics) return { status: 'NOT_FOUND', metrics: null, message: 'Post not found (deleted, or no longer public)' };
      const views = await page
        .getByText(THREADS_PAGE_MARKERS.viewsText)
        .first()
        .innerText({ timeout: 3_000 })
        .catch(() => '');
      return { status: 'OK', metrics: { ...metrics, views: parseViews(views) }, message: '' };
    } catch (err) {
      return { status: 'ERROR', metrics: null, message: errorMessage(err) };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  /** Follower count of a public profile, or null when the profile is not public. */
  async fetchFollowers(username: string, navTimeoutMs: number): Promise<number | null> {
    const context = await this.browser.newContext();
    try {
      const page = await this.open(context, navTimeoutMs);
      await this.navigate(page, `${THREADS.canonicalOrigin}/@${username}`, navTimeoutMs);
      if (isLoginUrl(page.url())) return null;
      return extractFollowers(await readEmbeddedDocuments(page, '"follower_count"'), username);
    } finally {
      await context.close().catch(() => undefined);
    }
  }
}
