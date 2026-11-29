/**
 * Run the DeFi watch agent: buy each watched fact from Telegraph through the
 * Monad gateway, compare with the last cycle, write the findings.
 *
 *   npx tsx src/scripts/monad-defi-watch.ts            one cycle
 *   MONAD_WATCH_CYCLES=6 MONAD_WATCH_MINUTES=30 npx tsx src/scripts/monad-defi-watch.ts
 *
 * The buyer key is MONAD_TESTNET_KEY; reports go to monad/runs/defi-*.json
 * (MONAD_WATCH_DIR to change). Each cycle costs one gateway price per watch.
 */
import 'dotenv/config';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createChainChecker } from '../monad/chainCheck.js';
import { createTelegraphMonadClient, GatewayError } from '../monad/client.js';
import { DEFAULT_POLICY, DEFAULT_WATCHLIST, findings, readingFrom, type CycleReport, type Reading } from '../monad/defiWatch.js';

const key = process.env.MONAD_TESTNET_KEY?.trim();
if (!key) throw new Error('MONAD_TESTNET_KEY is not set');
const dir = resolve(process.env.MONAD_WATCH_DIR ?? 'monad/runs');
mkdirSync(dir, { recursive: true });
const cycles = Math.max(1, Number(process.env.MONAD_WATCH_CYCLES) || 1);
const minutes = Math.max(1, Number(process.env.MONAD_WATCH_MINUTES) || 30);

const tg = createTelegraphMonadClient({
  privateKey: key as `0x${string}`,
  gateway: process.env.MONAD_GATEWAY ?? 'https://truvian.xyz',
  client: 'truvian-defi-watch',
  maxUsdPerCall: 0.1,
});

const check = createChainChecker();

function lastReport(): CycleReport | null {
  const files = readdirSync(dir).filter((f) => /^defi-.*\.json$/.test(f)).sort();
  const last = files[files.length - 1];
  return last ? (JSON.parse(readFileSync(join(dir, last), 'utf8')) as CycleReport) : null;
}

async function cycle(): Promise<CycleReport> {
  const startedAt = new Date().toISOString();
  const previous = lastReport();
  const readings: Reading[] = [];
  for (const w of DEFAULT_WATCHLIST) {
    try {
      const answer = await tg.ask(w.intent, w.params);
      // Check the answer against the chain before using it
      const verdict = w.check ? await check(w.check, readingFrom(w, answer, null).answered, answer.answer) : null;
      readings.push(readingFrom(w, answer, null, verdict));
    } catch (err) {
      const msg = err instanceof GatewayError ? `${err.status}: ${JSON.stringify(err.body).slice(0, 200)}` : err instanceof Error ? err.message : String(err);
      readings.push(readingFrom(w, null, msg));
    }
    const r = readings[readings.length - 1]!;
    console.error(`  ${r.key}: ${r.answered ?? '-'} ${r.unit} [${r.check?.status ?? 'no chain reference'}]${r.error ? `  (${r.error})` : ''}${r.monadTx ? `  paid ${r.monadTx.slice(0, 12)}…` : ''}`);
  }
  const report: CycleReport = {
    version: 'truvian-defi-watch/1',
    startedAt,
    finishedAt: new Date().toISOString(),
    gateway: tg.gateway,
    network: tg.network,
    buyer: tg.address,
    readings,
    findings: findings(readings, previous?.readings ?? null, DEFAULT_POLICY),
    comparedWith: previous?.startedAt ?? null,
    cost: {
      asks: readings.length,
      answered: readings.filter((r) => r.answered !== null).length,
      rejected: readings.filter((r) => r.check?.status === 'disagrees').length,
      paidUsd: Number(readings.reduce((s, r) => s + (r.monadTx ? r.paidUsd ?? 0 : 0), 0).toFixed(6)),
      telegraphUsd: Number(readings.reduce((s, r) => s + (r.monadTx ? r.telegraphUsd ?? 0 : 0), 0).toFixed(6)),
    },
  };
  const file = join(dir, `defi-${startedAt.replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(report, null, 2));
  console.error(`cycle ${startedAt}: ${report.cost.answered}/${report.cost.asks} answered, ${report.cost.rejected} rejected by the chain check, paid $${report.cost.paidUsd} on Monad; ${report.findings.length} findings -> ${file}`);
  for (const f of report.findings) console.error(`  [${f.severity}] ${f.text}`);
  return report;
}

for (let i = 0; i < cycles; i++) {
  await cycle();
  if (i < cycles - 1) await new Promise((r) => setTimeout(r, minutes * 60_000));
}
