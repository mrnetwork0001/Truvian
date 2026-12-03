/**
 * The text a memo is hashed as, shared by the server (memo.ts) and the
 * browser's own signature check (browser/verify-memo.ts), so both hash the
 * same bytes. No Node.js imports: this file is bundled for the browser.
 */

/** What the memo key signs, followed by the memo's sha256 in hex. */
export const MEMO_MESSAGE_PREFIX = 'Truvian Shield memo sha256:';

/** JSON with object keys sorted at every level and undefined dropped: one text per value. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) return 'null';
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}
