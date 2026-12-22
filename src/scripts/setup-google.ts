/**
 * Verifies the Google setup end-to-end with real API calls:
 *   - Sheets: creates POSTS/CONFIG/LOGS + headers, reads posts, syncs THREADS_PAGES into CONFIG, writes a LOGS row.
 *   - Drive (if enabled): checks folder access, creates ThreadsCrawler/, uploads + deletes a test file.
 * Usage: npm run setup:google
 */
import { Readable } from 'node:stream';
import { loadConfig } from '../config/env.js';
import { createDriveAuth, createSheetsAuth, explainGoogleError } from '../services/google-auth.js';
import { GoogleDriveService } from '../services/google-drive.service.js';
import { GoogleSheetsService } from '../services/google-sheets.service.js';

function ok(msg: string): void {
  console.log(`  ✔ ${msg}`);
}

async function main(): Promise<void> {
  const config = loadConfig();
  console.log(`Service account: ${config.google.serviceAccount.client_email}`);

  console.log('\n[Google Sheets]');
  const sheets = new GoogleSheetsService(createSheetsAuth(config), config.google.spreadsheetId);
  const s = await sheets.ensureStructure();
  ok(`Opened spreadsheet "${s.title}"`);
  ok(s.created.length ? `Created sheets: ${s.created.join(', ')}` : 'Sheets POSTS, CONFIG, LOGS already exist');
  const posts = await sheets.loadPosts();
  ok(`Read POSTS: ${posts.length} stored post(s)`);
  const pages = await sheets.syncPages(config.threads.seedPages);
  ok(`CONFIG: ${pages.length} page(s) – ${pages.map((p) => `${p.username} [${p.status}]`).join(', ') || 'none yet'}`);
  await sheets.appendLogs([
    {
      timestamp: new Date().toISOString(),
      pageUrl: '*',
      action: 'SETUP_CHECK',
      postsFound: 0,
      postsNew: 0,
      postsUpdated: 0,
      postsSkipped: 0,
      errors: '',
      executionStatus: 'SUCCESS',
    },
  ]);
  ok('Wrote a SETUP_CHECK row to LOGS');

  const drive = config.google.drive;
  console.log('\n[Google Drive]');
  if (!drive.enabled || !drive.parentFolderId) {
    console.log('  – Disabled (ENABLE_GOOGLE_DRIVE=false): only source media URLs will be stored.');
    return;
  }
  const service = new GoogleDriveService(createDriveAuth(config), drive.parentFolderId);
  const access = await service.checkAccess();
  ok(`Folder "${access.name}" (${access.sharedDrive ? 'Shared Drive' : 'My Drive'}), auth mode ${drive.authMode}`);
  if (!access.canAddChildren) throw new Error('No permission to add files to this folder (needs Editor / Content manager).');
  if (drive.authMode === 'service_account' && !access.sharedDrive) {
    throw new Error(
      'This folder is in a personal My Drive. Service accounts cannot upload there (no storage quota). ' +
        'Move it to a Shared Drive or use GOOGLE_DRIVE_AUTH_MODE=oauth.',
    );
  }
  const folderId = await service.ensureFolderPath(['_setup_check']);
  ok('Created/located ThreadsCrawler/_setup_check');
  const file = await service.uploadFile(folderId, 'test.txt', 'text/plain', Readable.from([Buffer.from('threads-auto-crawler setup check')]));
  ok(`Uploaded test file (${file.url})`);
  await service.deleteFile(file.id);
  ok('Deleted test file');
}

main().then(
  () => console.log('\nGoogle setup OK.'),
  (err: unknown) => {
    let email: string | undefined;
    try {
      email = loadConfig().google.serviceAccount.client_email;
    } catch {
      // configuration itself is the problem; the message below says what
    }
    console.error(`\n✖ Setup failed: ${err instanceof Error && /Invalid configuration/.test(err.message) ? err.message : explainGoogleError(err, email)}`);
    process.exitCode = 1;
  },
);
