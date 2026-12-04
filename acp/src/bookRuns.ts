/**
 * Book the job lines of one or more run records (runs/recurring-*.json,
 * runs/supply-chain-*.json) into Shield's ACP books (POST /api/acp/book on
 * SHIELD_URL, authorised with SHIELD_INTERNAL_KEY). A job already booked is
 * skipped. The route exists once Shield is deployed with acpBooksRoutes.ts.
 *
 *   npx tsx src/bookRuns.ts runs/recurring-<time>.json [runs/supply-chain-<time>.json ...]
 */
import { readFileSync } from 'node:fs';
import type { BookLine } from './books.js';
import { shieldKey, shieldUrl } from './config.js';

const files = process.argv.slice(2);
if (!files.length) throw new Error('usage: npx tsx src/bookRuns.ts <run record> [...]');
for (const f of files) {
  const rec = JSON.parse(readFileSync(f, 'utf8')) as { lines?: BookLine[] };
  for (const l of rec.lines ?? []) {
    const res = await fetch(`${shieldUrl()}/api/acp/book`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${shieldKey()}` },
      body: JSON.stringify({ ...l, note: `${l.labels.customer} -> ${l.labels.provider}. ${l.note}`.slice(0, 600) }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    console.log(`job ${l.jobId}: ${res.status === 200 ? 'booked' : `${res.status} ${body.error ?? ''} ${body.message ?? ''}`}`);
  }
}
