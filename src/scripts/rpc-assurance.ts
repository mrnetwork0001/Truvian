/**
 * Institutional blockchain infrastructure assurance (P2P.org use case #49).
 *
 *   npx tsx src/scripts/rpc-assurance.ts --discover        probe every candidate endpoint once
 *   npx tsx src/scripts/rpc-assurance.ts                   one measurement cycle on every chain
 *   npx tsx src/scripts/rpc-assurance.ts --loop 12 --every 12 --audit-every 3
 *                                                          12 cycles, 12 minutes apart, a Telegraph spot audit every 3rd
 *   npx tsx src/scripts/rpc-assurance.ts --report          aggregate every run into summary.json and RESULTS.md
 *
 * Options: --chains ethereum,base,arbitrum  --max-asks 40  --max-usd 1.00  --no-telegraph  --no-truth
 *
 * Each cycle is written to rpc-assurance/runs/<time>.json, signed like a
 * Shield memo (signAnyMemo: the sha256 of the canonical JSON, signed by the
 * memo key). The Telegraph budget is counted across every run already on
 * disk, so repeated invocations never exceed --max-usd in total.
 */
import 'dotenv/config';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import { ASSURANCE_CHAINS, CHAINS, type AssuranceChain } from '../rpcAssurance/providers.js';
import { runChainCycle } from '../rpcAssurance/probe.js';
import { majority, summarize, type CycleRecord, type ProviderSummary } from '../rpcAssurance/score.js';
import { telegraphChecks, type Budget } from '../rpcAssurance/telegraphCheck.js';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string, dflt: string) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1]! : dflt; };

const ROOT = resolve(process.env.RPC_ASSURANCE_DIR ?? 'rpc-assurance');
const RUNS = join(ROOT, 'runs');
mkdirSync(RUNS, { recursive: true });
const chains = opt('chains', ASSURANCE_CHAINS.join(',')).split(',').map((c) => c.trim()).filter(Boolean) as AssuranceChain[];
for (const c of chains) if (!ASSURANCE_CHAINS.includes(c)) throw new Error(`unknown chain ${c}`);

function loadRuns(): Array<{ file: string; record: CycleRecord }> {
  return readdirSync(RUNS).filter((f) => f.endsWith('.json')).sort().map((file) => ({ file, record: (JSON.parse(readFileSync(join(RUNS, file), 'utf8')) as { record: CycleRecord }).record }));
}

async function writeSigned(path: string, record: unknown): Promise<void> {
  const signed = await signAnyMemo(record);
  writeFileSync(path, JSON.stringify({ record, ...signed }, null, 2));
}

// ---------------------------------------------------------------------------
if (flag('discover')) {
  const out: Array<{ chain: string; provider: string; url: string; measured: boolean; chainId: string; head: string; finalized: string; ms: number }> = [];
  const call = async (url: string, method: string, params: unknown[]) => {
    const t = performance.now();
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(8_000) });
      const text = await r.text();
      let j: any; try { j = JSON.parse(text); } catch { return { v: `HTTP ${r.status}, not JSON`, ms: performance.now() - t }; }
      if (j.error) return { v: `rpc ${j.error.code} ${String(j.error.message).slice(0, 80)}`, ms: performance.now() - t };
      return { v: j.result, ms: performance.now() - t };
    } catch (err: any) { return { v: String(err?.message ?? err).slice(0, 80), ms: performance.now() - t }; }
  };
  for (const chain of chains) {
    await Promise.all(CHAINS[chain].candidates.map(async (c) => {
      const id = await call(c.url, 'eth_chainId', []);
      const head = await call(c.url, 'eth_blockNumber', []);
      const fin = await call(c.url, 'eth_getBlockByNumber', ['finalized', false]);
      const n = (v: any) => (typeof v === 'string' && v.startsWith('0x') ? String(BigInt(v)) : String(v));
      out.push({ chain, provider: c.provider, url: c.url, measured: c.measured, chainId: n(id.v), head: n(head.v), finalized: typeof fin.v === 'object' && fin.v?.number ? n(fin.v.number) : String(fin.v), ms: Math.round(head.ms) });
    }));
  }
  out.sort((a, b) => a.chain.localeCompare(b.chain) || a.provider.localeCompare(b.provider));
  for (const r of out) console.log(`${r.chain.padEnd(9)} ${r.provider.padEnd(22)} chainId ${r.chainId.slice(0, 40).padEnd(12)} head ${r.head.slice(0, 50).padEnd(12)} finalized ${r.finalized.slice(0, 50)} ${r.ms}ms`);
  await writeSigned(join(ROOT, 'discovery.json'), { version: 'truvian-rpc-assurance-discovery/1', at: new Date().toISOString(), endpoints: out });
  process.exit(0);
}

// ---------------------------------------------------------------------------
if (flag('report')) {
  const runs = loadRuns();
  if (runs.length === 0) throw new Error('no runs in rpc-assurance/runs');
  const records = runs.map((r) => r.record);
  const fresh = Object.fromEntries(ASSURANCE_CHAINS.map((c) => [c, CHAINS[c].freshBlocks]));
  const providers = summarize(records, fresh);
  const telegraph = records.flatMap((r) => r.chains.flatMap((c) => c.telegraph.map((t) => ({ cycle: r.cycle, at: c.startedAt, chain: c.chain, ...t }))));
  const discrepancies = records.flatMap((r) => r.chains.flatMap((c) => c.checks
    .filter((k) => k.dissenters.length > 0 || k.majority === null || k.truth?.matchesMajority === false)
    .map((k) => ({ cycle: r.cycle, at: c.startedAt, chain: c.chain, check: k.check, majority: k.majority, votes: k.votes, answered: k.answered, dissenters: k.dissenters, truth: k.truth ?? null }))));
  const truthRows = records.flatMap((r) => r.chains.flatMap((c) => c.checks.filter((k) => k.truth).map((k) => k.truth!)));
  const finality = records.flatMap((r) => r.chains.map((c) => ({ chain: c.chain, cycle: r.cycle, finalized: c.finalizedBlock, maxHead: c.maxHeads.at(-1) ?? null, behind: c.finalizedBlock !== null && c.maxHeads.at(-1) ? c.maxHeads.at(-1)! - c.finalizedBlock : null, finalizedVotes: (() => { const m = majority(Object.fromEntries(c.providers.map((p) => [p.provider, p.finalized])), String); return { majority: m.value, votes: m.votes, answered: m.answered }; })(), laggingFinality: c.providers.filter((p) => p.finalized !== null && c.finalizedBlock !== null && p.finalized < c.finalizedBlock).map((p) => ({ provider: p.provider, blocksBehind: c.finalizedBlock! - p.finalized! })) })));
  const summary = {
    version: 'truvian-rpc-assurance-summary/1', at: new Date().toISOString(),
    window: { from: records[0]!.startedAt, to: records.at(-1)!.finishedAt, cycles: records.length, files: runs.map((r) => r.file) },
    providers, discrepancies, telegraph,
    truth: { reads: truthRows.length, agreedWithMajority: truthRows.filter((t) => t.matchesMajority === true).length, disagreed: truthRows.filter((t) => t.matchesMajority === false).length, unavailable: truthRows.filter((t) => t.error).length },
    finality,
    cost: { telegraphAsks: telegraph.length, telegraphUsd: Number(telegraph.reduce((t, x) => t + (x.costUsd ?? 0), 0).toFixed(4)) },
  };
  await writeSigned(join(ROOT, 'summary.json'), summary);
  // Evaluation material: transaction lookups whose answer the provider majority and the archive-agreement truth both gave
  const cases = records.flatMap((r) => r.chains.flatMap((c) => {
    const row = c.checks.find((k) => k.check === 'receipt');
    const block = row?.majority?.match(/"blockNumber":"(\d+)"/)?.[1] ?? null;
    if (!c.sampleTx || !row || !block || row.truth?.matchesMajority !== true) return [];
    const tg = c.telegraph.filter((t) => t.intent === 'ONCHAIN_TX_LOOKUP_GENERAL');
    return [{
      intent: 'ONCHAIN_TX_LOOKUP_GENERAL', params: { tx_hash: c.sampleTx, chain: CHAINS[c.chain as AssuranceChain].telegraphChain },
      expected: { block_number: Number(block) },
      evidence: {
        cycle: r.cycle, readAt: c.startedAt, providersAgreeing: `${row.votes}/${row.answered}`, archiveTruthAgreedBy: row.truth?.agreedBy ?? null,
        providersThatDiffered: row.dissenters.map((d) => d.provider), providersThatFailed: row.failed.map((f) => `${f.provider}: ${f.error.slice(0, 80)}`),
        telegraph: tg.map((t) => ({ miner: t.minerName, minerId: t.minerId, answered: t.answered, confirms: t.confirmsMajority, receipt: t.receipt, signal: t.signal })),
      },
    }];
  }));
  const unique = [...new Map(cases.map((x) => [x.params.tx_hash, x])).values()];
  await writeSigned(join(ROOT, 'eval-material.json'), { version: 'truvian-rpc-assurance-eval/1', at: new Date().toISOString(), note: 'Ground truth for ONCHAIN_TX_LOOKUP_GENERAL (scored field block_number): each case is a finalized transaction whose inclusion block the provider majority and two archive endpoints of different operators (src/truth) gave identically. Not uploaded to the node: an evalpool submission is signed by the contributor wallet, which this run does not use.', cases: unique });
  writeFileSync(join(ROOT, 'RESULTS.md'), resultsMarkdown(summary));
  console.log(`report: ${unique.length} evaluation cases, ${records.length} cycles, ${providers.length} provider rows, ${discrepancies.length} discrepancy rows, ${telegraph.length} Telegraph checks -> ${ROOT}/summary.json, RESULTS.md`);
  process.exit(0);
}

// ---------------------------------------------------------------------------
const loops = Number(opt('loop', '1'));
const everyMin = Number(opt('every', '12'));
const auditEvery = Number(opt('audit-every', '3'));
const noTelegraph = flag('no-telegraph');
const prior = loadRuns();
const spentBefore = prior.reduce((t, r) => t + r.record.chains.reduce((u, c) => u + c.telegraph.reduce((v, x) => v + (x.costUsd ?? 0), 0), 0), 0);
const asksBefore = prior.reduce((t, r) => t + r.record.chains.reduce((u, c) => u + c.telegraph.length, 0), 0);
const budget: Budget = { maxAsks: Math.max(0, Number(opt('max-asks', '40')) - asksBefore), maxUsd: Math.max(0, Number(opt('max-usd', '1.00')) - spentBefore), asks: 0, spentUsd: 0 };
console.error(`telegraph budget: ${budget.maxAsks} asks, $${budget.maxUsd.toFixed(2)} left (already spent $${spentBefore.toFixed(2)} on ${asksBefore} checks)`);
const suppliedChains = new Set<string>();
let cycleNo = prior.length ? Math.max(...prior.map((p) => p.record.cycle)) + 1 : 1;

for (let i = 0; i < loops; i++) {
  const t0 = Date.now();
  const startedAt = new Date().toISOString();
  // Chains one after another: several operators (drpc, thirdweb, 1RPC, Nodies, Blast API) serve all three, and share a rate limit per client
  const runs = [];
  for (const c of chains) runs.push(await runChainCycle(c, { noTruth: flag('no-truth') }));
  const audit = auditEvery > 0 && (cycleNo - 1) % auditEvery === 0;
  if (!noTelegraph) {
    for (const [j, c] of chains.entries()) {
      const r = runs[j]!;
      const supply = audit && !suppliedChains.has(c) && !prior.some((p) => p.record.chains.some((x) => x.chain === c && x.telegraph.some((t) => t.intent === 'TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL')));
      await telegraphChecks(c, r.cycle, r.majority, r.readings, { audit, supply }, budget);
      if (supply) suppliedChains.add(c);
    }
  }
  const record: CycleRecord = { version: 'truvian-rpc-assurance/1', cycle: cycleNo, startedAt, finishedAt: new Date().toISOString(), chains: runs.map((r) => r.cycle) };
  const file = join(RUNS, `${startedAt.replace(/[:.]/g, '-')}.json`);
  await writeSigned(file, record);
  for (const c of record.chains) {
    const dis = c.checks.filter((k) => k.dissenters.length).map((k) => `${k.check}: ${k.dissenters.map((d) => d.provider).join('/')}`);
    const lag = c.providers.filter((p) => p.lags.some((l) => l !== null && l > CHAINS[c.chain as AssuranceChain].freshBlocks)).map((p) => `${p.provider} ${Math.max(...p.lags.map((l) => l ?? 0))}`);
    const errs = c.providers.map((p) => [p.provider, p.calls.filter((x) => !x.ok).length] as const).filter(([, n]) => n > 0).map(([p, n]) => `${p} ${n}`);
    const truth = c.checks.filter((k) => k.truth).map((k) => `${k.check} ${k.truth!.matchesMajority === null ? 'n/a' : k.truth!.matchesMajority ? 'ok' : 'DIFF'}`);
    console.error(`cycle ${cycleNo} ${c.chain}: F=${c.finalizedBlock} S=${c.stateBlock} | lag ${lag.join(', ') || 'none'} | errors ${errs.join(', ') || 'none'} | dissent ${dis.join('; ') || 'none'} | truth ${truth.join(', ')} | telegraph ${c.telegraph.map((t) => `${t.intent.replace('_GENERAL', '')} ${t.confirmsMajority === null ? (t.error ? 'error' : 'n/a') : t.confirmsMajority ? 'confirms' : 'DIFFERS'}`).join(', ') || 'none'}`);
  }
  console.error(`cycle ${cycleNo} written ${file} (${Math.round((Date.now() - t0) / 1000)} s); telegraph spent this process $${budget.spentUsd.toFixed(2)} on ${budget.asks} asks`);
  cycleNo++;
  if (i < loops - 1) {
    const wait = everyMin * 60_000 - (Date.now() - t0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
}

// ---------------------------------------------------------------------------
function pct(x: number | null): string { return x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`; }

function resultsMarkdown(s: { window: { from: string; to: string; cycles: number }; providers: ProviderSummary[]; discrepancies: any[]; telegraph: any[]; truth: any; finality: any[]; cost: any }): string {
  const lines: string[] = [];
  lines.push('# RPC assurance results (generated)', '');
  lines.push(`Generated by \`npx tsx src/scripts/rpc-assurance.ts --report\` from ${s.window.cycles} cycles, ${s.window.from} to ${s.window.to}. Every number below is computed from the signed run files in \`runs/\`; \`summary.json\` is the signed aggregate.`, '');
  lines.push('Score (0-100) = availability 30 + freshness 20 + correctness 30 + latency 10 (p95 <= 300 ms full, >= 3 s none) + completeness 10 (getLogs ranges served, state at the finalized block).', '');
  for (const chain of ASSURANCE_CHAINS) {
    const rows = s.providers.filter((p) => p.chain === chain);
    if (!rows.length) continue;
    lines.push(`## ${CHAINS[chain].label}`, '');
    lines.push('| Provider | Score | Calls | Available | Errors | Fresh | Max lag (blocks) | p50 / p95 ms | Dissents / judged | getLogs max range served / min refused | State at finalized |');
    lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
    for (const p of rows) {
      const errs = Object.entries(p.errors).map(([k, n]) => `${k} ${n}`).join(', ') || '-';
      lines.push(`| ${p.provider} | ${p.score} | ${p.calls} | ${pct(p.availability)} | ${errs} | ${pct(p.freshShare)} | ${p.maxLagBlocks ?? 'n/a'} | ${p.p50ms ?? 'n/a'} / ${p.p95ms ?? 'n/a'} | ${p.dissents} / ${p.judged}${p.dissentChecks.length ? ` (${p.dissentChecks.join(', ')})` : ''} | ${p.maxRangeServed ?? '-'} / ${p.minRangeRefused ?? '-'} | ${pct(p.stateAtFinalizedShare)} |`);
    }
    lines.push('');
  }
  lines.push('## Finality views', '');
  lines.push('Each provider\'s `eth_getBlockByNumber("finalized")` against the majority\'s finalized block, the block every history check is read at. A provider behind it tells a client that blocks the others call final are not final yet; a split with no majority means providers disagree on which block is final.', '');
  for (const chain of ASSURANCE_CHAINS) {
    const rows = s.finality.filter((f) => f.chain === chain);
    if (!rows.length) continue;
    const behind = new Map<string, number[]>();
    for (const r of rows) for (const l of r.laggingFinality) behind.set(l.provider, [...(behind.get(l.provider) ?? []), l.blocksBehind]);
    const depth = rows.map((r) => r.behind).filter((x): x is number => x !== null);
    const sec = CHAINS[chain].blockSeconds;
    const split = rows.filter((r) => r.finalizedVotes.majority === null).length;
    lines.push(`- **${CHAINS[chain].label}**: ${split ? `in ${split} of ${rows.length} cycles no finalized block was reported by more than half of the answering providers (the median was used); ` : ''}the majority finalized block was ${depth.length ? `${Math.min(...depth)} to ${Math.max(...depth)} blocks (${Math.round((Math.min(...depth) * sec) / 60)} to ${Math.round((Math.max(...depth) * sec) / 60)} min)` : 'n/a'} behind the head. ${behind.size ? [...behind.entries()].map(([p, b]) => `${p} reported an older finalized block in ${b.length} of ${rows.length} cycles (up to ${Math.max(...b)} blocks, ${Math.round((Math.max(...b) * sec) / 60)} min, behind)`).join('; ') : 'No provider reported an older one.'}`);
  }
  lines.push('');
  lines.push('## Discrepancies', '');
  if (!s.discrepancies.length) lines.push('None.', '');
  for (const d of s.discrepancies) {
    lines.push(`- cycle ${d.cycle}, ${d.chain}, \`${d.check}\` (${d.at}): majority ${d.majority === null ? 'NONE' : `\`${String(d.majority).slice(0, 90)}\``} (${d.votes}/${d.answered})${d.dissenters.length ? `; dissent: ${d.dissenters.map((x: any) => `${x.provider} \`${String(x.value).slice(0, 90)}\`${x.detail ? ` (${x.detail})` : ''}`).join('; ')}` : ''}${d.truth ? `; archive truth ${d.truth.error ? `unavailable (${d.truth.error.slice(0, 100)})` : d.truth.matchesMajority ? 'matches the majority' : 'DIFFERS from the majority'}` : ''}`);
  }
  lines.push('', '## Telegraph checks', '');
  lines.push('| Cycle | Chain | Reason | Intent | Miner | Answered | Majority | Confirms majority | Contradicts | Receipt | Cost |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const t of s.telegraph) lines.push(`| ${t.cycle} | ${t.chain} | ${t.reason} | ${t.intent} | ${t.minerName ?? '-'} (${t.minerId ?? '-'}) | ${t.answered ?? (t.error ? `error: ${String(t.error).slice(0, 60)}` : '-')} | ${t.majority ?? '-'} | ${t.confirmsMajority === null ? 'n/a' : t.confirmsMajority ? 'yes' : 'NO'} | ${t.contradicts.join(', ') || '-'} | ${t.receipt ? `\`${t.receipt.slice(0, 14)}…\`` : '-'} | ${t.costUsd ?? '-'} |`);
  lines.push('', `Telegraph: ${s.cost.telegraphAsks} checks, $${s.cost.telegraphUsd} of test USDC escrow. Archive-agreement truth (src/truth): ${s.truth.reads} reads, ${s.truth.agreedWithMajority} matched the provider majority, ${s.truth.disagreed} differed, ${s.truth.unavailable} unavailable.`, '');
  return lines.join('\n');
}
