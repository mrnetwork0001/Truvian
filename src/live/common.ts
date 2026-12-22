/**
 * Shared pieces of the Truvian live-data miners (src/live): error classes the
 * server maps to HTTP statuses, a JSON fetch with a timeout, and the median of
 * independent sources with an outlier guard.
 *
 * Every live answer is a median of sources that each read the value
 * themselves, so one stale or broken source cannot move the answer, and the
 * response lists every source with its own value so a reader can check it.
 */
export class LiveInputError extends Error {}
export class LiveNotFoundError extends Error {}
export class LiveUpstreamError extends Error {}

export const UA = 'truvian-live/1.0 (+https://truvian.xyz)';

/** GET a JSON document; throws on a non-2xx status, a timeout or a body that is not JSON. */
export async function getJson(url: string, opts: { timeoutMs?: number; headers?: Record<string, string> } = {}): Promise<any> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json', ...opts.headers },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/**
 * A desktop browser's User-Agent, for the quote services (Nasdaq, CNBC,
 * Robinhood, Webull) whose public JSON endpoints hang or refuse a request
 * that does not look like their own web pages calling them.
 */
export const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/** POST a JSON body and read a JSON answer; throws like getJson. */
export async function postJson(url: string, body: unknown, opts: { timeoutMs?: number; headers?: Record<string, string> } = {}): Promise<any> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json', ...opts.headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/** A JSON read where 404 or 400 means "this source does not list it" (null), not an outage. */
export async function getListed(url: string, opts: { timeoutMs?: number; headers?: Record<string, string> } = {}): Promise<any | null> {
  try {
    return await getJson(url, opts);
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404 || status === 400) return null;
    throw err;
  }
}

/** A positive finite number from a number or a string such as "$1,234.50"; null otherwise. */
export function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/[$,\s]/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function median(xs: number[]): number {
  if (!xs.length) throw new Error('median of no values');
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export interface SourceValue { name: string; value: number; as_of?: string | null; url?: string }
export interface SourceMiss { name: string; error: string }

/**
 * Median of the source values after dropping any value more than `maxDev`
 * (a fraction) away from the first-pass median. Returns the kept and dropped
 * sources so the response can show both.
 */
export function robustMedian(values: SourceValue[], maxDev: number): { value: number; kept: SourceValue[]; dropped: SourceValue[] } {
  const first = median(values.map((v) => v.value));
  const kept = values.filter((v) => Math.abs(v.value - first) <= Math.abs(first) * maxDev);
  const dropped = values.filter((v) => !kept.includes(v));
  return { value: median((kept.length ? kept : values).map((v) => v.value)), kept: kept.length ? kept : values, dropped: kept.length ? dropped : [] };
}

/** Run every reader at once; a reader that throws or returns a non-finite number is listed as a miss. */
export async function gather(readers: Array<{ name: string; url?: string; read: () => Promise<{ value: number; as_of?: string | null } | null> }>): Promise<{ ok: SourceValue[]; missed: SourceMiss[] }> {
  const settled = await Promise.allSettled(readers.map((r) => r.read()));
  const ok: SourceValue[] = [];
  const missed: SourceMiss[] = [];
  settled.forEach((s, i) => {
    const r = readers[i]!;
    if (s.status === 'fulfilled' && s.value && Number.isFinite(s.value.value) && s.value.value > 0) {
      ok.push({ name: r.name, value: s.value.value, as_of: s.value.as_of ?? null, ...(r.url ? { url: r.url } : {}) });
    } else {
      const reason = s.status === 'rejected' ? (s.reason instanceof Error ? s.reason.message : String(s.reason)) : 'no value for this request';
      missed.push({ name: r.name, error: reason.slice(0, 160) });
    }
  });
  return { ok, missed };
}

/** Round to `sig` significant digits without float noise in the JSON (0.93484 not 0.9348400000000001). */
export function sig(x: number, digits: number): number {
  if (!Number.isFinite(x) || x === 0) return x;
  return Number(x.toPrecision(digits));
}

export function round(x: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(x * f) / f;
}

/** A small TTL cache keyed by string, bounded in size. */
export class TtlCache<T> {
  private map = new Map<string, { at: number; value: T }>();
  constructor(private ttlMs: number, private max = 2000) {}
  get(key: string): T | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (Date.now() - hit.at > this.ttlMs) { this.map.delete(key); return undefined; }
    return hit.value;
  }
  set(key: string, value: T): void {
    this.map.delete(key);
    this.map.set(key, { at: Date.now(), value });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
}
