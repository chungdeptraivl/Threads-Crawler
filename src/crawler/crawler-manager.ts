import type { ExtractedPost, PostRecord, StoredPost } from '../models/post.model.js';
import type { PageConfig, PageCrawlStatus, PageRunSummary } from '../models/page.model.js';
import {
  IncrementalStopTracker,
  PostIndex,
  buildRecord,
  decide,
  type MediaStoreOutcome,
} from '../services/deduplication.service.js';
import type { LogEntry, PageStore, PostStore, RunLogStore } from '../services/google-sheets.service.js';
import type { StoreMediaResult } from '../services/media-storage.service.js';
import { errorMessage, logger } from '../utils/logger.js';
import { normalizePageUrl } from '../utils/url-normalizer.js';
import type { PostFetchResult, ProfileCrawlOptions, ProfileCrawlResult } from './page-crawler.js';

/** What the manager needs from the browser crawler. */
export interface ProfileCrawler {
  crawlProfile(target: { url: string; username: string }, opts: ProfileCrawlOptions): Promise<ProfileCrawlResult>;
  fetchPost(postUrl: string, authorUsername: string, navTimeoutMs: number): Promise<PostFetchResult>;
}

export interface MediaStorer {
  storePostMedia(pageUsername: string, postId: string, media: ExtractedPost['media']): Promise<StoreMediaResult>;
}

export interface CrawlerManagerOptions {
  maxPosts: number;
  stopAfterExisting: number;
  maxScrolls: number;
  pageConcurrency: number;
  retryIncompleteLimit: number;
  navTimeoutMs: number;
  driveEnabled: boolean;
  /** Rows written to Sheets per batch (progress is saved after every batch). */
  saveBatchSize?: number;
}

export interface CrawlerManagerDeps {
  crawler: ProfileCrawler;
  posts: PostStore;
  pages: PageStore;
  logs: RunLogStore;
  media?: MediaStorer;
  now?: () => Date;
}

export interface RunResult {
  startedAt: string;
  finishedAt: string;
  pages: PageRunSummary[];
}

/** Page statuses that are not failures of the crawler itself. */
const OK_STATUSES: ReadonlySet<PageCrawlStatus> = new Set(['SUCCESS', 'LOGIN_WALL', 'NO_POSTS']);

export class CrawlerManager {
  private readonly now: () => Date;

  constructor(
    private readonly opts: CrawlerManagerOptions,
    private readonly deps: CrawlerManagerDeps,
  ) {
    this.now = deps.now ?? (() => new Date());
    if (opts.driveEnabled && !deps.media) throw new Error('Drive is enabled but no media storage was provided');
  }

  async run(seedPages: string[]): Promise<RunResult> {
    const startedAt = this.now().toISOString();
    const allPages = await this.deps.pages.syncPages(seedPages);
    const active = allPages.filter((p) => p.status === 'ACTIVE');
    logger.info({ configured: allPages.length, active: active.length }, 'Pages loaded from CONFIG');

    const index = new PostIndex(await this.deps.posts.loadPosts());
    logger.info({ storedPosts: index.all().length }, 'Existing posts loaded from POSTS');

    const summaries: PageRunSummary[] = [];
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < active.length) {
        const page = active[next++]!;
        summaries.push(await this.runPage(page, index));
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.opts.pageConcurrency, Math.max(active.length, 1)) }, worker));

    const finishedAt = this.now().toISOString();
    const totals = summaries.reduce(
      (t, s) => ({
        found: t.found + s.postsFound,
        added: t.added + s.postsNew,
        updated: t.updated + s.postsUpdated,
        skipped: t.skipped + s.postsSkipped,
        errors: t.errors + s.errors.length,
      }),
      { found: 0, added: 0, updated: 0, skipped: 0, errors: 0 },
    );
    const failed = summaries.filter((s) => !OK_STATUSES.has(s.status)).length;
    await this.safeLog([
      {
        timestamp: finishedAt,
        pageUrl: '*',
        action: 'RUN_SUMMARY',
        postsFound: totals.found,
        postsNew: totals.added,
        postsUpdated: totals.updated,
        postsSkipped: totals.skipped,
        errors: `${totals.errors} post error(s); ${failed}/${summaries.length} page(s) failed; started ${startedAt}`,
        executionStatus: active.length === 0 ? 'NO_ACTIVE_PAGES' : failed === 0 ? 'SUCCESS' : failed === summaries.length ? 'FAILED' : 'PARTIAL',
      },
    ]);
    return { startedAt, finishedAt, pages: summaries };
  }

  private async runPage(page: PageConfig, index: PostIndex): Promise<PageRunSummary> {
    const summary: PageRunSummary = {
      pageUrl: page.pageUrl,
      username: page.username,
      status: 'ERROR',
      postsFound: 0,
      postsNew: 0,
      postsUpdated: 0,
      postsSkipped: 0,
      errors: [],
      message: '',
    };
    const log = logger.child({ page: page.username || page.pageUrl });
    try {
      const target = normalizePageUrl(page.pageUrl);
      summary.username = target.username;
      log.info('Crawling page');

      const tracker = new IncrementalStopTracker(this.opts.stopAfterExisting);
      const result = await this.deps.crawler.crawlProfile(target, {
        maxPosts: this.opts.maxPosts,
        maxScrolls: this.opts.maxScrolls,
        navTimeoutMs: this.opts.navTimeoutMs,
        onPosts: (batch) => {
          for (const p of batch) tracker.observe(p, decide(p, index, this.opts.driveEnabled).action === 'SKIP');
          return !tracker.shouldStop;
        },
      });
      summary.status = result.status;
      summary.message = result.message;
      summary.postsFound = result.posts.length;
      log.info({ status: result.status, found: result.posts.length }, result.message);

      await this.processPosts(target.username, result.posts, index, summary);

      if (OK_STATUSES.has(result.status) || result.status === 'LOGIN_REQUIRED') {
        const seen = new Set(result.posts.map((p) => p.postId));
        await this.retryIncomplete(target.username, index, seen, summary);
      }
    } catch (err) {
      summary.status = 'ERROR';
      summary.message = errorMessage(err);
      log.error({ err: summary.message }, 'Page crawl failed');
    }

    const finishedAt = this.now().toISOString();
    try {
      await this.deps.pages.updatePage(page.pageUrl, {
        lastCrawledAt: finishedAt,
        totalPosts: index.countForPage(summary.username),
        lastCrawlStatus: `${summary.status}: ${summary.message}`,
      });
    } catch (err) {
      log.error({ err: errorMessage(err) }, 'Could not update CONFIG row');
    }
    await this.safeLog([
      {
        timestamp: finishedAt,
        pageUrl: page.pageUrl,
        action: 'CRAWL_PAGE',
        postsFound: summary.postsFound,
        postsNew: summary.postsNew,
        postsUpdated: summary.postsUpdated,
        postsSkipped: summary.postsSkipped,
        errors: [summary.status === 'SUCCESS' ? '' : summary.message, ...summary.errors].filter(Boolean).join(' | '),
        executionStatus: summary.status,
      },
    ]);
    log.info(
      { status: summary.status, new: summary.postsNew, updated: summary.postsUpdated, skipped: summary.postsSkipped, errors: summary.errors.length },
      'Page done',
    );
    return summary;
  }

  /** Applies the dedup rules to crawled posts and saves them in batches. */
  private async processPosts(pageUsername: string, posts: ExtractedPost[], index: PostIndex, summary: PageRunSummary): Promise<void> {
    const batchSize = this.opts.saveBatchSize ?? 10;
    let inserts: PostRecord[] = [];
    let updates: StoredPost[] = [];

    const flush = async (): Promise<void> => {
      if (inserts.length === 0 && updates.length === 0) return;
      const saved = await this.deps.posts.savePosts({ inserts, updates });
      for (const s of saved) index.put(s);
      inserts = [];
      updates = [];
    };

    for (const post of posts) {
      const decision = decide(post, index, this.opts.driveEnabled);
      if (decision.action === 'SKIP') {
        summary.postsSkipped++;
        continue;
      }
      const record = await this.buildWithMedia(pageUsername, post, decision.existing?.record, summary);
      if (decision.existing) {
        updates.push({ record, rowNumber: decision.existing.rowNumber });
        summary.postsUpdated++;
      } else {
        inserts.push(record);
        summary.postsNew++;
      }
      // Index immediately so a duplicate later in the same run is not inserted twice.
      index.put({ record, rowNumber: decision.existing?.rowNumber ?? -1 });
      if (inserts.length + updates.length >= batchSize) await flush();
    }
    await flush();
  }

  private async buildWithMedia(
    pageUsername: string,
    post: ExtractedPost,
    existing: PostRecord | undefined,
    summary: PageRunSummary,
  ): Promise<PostRecord> {
    let mediaOutcome: MediaStoreOutcome | undefined;
    if (this.opts.driveEnabled && this.deps.media && post.media.length > 0) {
      try {
        mediaOutcome = await this.deps.media.storePostMedia(pageUsername, post.postId, post.media);
      } catch (err) {
        mediaOutcome = { driveUrls: [], errors: [`Drive: ${errorMessage(err)}`] };
      }
    }
    const record = buildRecord({
      pageUsername,
      post,
      existing,
      crawledAt: this.now().toISOString(),
      driveEnabled: this.opts.driveEnabled,
      mediaOutcome,
    });
    if (record.crawlStatus !== 'COMPLETE') summary.errors.push(`${post.code}: ${record.errorMessage}`);
    return record;
  }

  /** Re-fetches stored posts that are still incomplete and were not in this crawl (CASE 3/4/5). */
  private async retryIncomplete(pageUsername: string, index: PostIndex, seen: Set<string>, summary: PageRunSummary): Promise<void> {
    if (this.opts.retryIncompleteLimit <= 0) return;
    const candidates = index
      .incompleteForPage(pageUsername, this.opts.driveEnabled)
      .filter((s) => !seen.has(s.record.postId))
      .slice(0, this.opts.retryIncompleteLimit);
    if (candidates.length === 0) return;
    logger.info({ page: pageUsername, count: candidates.length }, 'Retrying incomplete posts');

    const refreshed: ExtractedPost[] = [];
    for (const stored of candidates) {
      const res = await this.deps.crawler.fetchPost(stored.record.postUrl, pageUsername, this.opts.navTimeoutMs);
      if (res.status === 'OK' && res.post) {
        refreshed.push(res.post);
      } else if (res.status === 'LOGIN_REQUIRED') {
        summary.errors.push('retry: Threads requires login for post pages; stopped retrying');
        break;
      } else {
        summary.errors.push(`retry ${stored.record.postUrl}: ${res.message}`);
      }
    }
    await this.processPosts(pageUsername, refreshed, index, summary);
  }

  private async safeLog(entries: LogEntry[]): Promise<void> {
    try {
      await this.deps.logs.appendLogs(entries);
    } catch (err) {
      logger.error({ err: errorMessage(err) }, 'Could not write to the LOGS sheet');
    }
  }
}
