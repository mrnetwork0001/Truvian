/**
 * Run the continuous creative intelligence watch (ByteDance use case #06).
 *
 *   npx tsx src/scripts/creative-watch.ts                              one cycle
 *   CREATIVE_WATCH_CYCLES=1000 CREATIVE_WATCH_MINUTES=360 npx tsx src/scripts/creative-watch.ts
 *
 * Each cycle buys the facts behind the campaigns' claims from Telegraph
 * (Truvian's escrow, $0.01 an answer), checks the ETH price and Base gas
 * against the chain, finds the ads whose claims no longer hold, and has
 * ByteDance's Seed model (BytePlus ModelArk, ARK_API_KEY, ARK_MODEL) write new
 * copy from the fresh facts only. Copy is accepted only if every number in it
 * is one of those facts and it makes no forbidden promise; one retry is given
 * with the problems named. The report is signed like a memo and written to
 * creative/runs/ (CREATIVE_WATCH_DIR). The next cycle judges the accepted copy.
 */
import 'dotenv/config';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPublicClient, formatGwei, http } from 'viem';
import { base } from 'viem/chains';
import { askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';
import { signAnyMemo } from '../shield/memo.js';
import { createChainChecker } from '../monad/chainCheck.js';
import {
  claimsFor, CREATIVE_SYSTEM, creativePrompt, display, EXAMPLE_CAMPAIGNS, FACTS, factsFor, judgeClaims, qaCheck, verdictFor, yieldPercent,
  type Campaign, type CreativeCycleReport, type FactKey, type FactReading,
} from '../shield/commerce/creativeWatch.js';

const dir = resolve(process.env.CREATIVE_WATCH_DIR ?? 'creative/runs');
mkdirSync(dir, { recursive: true });
const cycles = Math.max(1, Number(process.env.CREATIVE_WATCH_CYCLES) || 1);
const minutes = Math.max(5, Number(process.env.CREATIVE_WATCH_MINUTES) || 360);
const ARK_BASE = (process.env.ARK_BASE_URL ?? 'https://ark.ap-southeast.bytepluses.com/api/v3').replace(/\/+$/, '');
const ARK_MODEL = process.env.ARK_MODEL?.trim() || 'seed-2-0-lite-260428';
const arkKey = process.env.ARK_API_KEY?.trim() ?? '';
const ethCheck = createChainChecker();
const baseClient = createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL ?? 'https://mainnet.base.org') });

function lastReport(): CreativeCycleReport | null {
  const files = readdirSync(dir).filter((f) => /^cre-.*\.json$/.test(f)).sort();
  const last = files[files.length - 1];
  return last ? ((JSON.parse(readFileSync(join(dir, last), 'utf8')) as { report: CreativeCycleReport }).report) : null;
}

const ev = (a: TypedAnswer | null): FactReading['evidence'] => ({
  minerId: a?.minerId ?? null, minerName: a?.minerName ?? null, receipt: a?.receipt?.hash ?? null,
  signal: a?.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${a.signalHash}` : null,
  costUsd: a?.costUsd ?? null, latencyMs: a?.latencyMs ?? null, error: a && !a.ok ? (a.error ?? 'no answer').slice(0, 200) : null,
});

/** Buy each distinct (intent, params) once, then read every fact from its answer and check it against the chain where one can be read. */
async function buyFacts(): Promise<{ facts: FactReading[]; answers: TypedAnswer[] }> {
  const keyOf = (i: string, p: Record<string, unknown>) => `${i} ${JSON.stringify(p)}`;
  const distinct = [...new Map(FACTS.map((f) => [keyOf(f.intent, f.params), f])).values()];
  const answers = await Promise.all(distinct.map((f) => askTypedIntent(f.intent, f.params, f.question)));
  const byKey = new Map(distinct.map((f, i) => [keyOf(f.intent, f.params), answers[i]!]));
  let baseGasGwei: number | null = null;
  try { baseGasGwei = Number(formatGwei(await baseClient.getGasPrice())); } catch { baseGasGwei = null; }
  const facts: FactReading[] = [];
  for (const f of FACTS) {
    const a = byKey.get(keyOf(f.intent, f.params)) ?? null;
    const raw = a?.ok ? a.fields?.[f.field] : undefined;
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
    let value: number | null = Number.isFinite(n) ? n : null;
    let note: string | null = null;
    if (value !== null && f.unit === 'pct') ({ pct: value, note } = yieldPercent(value));
    let check: FactReading['check'] = { status: 'unchecked', note: 'no chain read for this fact', chainValue: null };
    if (value !== null && f.key === 'eth-usd') {
      const c = await ethCheck({ method: 'univ3-usdc-weth-price', pool: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640', tolerancePct: 1 }, value, a?.fields ?? null);
      check = { status: c.status, note: `Uniswap v3 USDC/WETH 0.05% pool on Ethereum: ${c.note}`, chainValue: c.chainValue };
    }
    if (value !== null && f.key === 'base-gas-gwei') {
      if (baseGasGwei === null) check = { status: 'unchecked', note: 'Base RPC did not answer', chainValue: null };
      else {
        // Base gas moves block to block; the answer must be within a factor of 3 of eth_gasPrice now
        const ok = value <= baseGasGwei * 3 && value >= baseGasGwei / 3;
        check = { status: ok ? 'agrees' : 'disagrees', note: `eth_gasPrice on Base is ${Number(baseGasGwei.toPrecision(3))} gwei; ${ok ? 'within a factor of 3' : 'more than a factor of 3 apart'}`, chainValue: baseGasGwei };
      }
    }
    if (check.status === 'disagrees') { note = `rejected: ${check.note}`; value = null; }
    facts.push({ key: f.key, value, display: value === null ? null : display(f.unit, value), answered: raw ?? null, note, check, evidence: ev(a) });
  }
  return { facts, answers };
}

async function seed(system: string, user: string): Promise<{ text: string; tokens: number }> {
  const res = await fetch(`${ARK_BASE}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${arkKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: ARK_MODEL, max_tokens: 600, temperature: 0.4, thinking: { type: 'disabled' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    signal: AbortSignal.timeout(90_000),
  });
  const j = (await res.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: string } }>; usage?: { total_tokens?: number }; error?: { message?: string } };
  if (!res.ok) throw new Error(`ModelArk ${ARK_MODEL}: HTTP ${res.status} ${j.error?.message ?? ''}`.trim());
  return { text: String(j.choices?.[0]?.message?.content ?? ''), tokens: j.usage?.total_tokens ?? 0 };
}

function parseCopy(text: string): { headline: string; body: string; cta: string } | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]) as Record<string, unknown>;
    return { headline: String(o.headline ?? ''), body: String(o.body ?? ''), cta: String(o.cta ?? '') };
  } catch { return null; }
}

async function cycle(): Promise<void> {
  const startedAt = new Date().toISOString();
  const previous = lastReport();
  // The live ads: last cycle's accepted copy where there is one, otherwise the campaign's own
  const live: Campaign[] = EXAMPLE_CAMPAIGNS.map((c) => {
    const p = previous?.campaigns.find((x) => x.id === c.id);
    return p ? { ...c, creative: p.after ?? p.before } : c;
  });
  const { facts, answers } = await buyFacts();
  const byKey = new Map<FactKey, FactReading>(facts.map((f) => [f.key, f]));
  const model = { provider: 'bytedance-modelark' as const, model: ARK_MODEL, calls: 0, tokens: 0 };
  const campaigns: CreativeCycleReport['campaigns'] = [];
  for (const c of live) {
    const claims = judgeClaims(c.creative, byKey);
    const verdict = verdictFor(claims);
    const row: CreativeCycleReport['campaigns'][number] = { id: c.id, advertiser: c.advertiser, verdict, claims, before: c.creative, after: null, drafts: [] };
    if (verdict === 'outdated' && arkKey) {
      let problems: string[] = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { text, tokens } = await seed(CREATIVE_SYSTEM, creativePrompt(c, claims.filter((r) => r.status === 'outdated'), factsFor(c, facts), problems));
          model.calls += 1; model.tokens += tokens;
          const copy = parseCopy(text);
          if (!copy) { problems = ['the reply was not the JSON asked for']; row.drafts.push({ headline: '', body: text.slice(0, 300), cta: '', qa: { pass: false, problems, cites: [] } }); continue; }
          const qa = qaCheck(copy, factsFor(c, facts));
          row.drafts.push({ ...copy, qa });
          if (qa.pass) { row.after = { ...copy, claims: claimsFor(qa.cites, byKey) }; break; }
          problems = qa.problems;
        } catch (err) {
          row.drafts.push({ headline: '', body: '', cta: '', qa: { pass: false, problems: [err instanceof Error ? err.message : String(err)], cites: [] } });
          break;
        }
      }
    }
    campaigns.push(row);
  }
  const report: CreativeCycleReport = {
    version: 'truvian-creative-watch/1', startedAt, finishedAt: new Date().toISOString(), model, facts, campaigns,
    cost: { answers: answers.length, answered: answers.filter((a) => a.ok).length, telegraphUsd: Number(answers.reduce((t, a) => t + (a.costUsd ?? 0), 0).toFixed(4)) },
  };
  const signed = await signAnyMemo(report);
  const file = join(dir, `cre-${startedAt.replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify({ report, ...signed }, null, 2));
  for (const f of facts) console.error(`  ${f.key}: ${f.display ?? 'no usable answer'} ${f.note ?? ''} [${f.check.status}]`);
  for (const c of campaigns) console.error(`  ${c.id}: ${c.verdict}${c.after ? ` -> "${c.after.headline}"` : ''}${c.drafts.length ? ` (${c.drafts.length} draft(s))` : ''}`);
  console.error(`cycle ${startedAt}: ${report.cost.answered}/${report.cost.answers} answered, $${report.cost.telegraphUsd}; ${model.calls} Seed call(s), ${model.tokens} tokens -> ${file}`);
}

if (!arkKey) console.error('ARK_API_KEY is not set: outdated ads are found but no new copy is written');
for (let i = 0; i < cycles; i++) {
  await cycle();
  if (i < cycles - 1) await new Promise((r) => setTimeout(r, minutes * 60_000));
}
