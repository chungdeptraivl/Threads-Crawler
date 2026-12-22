/**
 * Gets a Google OAuth refresh token for GOOGLE_DRIVE_AUTH_MODE=oauth
 * (uploads go to YOUR Drive, using your storage quota).
 *
 * Prerequisite: an OAuth client of type "Desktop app" in Google Cloud Console.
 * Either put its id/secret in .env as GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET,
 * or pass the downloaded client JSON file:  npm run auth:drive-oauth -- path/to/client_secret.json
 *
 * The browser opens automatically. On success the client id/secret and the refresh token are
 * written into .env (never printed), together with ENABLE_GOOGLE_DRIVE=true and
 * GOOGLE_DRIVE_AUTH_MODE=oauth.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { google } from 'googleapis';
import { GOOGLE_SCOPES } from '../config/constants.js';

const ENV_FILE = path.resolve('.env');

interface ClientFile {
  installed?: { client_id?: unknown; client_secret?: unknown };
  web?: { client_id?: unknown; client_secret?: unknown };
}

function readClientFile(file: string): { clientId: string; clientSecret: string } {
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as ClientFile;
  const section = parsed.installed ?? parsed.web;
  const clientId = section?.client_id;
  const clientSecret = section?.client_secret;
  if (typeof clientId !== 'string' || typeof clientSecret !== 'string') {
    throw new Error(`${file} is not an OAuth client JSON (expected "installed.client_id").`);
  }
  return { clientId, clientSecret };
}

/** Sets KEY=value lines in .env, replacing existing keys and appending missing ones. */
function upsertEnv(content: string, values: Record<string, string>): string {
  const lines = content.split(/\r?\n/);
  const pending = new Map(Object.entries(values));
  const out = lines.map((line) => {
    const key = /^([A-Z0-9_]+)=/.exec(line)?.[1];
    if (key && pending.has(key)) {
      const value = pending.get(key) as string;
      pending.delete(key);
      return `${key}=${value}`;
    }
    return line;
  });
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  for (const [key, value] of pending) out.push(`${key}=${value}`);
  return `${out.join('\n')}\n`;
}

function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '""', `"${url}"`]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
  } catch {
    // The URL is printed as well; opening the browser is only a convenience.
  }
}

async function main(): Promise<void> {
  loadDotenv({ quiet: true });
  const clientFile = process.argv[2];
  const fromFile = clientFile ? readClientFile(clientFile) : undefined;
  const clientId = fromFile?.clientId ?? process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = fromFile?.clientSecret ?? process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('Pass the OAuth client JSON file, or set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in .env.');
  }

  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}/oauth2callback`;
  const client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  const authUrl = client.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: [GOOGLE_SCOPES.drive] });

  console.log('Opening the browser. If it does not open, visit this URL and allow access:\n');
  console.log(authUrl, '\n');
  openBrowser(authUrl);

  const code = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for authorization (10 min).')), 10 * 60_000);
    server.on('request', (req, res) => {
      const url = new URL(req.url ?? '/', redirectUri);
      if (url.pathname !== '/oauth2callback') {
        res.writeHead(404).end();
        return;
      }
      const c = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(c ? '<h2>Done. You can close this tab.</h2>' : `<h2>Authorization failed: ${error ?? 'unknown'}</h2>`);
      clearTimeout(timer);
      if (c) resolve(c);
      else reject(new Error(`Authorization failed: ${error ?? 'unknown'}`));
    });
  });
  server.close();

  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error('Google returned no refresh token. Remove the app at https://myaccount.google.com/permissions and retry.');
  }
  const current = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, 'utf8') : '';
  writeFileSync(
    ENV_FILE,
    upsertEnv(current, {
      ENABLE_GOOGLE_DRIVE: 'true',
      GOOGLE_DRIVE_AUTH_MODE: 'oauth',
      GOOGLE_OAUTH_CLIENT_ID: clientId,
      GOOGLE_OAUTH_CLIENT_SECRET: clientSecret,
      GOOGLE_OAUTH_REFRESH_TOKEN: tokens.refresh_token,
    }),
  );
  console.log(`✔ Saved Drive OAuth credentials to ${ENV_FILE} (ENABLE_GOOGLE_DRIVE=true, GOOGLE_DRIVE_AUTH_MODE=oauth).`);
  console.log('  Copy the same three GOOGLE_OAUTH_* values into GitHub Secrets for scheduled runs.');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
