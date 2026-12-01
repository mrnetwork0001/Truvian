/**
 * HTTP for the staking use cases (#45, #46, #47): JSON GET/POST with a
 * timeout and polite retries, a per-host concurrency limit, a call log (every
 * outside request is counted by host, so a run file says what it read), and
 * an on-disk cache for answers about finalized history, which never change.
 *
 * The cache lives in staking/.cache/ (gitignored). Only immutable reads are
 * cached: a finalized epoch's rewards, a past block, a past slot's header.
 * Head and finalized-head reads are never cached.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CACHE_DIR = resolve(process.cwd(), 'staking/.cache');

export interface CallLog {
  [host: string]: { calls: number; errors: number; cached: number };
}
export const callLog: CallLog = {};

function hostOf(url: string): string {
  try { return new URL(url).host; } catch { return url; }
}
function note(url: string, kind: 'calls' | 'errors' | 'cached'): void {
  const h = hostOf(url);
  callLog[h] ??= { calls: 0, errors: 0, cached: 0 };
  callLog[h][kind]++;
}

/** A tiny per-host semaphore, so a public endpoint sees at most `limit` requests in flight from us. */
const inFlight = new Map<string, number>();
const waiters = new Map<string, Array<() => void>>();
const LIMITS: Record<string, number> = {
  'docs-demo.quiknode.pro': 3,
  'ethereum-beacon-api.publicnode.com': 4,
  'ethereum-rpc.publicnode.com': 3,
  'api.mainnet-beta.solana.com': 1,
};
async function acquire(host: string): Promise<void> {
  const limit = LIMITS[host] ?? 2;
  const n = inFlight.get(host) ?? 0;
  if (n < limit) { inFlight.set(host, n + 1); return; }
  await new Promise<void>((r) => { const q = waiters.get(host) ?? []; q.push(r); waiters.set(host, q); });
  inFlight.set(host, (inFlight.get(host) ?? 0) + 1);
}
function release(host: string): void {
  inFlight.set(host, Math.max(0, (inFlight.get(host) ?? 1) - 1));
  const q = waiters.get(host);
  const next = q?.shift();
  if (next) next();
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public body?: unknown) { super(message); }
}

export interface FetchOpts {
  method?: 'GET' | 'POST';
  body?: unknown;
  timeoutMs?: number;
  retries?: number;
  /** Cache the answer on disk under this key (immutable reads only) */
  cacheKey?: string;
  /** Statuses that are an answer, not a failure (e.g. 404 for a missed slot) */
  okStatuses?: number[];
}

function cachePath(key: string): string {
  const h = createHash('sha256').update(key).digest('hex').slice(0, 32);
  return join(CACHE_DIR, h.slice(0, 2), `${h}.json`);
}

export async function fetchJson<T = unknown>(url: string, opts: FetchOpts = {}): Promise<{ status: number; body: T }> {
  if (opts.cacheKey) {
    const p = cachePath(opts.cacheKey);
    if (existsSync(p)) { note(url, 'cached'); return JSON.parse(readFileSync(p, 'utf8')); }
  }
  const host = hostOf(url);
  const retries = opts.retries ?? 3;
  let netRetries = 8; // a dropped connection or DNS failure gets more, slower retries than an HTTP error
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let longWait = false;
    await acquire(host);
    try {
      note(url, 'calls');
      const res = await fetch(url, {
        method: opts.method ?? 'GET',
        headers: opts.body !== undefined ? { 'content-type': 'application/json', accept: 'application/json' } : { accept: 'application/json' },
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
      });
      const text = await res.text();
      let body: unknown = text;
      try { body = JSON.parse(text); } catch { /* not JSON */ }
      if (res.ok || opts.okStatuses?.includes(res.status)) {
        const out = { status: res.status, body: body as T };
        if (opts.cacheKey) {
          const p = cachePath(opts.cacheKey);
          mkdirSync(join(p, '..'), { recursive: true });
          writeFileSync(p, JSON.stringify(out));
        }
        return out;
      }
      note(url, 'errors');
      lastErr = new HttpError(res.status, `HTTP ${res.status} from ${host}: ${text.slice(0, 200)}`, body);
      // 4xx other than 429 will not change on a retry
      if (res.status >= 400 && res.status < 500 && res.status !== 429) throw lastErr;
    } catch (err) {
      if (err instanceof HttpError && err.status >= 400 && err.status < 500 && err.status !== 429) throw err;
      if (!(err instanceof HttpError)) {
        note(url, 'errors');
        if (attempt === retries && netRetries-- > 0) { attempt--; longWait = true; }
      }
      lastErr = err;
    } finally {
      release(host);
    }
    const limited = lastErr instanceof HttpError && lastErr.status === 429;
    await new Promise((r) => setTimeout(r, longWait ? 15_000 : limited ? 5000 * (attempt + 1) : 1500 * (attempt + 1)));
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** A value computed once and kept on disk under `key` (immutable history only). */
export async function cachedValue<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const p = cachePath(`value:${key}`);
  if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8')) as T;
  const v = await fn();
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, JSON.stringify(v));
  return v;
}

/** Run `fn` over items with at most `n` at a time, keeping order. */
export async function mapLimit<T, R>(items: T[], n: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

export function chunk<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}
