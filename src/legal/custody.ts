/**
 * Source custody: every document Truvian fetches itself is recorded with the
 * URL asked, the URL it ended at, the fetch time, the HTTP status, the content
 * type, the byte count and the SHA-256 of the exact bytes received. A reviewer
 * who fetches the same URL can tell at once whether they hold the same
 * document (same hash) or a later version of it (different hash, and the pack
 * keeps the rows it relied on so the difference can be found).
 *
 * Used by the legal diligence pack (Mission 04) and the conflict brief
 * (Mission 05). Network only here; everything that judges the content is pure
 * and lives in pack.ts / brief.ts.
 */
import { createHash } from 'node:crypto';

export interface Custody {
  /** The URL asked for */
  url: string;
  /** The URL the response came from, after redirects */
  finalUrl: string;
  fetchedAt: string;
  httpStatus: number | null;
  contentType: string | null;
  bytes: number;
  /** SHA-256 of the exact bytes received, hex; null when nothing was received */
  sha256: string | null;
  /** Why the fetch failed, when it did */
  error?: string;
}

/** A generic client name: no personal or project contact details go to outside services. */
export const USER_AGENT = 'Mozilla/5.0 (compatible; research-client)';

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Fetch one document and keep custody of it. Never throws: a failure is a
 * custody record with an error and no hash, which the rules treat as a source
 * that was not obtained.
 */
export async function fetchWithCustody(url: string, opts: { timeoutMs?: number; accept?: string } = {}): Promise<{ custody: Custody; text: string | null }> {
  const fetchedAt = new Date().toISOString();
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': USER_AGENT, accept: opts.accept ?? '*/*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(opts.timeoutMs ?? 90_000),
    });
    const buf = new Uint8Array(await res.arrayBuffer());
    const custody: Custody = {
      url,
      finalUrl: res.url || url,
      fetchedAt,
      httpStatus: res.status,
      contentType: res.headers.get('content-type'),
      bytes: buf.byteLength,
      sha256: sha256Hex(buf),
    };
    if (!res.ok) custody.error = `HTTP ${res.status}`;
    return { custody, text: res.ok ? new TextDecoder('utf-8').decode(buf) : null };
  } catch (err) {
    return {
      custody: { url, finalUrl: url, fetchedAt, httpStatus: null, contentType: null, bytes: 0, sha256: null, error: err instanceof Error ? err.message : String(err) },
      text: null,
    };
  }
}

/** Visible text of an HTML page, one line per block, for rules that read registry pages. Pure. */
export function htmlLines(html: string): string[] {
  const t = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return t.split('\n').map((l) => l.trim()).filter(Boolean);
}
