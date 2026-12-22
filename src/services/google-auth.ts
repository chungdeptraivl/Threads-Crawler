import { google } from 'googleapis';
import type { AppConfig } from '../config/env.js';
import { GOOGLE_SCOPES } from '../config/constants.js';

export type GoogleAuthClient = InstanceType<typeof google.auth.JWT> | InstanceType<typeof google.auth.OAuth2>;

/** Turns common Google API failures into an actionable hint (no secrets included). */
export function explainGoogleError(err: unknown, serviceAccountEmail?: string): string {
  const message = err instanceof Error ? err.message : String(err);
  const who = serviceAccountEmail ? ` (${serviceAccountEmail})` : '';
  if (/DECODER|PEM|asn1|private key/i.test(message)) {
    return `${message} → the service account private_key is malformed. Use the JSON key file exactly as downloaded.`;
  }
  if (/invalid_grant|account not found/i.test(message)) {
    return `${message} → the service account key was deleted/disabled, or the system clock is wrong. Create a new key.`;
  }
  if (/has not been used in project|is disabled|SERVICE_DISABLED/i.test(message)) {
    return `${message} → enable Google Sheets API / Google Drive API in the service account's Cloud project.`;
  }
  if (/caller does not have permission|PERMISSION_DENIED|insufficient permission/i.test(message)) {
    return `${message} → share the spreadsheet / Drive folder with the service account${who} as Editor.`;
  }
  if (/Requested entity was not found|File not found|notFound/i.test(message)) {
    return `${message} → check GOOGLE_SPREADSHEET_ID / GOOGLE_DRIVE_FOLDER_ID, and that it is shared with the service account${who}.`;
  }
  if (/storageQuotaExceeded|storage quota/i.test(message)) {
    return `${message} → service accounts cannot store files in My Drive. Use a Shared Drive folder or GOOGLE_DRIVE_AUTH_MODE=oauth.`;
  }
  return message;
}

/** Service-account auth used for Google Sheets (and for Drive when using a Shared Drive). */
export function createServiceAccountAuth(config: AppConfig, scopes: string[]): InstanceType<typeof google.auth.JWT> {
  const sa = config.google.serviceAccount;
  return new google.auth.JWT({ email: sa.client_email, key: sa.private_key, scopes });
}

export function createSheetsAuth(config: AppConfig): GoogleAuthClient {
  return createServiceAccountAuth(config, [GOOGLE_SCOPES.sheets]);
}

/**
 * Drive auth.
 *  - service_account: works only for folders inside a Shared Drive, because service
 *    accounts have no storage quota of their own ("My Drive" uploads fail with storageQuotaExceeded).
 *  - oauth: acts as a real Google user (refresh token), works with any personal "My Drive" folder.
 */
export function createDriveAuth(config: AppConfig): GoogleAuthClient {
  const drive = config.google.drive;
  if (drive.authMode === 'oauth') {
    if (!drive.oauth) throw new Error('OAuth credentials missing for Google Drive');
    const client = new google.auth.OAuth2(drive.oauth.clientId, drive.oauth.clientSecret);
    client.setCredentials({ refresh_token: drive.oauth.refreshToken });
    return client;
  }
  return createServiceAccountAuth(config, [GOOGLE_SCOPES.drive]);
}
