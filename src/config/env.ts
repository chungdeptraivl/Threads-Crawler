import fs from 'node:fs';
import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

/**
 * Accepts a secret given as raw JSON, base64-encoded JSON, or a path to a JSON file.
 * Raw JSON / base64 is what GitHub Secrets use; a file path is convenient locally.
 */
export function readJsonSecret(value: string, name: string): unknown {
  const trimmed = value.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return parseJson(trimmed, name);
  }
  const asPath = path.resolve(trimmed);
  if (trimmed.length < 1024 && fs.existsSync(asPath)) {
    return parseJson(fs.readFileSync(asPath, 'utf8'), name);
  }
  try {
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8').trim();
    if (decoded.startsWith('{') || decoded.startsWith('[')) return parseJson(decoded, name);
  } catch {
    // fall through to the error below
  }
  throw new Error(`${name} must be JSON, base64-encoded JSON, or a path to an existing JSON file`);
}

function parseJson(text: string, name: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${name} is not valid JSON`);
  }
}

const booleanString = z
  .string()
  .optional()
  .transform((v) => (v ?? '').trim().toLowerCase())
  .pipe(z.enum(['', 'true', 'false', '1', '0', 'yes', 'no']))
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const intString = (def: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? def : Number(v)))
    .pipe(z.number().int().min(min).max(max));

const serviceAccountSchema = z.object({
  type: z.literal('service_account'),
  client_email: z.string().email(),
  private_key: z.string().min(1),
  project_id: z.string().optional(),
});
export type ServiceAccountCredentials = z.infer<typeof serviceAccountSchema>;

const rawEnvSchema = z.object({
  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().min(1, 'GOOGLE_SERVICE_ACCOUNT_JSON is required'),
  GOOGLE_SPREADSHEET_ID: z.string().min(10, 'GOOGLE_SPREADSHEET_ID is required'),
  ENABLE_GOOGLE_DRIVE: booleanString,
  GOOGLE_DRIVE_FOLDER_ID: z.string().optional().transform((v) => v?.trim() || undefined),
  GOOGLE_DRIVE_AUTH_MODE: z
    .string()
    .optional()
    .transform((v) => (v?.trim() || 'service_account').toLowerCase())
    .pipe(z.enum(['service_account', 'oauth'])),
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional().transform((v) => v?.trim() || undefined),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional().transform((v) => v?.trim() || undefined),
  GOOGLE_OAUTH_REFRESH_TOKEN: z.string().optional().transform((v) => v?.trim() || undefined),
  THREADS_PAGES: z.string().optional().transform((v) => v?.trim() || undefined),
  THREADS_AUTH_STATE: z.string().optional().transform((v) => v?.trim() || undefined),
  CRAWLER_MAX_POSTS: intString(100, 1, 10_000),
  CRAWLER_STOP_AFTER_EXISTING: intString(10, 1, 1_000),
  CRAWLER_MAX_SCROLLS: intString(40, 0, 1_000),
  CRAWLER_PAGE_CONCURRENCY: intString(1, 1, 5),
  CRAWLER_RETRY_INCOMPLETE_LIMIT: intString(20, 0, 500),
  CRAWLER_NAV_TIMEOUT_MS: intString(60_000, 5_000, 300_000),
  CRAWLER_HEADLESS: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? 'true' : v))
    .pipe(booleanString),
  LOG_LEVEL: z
    .string()
    .optional()
    .transform((v) => v?.trim() || 'info')
    .pipe(z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])),
});

export interface AppConfig {
  google: {
    serviceAccount: ServiceAccountCredentials;
    spreadsheetId: string;
    drive: {
      enabled: boolean;
      parentFolderId: string | undefined;
      authMode: 'service_account' | 'oauth';
      oauth: { clientId: string; clientSecret: string; refreshToken: string } | undefined;
    };
  };
  threads: {
    /** Page URLs seeded from env; merged into the CONFIG sheet. */
    seedPages: string[];
    /** Playwright storageState of a logged-in session, if the user provided one. */
    authState: unknown;
  };
  crawler: {
    maxPosts: number;
    stopAfterExisting: number;
    maxScrolls: number;
    pageConcurrency: number;
    retryIncompleteLimit: number;
    navTimeoutMs: number;
    headless: boolean;
  };
  logLevel: z.infer<typeof rawEnvSchema>['LOG_LEVEL'];
}

/** Parses THREADS_PAGES given as a JSON array or as a comma/newline separated list. */
export function parsePageList(value: string | undefined): string[] {
  if (!value) return [];
  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    const parsed = z.array(z.string()).safeParse(parseJson(trimmed, 'THREADS_PAGES'));
    if (!parsed.success) throw new Error('THREADS_PAGES must be a JSON array of strings');
    return parsed.data.map((s) => s.trim()).filter(Boolean);
  }
  return trimmed
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function buildConfig(env: NodeJS.ProcessEnv): AppConfig {
  const parsed = rawEnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  const e = parsed.data;

  const sa = serviceAccountSchema.safeParse(readJsonSecret(e.GOOGLE_SERVICE_ACCOUNT_JSON, 'GOOGLE_SERVICE_ACCOUNT_JSON'));
  if (!sa.success) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not a valid service account key (needs type, client_email, private_key)');
  }

  let oauth: AppConfig['google']['drive']['oauth'];
  if (e.ENABLE_GOOGLE_DRIVE) {
    // OAuth mode may upload straight into the user's My Drive ("root"); a service account has no
    // My Drive quota, so it needs a folder inside a Shared Drive.
    if (!e.GOOGLE_DRIVE_FOLDER_ID && e.GOOGLE_DRIVE_AUTH_MODE !== 'oauth') {
      throw new Error('GOOGLE_DRIVE_FOLDER_ID is required when ENABLE_GOOGLE_DRIVE=true with GOOGLE_DRIVE_AUTH_MODE=service_account');
    }
    if (e.GOOGLE_DRIVE_AUTH_MODE === 'oauth') {
      if (!e.GOOGLE_OAUTH_CLIENT_ID || !e.GOOGLE_OAUTH_CLIENT_SECRET || !e.GOOGLE_OAUTH_REFRESH_TOKEN) {
        throw new Error(
          'GOOGLE_DRIVE_AUTH_MODE=oauth requires GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and GOOGLE_OAUTH_REFRESH_TOKEN',
        );
      }
      oauth = {
        clientId: e.GOOGLE_OAUTH_CLIENT_ID,
        clientSecret: e.GOOGLE_OAUTH_CLIENT_SECRET,
        refreshToken: e.GOOGLE_OAUTH_REFRESH_TOKEN,
      };
    }
  }

  const authState = e.THREADS_AUTH_STATE ? readJsonSecret(e.THREADS_AUTH_STATE, 'THREADS_AUTH_STATE') : undefined;
  if (authState !== undefined && (typeof authState !== 'object' || authState === null || !('cookies' in authState))) {
    throw new Error('THREADS_AUTH_STATE must be a Playwright storageState JSON (with a "cookies" array)');
  }

  return {
    google: {
      serviceAccount: sa.data,
      spreadsheetId: e.GOOGLE_SPREADSHEET_ID.trim(),
      drive: {
        enabled: e.ENABLE_GOOGLE_DRIVE,
        parentFolderId: e.GOOGLE_DRIVE_FOLDER_ID ?? (e.ENABLE_GOOGLE_DRIVE ? 'root' : undefined),
        authMode: e.GOOGLE_DRIVE_AUTH_MODE,
        oauth,
      },
    },
    threads: {
      seedPages: parsePageList(e.THREADS_PAGES),
      authState,
    },
    crawler: {
      maxPosts: e.CRAWLER_MAX_POSTS,
      stopAfterExisting: e.CRAWLER_STOP_AFTER_EXISTING,
      maxScrolls: e.CRAWLER_MAX_SCROLLS,
      pageConcurrency: e.CRAWLER_PAGE_CONCURRENCY,
      retryIncompleteLimit: e.CRAWLER_RETRY_INCOMPLETE_LIMIT,
      navTimeoutMs: e.CRAWLER_NAV_TIMEOUT_MS,
      headless: e.CRAWLER_HEADLESS,
    },
    logLevel: e.LOG_LEVEL,
  };
}

/** Loads `.env` (if present) and validates the environment. */
export function loadConfig(): AppConfig {
  loadDotenv({ quiet: true });
  return buildConfig(process.env);
}
