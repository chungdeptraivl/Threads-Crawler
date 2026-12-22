import { chromium, type Browser, type BrowserContext } from 'playwright';
import { BROWSER_DEFAULTS } from '../config/constants.js';
import { logger } from '../utils/logger.js';

type StorageState = Exclude<Parameters<Browser['newContext']>[0], undefined>['storageState'];

export interface BrowserOptions {
  headless: boolean;
  /** Playwright storageState of a session the user logged into themselves (optional). */
  authState?: unknown;
}

/** Owns the Chromium process; hands out isolated contexts (one per Threads page). */
export class BrowserManager {
  /** Single in-flight launch, so concurrent callers never start two Chromium processes. */
  private launching: Promise<Browser> | undefined;

  constructor(private readonly options: BrowserOptions) {}

  get authenticated(): boolean {
    return this.options.authState !== undefined;
  }

  private getBrowser(): Promise<Browser> {
    this.launching ??= chromium.launch({ headless: this.options.headless }).then((b) => {
      logger.debug({ authenticated: this.authenticated }, 'Chromium started');
      return b;
    });
    return this.launching;
  }

  async start(): Promise<void> {
    await this.getBrowser();
  }

  async newContext(): Promise<BrowserContext> {
    const browser = await this.getBrowser();
    const context = await browser.newContext({
      userAgent: BROWSER_DEFAULTS.userAgent,
      locale: BROWSER_DEFAULTS.locale,
      viewport: BROWSER_DEFAULTS.viewport,
      ...(this.options.authState ? { storageState: this.options.authState as StorageState } : {}),
    });
    // Only structured data is needed while browsing; skip images/video/fonts to save bandwidth.
    await context.route('**/*', (route) => {
      const type = route.request().resourceType();
      return type === 'image' || type === 'media' || type === 'font' ? route.abort() : route.continue();
    });
    return context;
  }

  async close(): Promise<void> {
    const launching = this.launching;
    this.launching = undefined;
    if (!launching) return;
    const browser = await launching.catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}
