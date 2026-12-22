import 'server-only';
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const optional = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().trim().optional());

const schema = z.object({
  ADMIN_PASSWORD: z.string().min(8, 'ADMIN_PASSWORD must be at least 8 characters'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().min(1),
  GOOGLE_SPREADSHEET_ID: z.string().trim().min(10),
  GOOGLE_OAUTH_CLIENT_ID: z.string().trim().min(1),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().trim().min(1),
  GOOGLE_OAUTH_REFRESH_TOKEN: z.string().trim().min(1),
  GEMINI_API_KEY: optional,
  GEMINI_MODEL: optional,
  GEMINI_FALLBACK_MODEL: optional,
  THREADS_APP_ID: optional,
  THREADS_APP_SECRET: optional,
  META_APP_ID: optional,
  META_APP_SECRET: optional,
  INSTAGRAM_CONFIG_ID: optional,
  CRON_SECRET: optional,
});

export interface ServiceAccount {
  client_email: string;
  private_key: string;
}

export interface Env {
  adminPassword: string;
  sessionSecret: string;
  serviceAccount: ServiceAccount;
  spreadsheetId: string;
  driveOAuth: { clientId: string; clientSecret: string; refreshToken: string };
  gemini: { apiKey: string | undefined; model: string; fallbackModel: string };
  threads: { appId: string; appSecret: string } | undefined;
  /** Meta app (Facebook Login for Business / Instagram unified login). */
  instagram: { appId: string; appSecret: string; configId: string } | undefined;
  cronSecret: string | undefined;
}

/** Accepts raw JSON, base64-encoded JSON, or (for local dev) a path to the key file. */
function parseServiceAccount(raw: string): ServiceAccount {
  const text = raw.trim();
  let json: string;
  if (text.startsWith('{')) json = text;
  else if (/\.json$/i.test(text)) json = readFileSync(text, 'utf8');
  else json = Buffer.from(text, 'base64').toString('utf8');
  const parsed = JSON.parse(json) as Partial<ServiceAccount>;
  if (!parsed.client_email || !parsed.private_key) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not a service account key');
  return { client_email: parsed.client_email, private_key: parsed.private_key };
}

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const fields = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration – ${fields}`);
  }
  const e = result.data;
  cached = {
    adminPassword: e.ADMIN_PASSWORD,
    sessionSecret: e.SESSION_SECRET,
    serviceAccount: parseServiceAccount(e.GOOGLE_SERVICE_ACCOUNT_JSON),
    spreadsheetId: e.GOOGLE_SPREADSHEET_ID,
    driveOAuth: {
      clientId: e.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: e.GOOGLE_OAUTH_CLIENT_SECRET,
      refreshToken: e.GOOGLE_OAUTH_REFRESH_TOKEN,
    },
    gemini: {
      apiKey: e.GEMINI_API_KEY,
      model: e.GEMINI_MODEL ?? 'gemini-3.5-flash',
      fallbackModel: e.GEMINI_FALLBACK_MODEL ?? 'gemini-3.5-flash-lite',
    },
    threads: e.THREADS_APP_ID && e.THREADS_APP_SECRET ? { appId: e.THREADS_APP_ID, appSecret: e.THREADS_APP_SECRET } : undefined,
    instagram:
      e.META_APP_ID && e.META_APP_SECRET && e.INSTAGRAM_CONFIG_ID
        ? { appId: e.META_APP_ID, appSecret: e.META_APP_SECRET, configId: e.INSTAGRAM_CONFIG_ID }
        : undefined,
    cronSecret: e.CRON_SECRET,
  };
  return cached;
}
