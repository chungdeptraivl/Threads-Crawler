/**
 * Optional: saves a Threads session that YOU log into yourself, so the crawler can
 * read further back than the anonymous public view allows.
 *
 * Opens a visible Chromium window on the Threads login page. Log in manually
 * (2FA / checkpoints are handled by you in the window). Nothing is typed for you.
 * When login is detected, the session (cookies) is saved to .auth/threads-auth-state.json.
 *
 * Usage: npm run auth:threads
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { BROWSER_DEFAULTS, THREADS } from '../config/constants.js';

const OUT = path.resolve('.auth/threads-auth-state.json');
const TIMEOUT_MS = 10 * 60_000;

async function main(): Promise<void> {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ locale: BROWSER_DEFAULTS.locale, viewport: BROWSER_DEFAULTS.viewport });
  const page = await context.newPage();
  await page.goto(`${THREADS.canonicalOrigin}/login`);
  console.log('A browser window opened. Log in to Threads there (you have 10 minutes).');

  const deadline = Date.now() + TIMEOUT_MS;
  let loggedIn = false;
  while (Date.now() < deadline && browser.isConnected()) {
    const cookies = await context.cookies(THREADS.canonicalOrigin).catch(() => []);
    if (cookies.some((c) => c.name === 'sessionid' && c.value)) {
      loggedIn = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
  if (!loggedIn) {
    await browser.close().catch(() => undefined);
    throw new Error('Login was not detected (window closed or timed out).');
  }
  await page.waitForTimeout(3_000);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  await context.storageState({ path: OUT });
  await browser.close();
  console.log(`\nSession saved to ${OUT}`);
  console.log('Local use:  set THREADS_AUTH_STATE=.auth/threads-auth-state.json in .env');
  console.log('GitHub:     gh secret set THREADS_AUTH_STATE < .auth/threads-auth-state.json');
  console.log('Keep this file private: it grants access to your Threads account. It is git-ignored.');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
