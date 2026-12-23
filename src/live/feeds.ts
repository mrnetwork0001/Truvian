/**
 * Shared plumbing for the keyless-feed miners in src/live (threat.ts,
 * urlscan.ts): the User-Agent they send, a size-capped text fetch, an
 * in-memory snapshot cache that refreshes each feed after its own TTL (and
 * retries a failed feed sooner), and the small text helpers their answer
 * sentences use.
 *
 * A feed that fails is cached as `unavailable` with its error, so callers can
 * report it as not checked instead of treating it as "not listed".
 */

export const INTEL_UA = 'Truvian intelligence (+https://truvian.xyz)';
export const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
export const DEFAULT_FETCH_TIMEOUT_MS = 25_000;

/** GET a text document; throws on a network error, a non-2xx status or a body over `maxBytes`. */
export async function fetchText(
  url: string,
  opts: { timeoutMs?: number; maxBytes?: number } = {},
): Promise<{ text: string; lastModified: string | null }> {
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'User-Agent': INTEL_UA, Accept: '*/*' }, signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS), redirect: 'follow' });
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    throw new Error(`fetch failed (${msg.slice(0, 100)})`);
  }
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const len = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(len) && len > maxBytes) throw new Error(`response too large (${len} bytes, cap ${maxBytes})`);
  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error(`response too large (over the ${maxBytes}-byte cap)`);
  return { text, lastModified: res.headers.get('last-modified') };
}

export interface FeedSnapshot {
  id: string;
  status: 'ok' | 'unavailable';
  fetched_at: string | null;
  last_modified?: string | null;
  entries?: number;
  hosts?: number;
  data?: unknown;
  error?: string;
}

export type Loaded = { data: unknown; entries: number; hosts?: number; lastModified: string | null };

export interface FeedTiming { ttlMs: number; failTtlMs: number }

/**
 * One cached snapshot per feed id. A snapshot is reused until the feed's TTL
 * (or its failure TTL after an error) has passed; concurrent callers share one
 * in-flight load. `describeError` may rewrite a failure message (for example
 * to explain a source's own rate limit).
 */
export class FeedCache<Id extends string> {
  private snapshots = new Map<Id, { at: number; snap: FeedSnapshot }>();
  private inflight = new Map<Id, Promise<FeedSnapshot>>();

  constructor(
    private loaders: Record<Id, () => Promise<Loaded>>,
    private timing: (id: Id) => FeedTiming,
    private describeError: (id: Id, message: string) => string = (_id, m) => m,
  ) {}

  /** `maxAgeMs` lowers the TTL for this call (a background refresh uses it to reload before requests see an expired copy). */
  async snapshot(id: Id, opts: { maxAgeMs?: number } = {}): Promise<FeedSnapshot> {
    const t = this.timing(id);
    const hit = this.snapshots.get(id);
    const ttl = hit?.snap.status === 'ok' ? Math.min(t.ttlMs, opts.maxAgeMs ?? Infinity) : t.failTtlMs;
    if (hit && Date.now() - hit.at < ttl) return hit.snap;
    const running = this.inflight.get(id);
    if (running) return running;
    const p = (async (): Promise<FeedSnapshot> => {
      const at = new Date().toISOString();
      try {
        const loaded = await this.loaders[id]();
        const snap: FeedSnapshot = {
          id, status: 'ok', fetched_at: at, last_modified: loaded.lastModified, entries: loaded.entries,
          ...(loaded.hosts !== undefined ? { hosts: loaded.hosts } : {}), data: loaded.data,
        };
        this.snapshots.set(id, { at: Date.now(), snap });
        return snap;
      } catch (err) {
        const message = this.describeError(id, err instanceof Error ? err.message : String(err));
        const snap: FeedSnapshot = { id, status: 'unavailable', fetched_at: at, error: message.slice(0, 220) };
        this.snapshots.set(id, { at: Date.now(), snap });
        return snap;
      } finally {
        this.inflight.delete(id);
      }
    })();
    this.inflight.set(id, p);
    return p;
  }
}

// ---------------------------------------------------------------------------
// Text helpers for answer sentences
// ---------------------------------------------------------------------------

export function joinAnd(xs: string[]): string {
  if (xs.length === 0) return '';
  if (xs.length === 1) return xs[0]!;
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Cut a brief to the 80 characters the answer envelope allows. */
export function capBrief(s: string): string {
  return s.length <= 80 ? s : `${s.slice(0, 77).trimEnd()}...`;
}
