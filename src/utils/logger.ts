import pino, { type Logger } from 'pino';

/** Keys whose values must never be written to logs. */
const REDACT_PATHS = [
  'private_key',
  '*.private_key',
  'refresh_token',
  '*.refresh_token',
  'access_token',
  '*.access_token',
  'clientSecret',
  '*.clientSecret',
  'cookies',
  '*.cookies',
  'authorization',
  '*.authorization',
  'headers.authorization',
  'config.headers.Authorization',
];

/** Removes signed query strings (oh=, oe=, tokens) from CDN URLs before they hit the logs. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}${u.search ? '?…' : ''}`;
  } catch {
    return url;
  }
}

function createLogger(level: string): Logger {
  const pretty = process.env.LOG_FORMAT !== 'json';
  return pino({
    level,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
    ...(pretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: { colorize: !process.env.CI, translateTime: 'SYS:standard', ignore: 'pid,hostname' },
          },
        }
      : {}),
  });
}

export let logger: Logger = createLogger(process.env.LOG_LEVEL ?? 'info');

export function setLogLevel(level: string): void {
  logger.level = level;
}

/** For tests: replace the logger with a silent one. */
export function silenceLogger(): void {
  logger = pino({ level: 'silent' });
}

/** Short, single-line description of an error, without stack traces or secrets. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message.split('\n')[0] ?? err.name;
  return String(err);
}
