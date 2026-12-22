/** Small type-safe accessors for untyped JSON coming from Threads. */

export type JsonRecord = Record<string, unknown>;

export function isRecord(v: unknown): v is JsonRecord {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function getRecord(obj: JsonRecord, key: string): JsonRecord | undefined {
  const v = obj[key];
  return isRecord(v) ? v : undefined;
}

export function getArray(obj: JsonRecord, key: string): unknown[] {
  const v = obj[key];
  return Array.isArray(v) ? v : [];
}

export function getString(obj: JsonRecord, key: string): string | undefined {
  const v = obj[key];
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return undefined;
}

export function getNumber(obj: JsonRecord, key: string): number | undefined {
  const v = obj[key];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

export function getBoolean(obj: JsonRecord, key: string): boolean {
  return obj[key] === true;
}
