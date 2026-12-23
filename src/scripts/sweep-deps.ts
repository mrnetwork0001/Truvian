/**
 * Sweep the Australian watchlist for Cascade's dependency map and write a dated
 * snapshot to the cache directory (env DEPS_CACHE_DIR, default <repo>/.cache/deps/).
 * Previous snapshots are kept; depsChanges() compares them.
 *
 *   npx tsx src/scripts/sweep-deps.ts                       (all watched domains, concurrency 8)
 *   npx tsx src/scripts/sweep-deps.ts --domains=bonds.com.au,billabong.com.au
 *   npx tsx src/scripts/sweep-deps.ts --concurrency=4 --cache-dir=/tmp/deps-cache
 *
 * Keyless public sources only: Cloudflare DNS-over-HTTPS (Google Public DNS as
 * fallback), each homepage fetched once with a 25 s timeout and an 8 MB cap, the
 * TLS certificate on port 443, and RIPEstat for ASN data. Bot-blocked or failed
 * homepages are recorded as "not observable" with the block type.
 */
import { runSweep } from '../live/deps.js';

function arg(name: string): string | null {
  const prefix = `--${name}=`;
  const hit = process.argv.slice(2).find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

const domains = arg('domains')?.split(',').map((d) => d.trim()).filter(Boolean);
const concurrency = arg('concurrency') ? Number(arg('concurrency')) : undefined;
const cacheDir = arg('cache-dir') ?? undefined;

const quiet = process.argv.includes('--quiet');
const summary = await runSweep({
  ...(domains?.length ? { domains } : {}),
  ...(concurrency && Number.isFinite(concurrency) ? { concurrency } : {}),
  ...(cacheDir ? { cacheDir } : {}),
  ...(quiet ? {} : { log: (line: string) => console.error(line) }),
});
console.log(JSON.stringify(summary, null, 2));
