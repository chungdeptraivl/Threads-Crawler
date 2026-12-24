import { loadConfig, type AppConfig } from './config/env.js';
import { BrowserManager } from './crawler/browser.js';
import { CrawlerManager, type MediaStorer } from './crawler/crawler-manager.js';
import { collectMetrics } from './crawler/metrics-collector.js';
import { PageCrawler } from './crawler/page-crawler.js';
import { METRICS } from './config/constants.js';
import { createDriveAuth, createSheetsAuth, explainGoogleError } from './services/google-auth.js';
import { GoogleDriveService } from './services/google-drive.service.js';
import { GoogleSheetsService } from './services/google-sheets.service.js';
import { MediaStorageService } from './services/media-storage.service.js';
import { errorMessage, logger, setLogLevel } from './utils/logger.js';

/**
 * Exit codes:
 *   0   – run finished; every page succeeded (SUCCESS / LOGIN_WALL / NO_POSTS)
 *   1   – fatal error (bad configuration, Google Sheets unreachable…), nothing crawled
 *   2   – run finished but at least one page failed (see the LOGS sheet)
 *   130 – interrupted (SIGINT/SIGTERM); data saved so far is kept, next run continues
 */
export const EXIT = { OK: 0, FATAL: 1, PAGE_FAILURES: 2, INTERRUPTED: 130 } as const;

async function createMediaStorage(config: AppConfig): Promise<MediaStorer | undefined> {
  const drive = config.google.drive;
  if (!drive.enabled || !drive.parentFolderId) {
    logger.info('Google Drive storage disabled: only source media URLs are saved');
    return undefined;
  }
  const service = new GoogleDriveService(createDriveAuth(config), drive.parentFolderId);
  const access = await service.checkAccess();
  if (!access.canAddChildren) {
    throw new Error(`No write access to Drive folder "${access.name}". Share it with the service account (Editor/Content manager).`);
  }
  if (drive.authMode === 'service_account' && !access.sharedDrive) {
    throw new Error(
      `Drive folder "${access.name}" is in a personal "My Drive". Service accounts have no storage quota there, so uploads would fail. ` +
        'Use a folder inside a Shared Drive, or set GOOGLE_DRIVE_AUTH_MODE=oauth (see README).',
    );
  }
  logger.info({ folder: access.name, sharedDrive: access.sharedDrive, mode: drive.authMode }, 'Google Drive storage enabled');
  return new MediaStorageService(service);
}

async function main(): Promise<number> {
  let config: AppConfig;
  try {
    config = loadConfig();
  } catch (err) {
    logger.fatal(err instanceof Error ? err.message : String(err));
    return EXIT.FATAL;
  }
  setLogLevel(config.logLevel);

  const browser = new BrowserManager({ headless: config.crawler.headless, authState: config.threads.authState });
  const shutdown = (signal: string): void => {
    logger.warn({ signal }, 'Interrupted; data saved so far is kept. The next run continues from the sheet.');
    void browser.close().finally(() => process.exit(EXIT.INTERRUPTED));
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  try {
    const sheets = new GoogleSheetsService(createSheetsAuth(config), config.google.spreadsheetId);
    const structure = await sheets.ensureStructure();
    logger.info({ spreadsheet: structure.title, createdSheets: structure.created }, 'Google Sheets ready');

    const media = await createMediaStorage(config);
    logger.info(
      { mode: browser.authenticated ? 'logged-in session (THREADS_AUTH_STATE)' : 'anonymous (public view)' },
      'Threads access mode',
    );
    await browser.start();

    const crawler = new PageCrawler(browser);
    const manager = new CrawlerManager(
      {
        ...config.crawler,
        driveEnabled: Boolean(media),
      },
      { crawler, posts: sheets, pages: sheets, logs: sheets, ...(media ? { media } : {}) },
    );
    const result = await manager.run(config.threads.seedPages);

    for (const p of result.pages) {
      logger.info(
        { page: p.username, status: p.status, found: p.postsFound, new: p.postsNew, updated: p.postsUpdated, skipped: p.postsSkipped },
        p.message,
      );
    }
    if (result.pages.length === 0) logger.warn('No ACTIVE pages. Add rows to the CONFIG sheet or set THREADS_PAGES.');

    // Statistics are a bonus: whatever happens here never fails the crawl.
    try {
      const shops = result.pages.filter((p) => p.status !== 'LOGIN_REQUIRED').map((p) => p.username);
      const m = await collectMetrics(crawler, sheets, await sheets.loadPosts(), shops, {
        navTimeoutMs: config.crawler.navTimeoutMs,
        concurrency: METRICS.concurrency,
        limit: METRICS.maxPostsPerRun,
      });
      logger.info(m, 'Post statistics saved to METRICS');
    } catch (err) {
      logger.error({ err: errorMessage(err) }, 'Could not collect post statistics');
    }

    const failed = result.pages.filter((p) => !['SUCCESS', 'LOGIN_WALL', 'NO_POSTS'].includes(p.status));
    return failed.length > 0 ? EXIT.PAGE_FAILURES : EXIT.OK;
  } catch (err) {
    logger.fatal({ err: explainGoogleError(err, config.google.serviceAccount.client_email) }, 'Crawler stopped with a fatal error');
    return EXIT.FATAL;
  } finally {
    await browser.close();
  }
}

function finish(code: number): void {
  process.exitCode = code;
  // Safety net: if any handle (e.g. a stray child process) keeps Node alive, exit anyway
  // so a CI job never hangs until its timeout. The timer is unref'd: it never delays a clean exit.
  setTimeout(() => process.exit(code), 10_000).unref();
}

main().then(finish, (err: unknown) => {
  logger.fatal({ err: errorMessage(err) }, 'Unexpected error');
  finish(EXIT.FATAL);
});
