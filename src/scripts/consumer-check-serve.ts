/**
 * Serve the consumer-check widget locally, with a live check API behind it.
 *
 *   DOTENV_CONFIG_PATH=/path/.env CHECK_SERVE_BUDGET_USD=0.05 npx tsx src/scripts/consumer-check-serve.ts
 *   open http://127.0.0.1:8787/
 *
 *   GET  /            the widget (consumer-check/widget/index.html)
 *   GET  /latest.js   the recorded cards
 *   GET  /api/health  {live, budgetUsd, spentUsd}
 *   POST /api/check   {kind:"claim",text} | {kind:"url",url} | {kind:"product",listing}
 *
 * Every live check buys through Telegraph from this process's budget (default
 * $0.05, about two checks) and is written to consumer-check/runs/live-<time>.json.
 * Binds to 127.0.0.1 only; nothing is deployed. One check at a time.
 */
import 'dotenv/config';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createBuyer } from '../treasury/buyer.js';
import { runCheck, type CheckInput } from '../consumerCheck/check.js';
import { signAnyMemo } from '../shield/memo.js';

const port = Number(process.env.CHECK_SERVE_PORT ?? 8787);
const budget = Number(process.env.CHECK_SERVE_BUDGET_USD ?? 0.05);
const buyer = createBuyer({ budgetUsd: budget, maxInFlight: 2, log: (s) => console.error(s) });
const live = budget > 0 && !!process.env.TELEGRAPH_API_KEY;
let busy = false;

/** A request body as a check input, or why it is refused. Pure. */
export function parseInput(body: unknown): CheckInput | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const id = `live-${Date.now()}`;
  const text = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).trim() : '');
  if (b.kind === 'claim') return text('text').length >= 8 && text('text').length <= 500 ? { kind: 'claim', id, text: text('text') } : 'a claim must be 8 to 500 characters';
  if (b.kind === 'url') return /^https?:\/\/\S{3,2000}$/i.test(text('url')) ? { kind: 'url', id, url: text('url') } : 'a link must start with http:// or https://';
  if (b.kind === 'product') return text('listing').length >= 4 && text('listing').length <= 500 ? { kind: 'product', id, listing: text('listing') } : 'a listing must be 4 to 500 characters';
  return 'kind must be claim, url or product';
}

const widget = (f: string) => readFileSync(resolve('consumer-check/widget', f));
createServer(async (req, res) => {
  const send = (code: number, type: string, body: string | Buffer) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
  try {
    if (req.method === 'GET' && (req.url === '/' || req.url?.startsWith('/?') || req.url === '/index.html')) return send(200, 'text/html; charset=utf-8', widget('index.html'));
    if (req.method === 'GET' && req.url === '/latest.js') return send(200, 'text/javascript; charset=utf-8', widget('latest.js'));
    if (req.method === 'GET' && req.url === '/api/health') return send(200, 'application/json', JSON.stringify({ live, budgetUsd: budget, spentUsd: buyer.spentUsd() }));
    if (req.method === 'POST' && req.url === '/api/check') {
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 8_000) return send(413, 'application/json', JSON.stringify({ error: 'body too large' })); }
      const input = parseInput(JSON.parse(raw || '{}'));
      if (typeof input === 'string') return send(400, 'application/json', JSON.stringify({ error: input }));
      if (!live) return send(503, 'application/json', JSON.stringify({ error: 'live checks are off (no Telegraph key or no budget)' }));
      if (busy) return send(429, 'application/json', JSON.stringify({ error: 'one check at a time' }));
      busy = true;
      try {
        const result = await runCheck(input, buyer);
        const record = { kind: 'truvian.consumer-check.live', result };
        writeFileSync(resolve('consumer-check/runs', `live-${result.checkedAt.replace(/[:.]/g, '-')}.json`), JSON.stringify({ report: record, signature: await signAnyMemo(record) }, null, 2) + '\n');
        return send(200, 'application/json', JSON.stringify(result));
      } finally {
        busy = false;
      }
    }
    return send(404, 'text/plain', 'not found');
  } catch (err) {
    return send(500, 'application/json', JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
  }
}).listen(port, '127.0.0.1', () => console.log(`consumer check on http://127.0.0.1:${port}/ (live ${live}, budget $${budget})`));
