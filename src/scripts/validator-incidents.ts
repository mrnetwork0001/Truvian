/**
 * #47 Validator Reliability & Incident Intelligence.
 *
 * Reproduces real, dated validator incidents (src/staking/incidents.ts) from
 * beacon data, quantifies the exposure of the validators involved (the
 * operator's own for an operator incident; P2P.org's Lido validators for a
 * network-wide one), and scores three ways of diagnosing each window against
 * what the public write-ups say happened:
 *
 *   rules     fixed thresholds over the beacon features (src/staking/incidents.ts)
 *   llm       Tencent Hunyuan (hy4) reading the same features
 *   llm+tg    Hunyuan reading the features plus news bought through Telegraph
 *             (NEWS_SEARCH_GENERAL, one routed and one pinned ask per window)
 *
 * Usage: npx tsx src/scripts/validator-incidents.ts [--only id,id] [--no-telegraph] [--no-llm] [--tg-max 0.18]
 * Writes staking/runs/incidents-<time>.json (signed).
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import { chat, firstJson, llmConfig, newUse } from '../shield/commerce/llm.js';
import {
  ARCHIVE, GENESIS_TIME, GWEI_PER_ETH, HEAD, attestationRewards, blockRewards, epochsSinceFinality, firstSlot, hasBlock, proposerDuties,
  validators, validatorsAt, type ValidatorRecord,
} from '../staking/beacon.js';
import { depositedKeys, operator } from '../staking/lido.js';
import { callLog, mapLimit } from '../staking/net.js';
import { emptyAgg, addEpoch, round, seededSample } from '../staking/assure.js';
import { featuresText, INCIDENTS, parseDiagnosis, ruleDiagnosis, scoreDiagnosis, type Diagnosis, type Features, type Incident } from '../staking/incidents.js';
import { RUNS_DIR, TgLedger, type Purchase } from '../staking/tg.js';

const arg = (name: string, dflt?: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : dflt; };
const flag = (name: string) => process.argv.includes(`--${name}`);
const ONLY = arg('only')?.split(',');
const NO_TG = flag('no-telegraph');
const NO_LLM = flag('no-llm');
const TG_MAX = Number(arg('tg-max', '0.18'));
const PRE = 3, POST = 1, SAMPLE = 600;
const NEWS_PIN = '7329'; // NewsWire News Search (catalog id), a competing news specialist to the node's routed pick
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const epochAt = (iso: string, end = false) => Math.floor((Date.parse(iso) / 1000 - GENESIS_TIME - (end ? 1 : 0)) / 384);

const opCache = new Map<number, { name: string; recs: ValidatorRecord[] }>();
async function operatorRecords(id: number) {
  const hit = opCache.get(id);
  if (hit) return hit;
  const op = await operator(id);
  const keys = await depositedKeys(id, op.deposited);
  const recs = await validators(keys, 'finalized');
  const v = { name: op.name, recs };
  opCache.set(id, v);
  return v;
}

async function features(inc: Incident, finalizedSlot: number): Promise<{ f: Features; detail: Record<string, unknown> }> {
  const a = epochAt(inc.from), b = epochAt(inc.to, true);
  const from = a - PRE, to = b + POST;
  const cohortOp = inc.operatorId ?? 2;
  const op = await operatorRecords(cohortOp);
  const active = (r: ValidatorRecord) => r.activationEpoch <= from && r.exitEpoch > to;
  const cohort = op.recs.filter(active).map((r) => r.index).sort((x, y) => x - y);
  const cohortSet = new Set(cohort);
  const slashedInWindow = op.recs.filter((r) => r.slashed && r.withdrawableEpoch - 8192 >= from && r.withdrawableEpoch - 8192 <= to);
  // network sample: seeded by the window's first epoch, kept if active through the window
  const cand = seededSample(SAMPLE * 6, 2_400_000, a);
  const candRecs = await validators(cand, 'finalized');
  const sample = candRecs.filter((r) => active(r) && !cohortSet.has(r.index)).slice(0, SAMPLE).map((r) => r.index);
  log(`  ${inc.id}: epochs ${a}-${b} (+${PRE}/-${POST}), cohort ${op.name} ${cohort.length}, sample ${sample.length}, slashed in window ${slashedInWindow.length}`);
  const ids = [...cohort, ...sample];
  const atStart = await validatorsAt(firstSlot(from), ids);
  const eb = new Map(atStart.map((r) => [r.index, r.effectiveBalance]));
  const epochs: number[] = [];
  for (let e = from; e <= to; e++) epochs.push(e);
  const rewards = await mapLimit(epochs, 3, (e) => attestationRewards(e, ids));
  const per: Array<{ epoch: number; netMissed: number; netN: number; cohMissed: number; cohN: number; cohIdeal: number; cohActual: number; netIdeal: number; netActual: number }> = [];
  const cohortMissedAny = new Set<number>();
  for (const rw of rewards) {
    const row = { epoch: rw.epoch, netMissed: 0, netN: 0, cohMissed: 0, cohN: 0, cohIdeal: 0, cohActual: 0, netIdeal: 0, netActual: 0 };
    for (const i of ids) {
      const ag = emptyAgg(i);
      if (!addEpoch(ag, rw, eb.get(i) ?? 32 * GWEI_PER_ETH)) continue;
      if (cohortSet.has(i)) {
        row.cohN++; row.cohMissed += ag.missed; row.cohIdeal += ag.idealGwei; row.cohActual += ag.actualGwei;
        if (ag.missed && rw.epoch >= a && rw.epoch <= to) cohortMissedAny.add(i);
      } else { row.netN++; row.netMissed += ag.missed; row.netIdeal += ag.idealGwei; row.netActual += ag.actualGwei; }
    }
    per.push(row);
  }
  const pre = per.filter((p) => p.epoch < a), win = per.filter((p) => p.epoch >= a);
  const rate = (m: number, n: number) => (n ? m / n : 0);
  const sum = (xs: typeof per, k: keyof (typeof per)[number]) => xs.reduce((s, p) => s + (p[k] as number), 0);
  // blocks: every slot of the window and of the epochs before it
  const slotsPre: number[] = [], slotsWin: number[] = [];
  for (let s = firstSlot(from); s < firstSlot(a); s++) slotsPre.push(s);
  for (let s = firstSlot(a); s < firstSlot(b + 1); s++) slotsWin.push(s);
  const presentPre = await mapLimit(slotsPre, 4, (s) => hasBlock(s, finalizedSlot));
  const presentWin = await mapLimit(slotsWin, 4, (s) => hasBlock(s, finalizedSlot));
  const finDist = await mapLimit(epochs.filter((e) => e >= a && e <= to), 3, (e) => epochsSinceFinality(e));
  // the cohort's proposal duties in the window
  const duties = (await mapLimit(epochs.filter((e) => e >= a && e <= b), 3, (e) => proposerDuties(e))).flat().filter((d) => cohortSet.has(d.validatorIndex));
  const dutyBlocks = await mapLimit(duties, 3, async (d) => ({ ...d, produced: (await hasBlock(d.slot, finalizedSlot)).present }));
  const missedDuties = dutyBlocks.filter((d) => !d.produced);
  // value of a missed proposal: the consensus reward of the next produced block (execution value not estimated)
  const missedValue = await mapLimit(missedDuties, 2, async (d) => {
    for (let s = d.slot + 1; s <= d.slot + 8; s++) if ((await hasBlock(s, finalizedSlot)).present) return (await blockRewards(s)).total;
    return 0;
  });
  const winCohort = per.filter((p) => p.epoch >= a);
  const elevated = winCohort.filter((p) => rate(p.cohMissed, p.cohN) >= Math.max(0.2, 5 * rate(p.netMissed, p.netN))).length;
  const lostGwei = sum(winCohort, 'cohIdeal') - sum(winCohort, 'cohActual');
  const f: Features = {
    epochs: [a, b],
    network: {
      sample: sample.length, preMissedRate: round(rate(sum(pre, 'netMissed'), sum(pre, 'netN')), 5),
      peakMissedRate: round(Math.max(0, ...win.map((p) => rate(p.netMissed, p.netN))), 5),
      windowMissedRate: round(rate(sum(win, 'netMissed'), sum(win, 'netN')), 5),
      windowEffectiveness: round(sum(win, 'netActual') / Math.max(1, sum(win, 'netIdeal')), 5),
      missedSlots: presentWin.filter((x) => !x.present).length, slots: slotsWin.length,
      preMissedSlotRate: round(presentPre.filter((x) => !x.present).length / Math.max(1, slotsPre.length), 4),
      maxEpochsSinceFinality: Math.max(0, ...finDist),
    },
    cohort: {
      name: inc.operatorId === null ? `P2P.org (Lido operator 2), exposure` : `${op.name} (Lido operator ${cohortOp})`,
      validators: cohort.length, preMissedRate: round(rate(sum(pre, 'cohMissed'), sum(pre, 'cohN')), 5),
      peakMissedRate: round(Math.max(0, ...win.map((p) => rate(p.cohMissed, p.cohN))), 5),
      windowMissedRate: round(rate(sum(win, 'cohMissed'), sum(win, 'cohN')), 5),
      windowEffectiveness: round(sum(win, 'cohActual') / Math.max(1, sum(win, 'cohIdeal')), 5),
      shareWithMisses: round(cohortMissedAny.size / Math.max(1, cohort.length), 4), elevatedEpochs: elevated,
      lostEth: round(lostGwei / GWEI_PER_ETH, 6), slashedInWindow: slashedInWindow.length, proposalDuties: duties.length, proposalsMissed: missedDuties.length,
    },
  };
  const missedProposalClEth = round(missedValue.reduce((s, x) => s + x, 0) / GWEI_PER_ETH, 6);
  return {
    f,
    detail: {
      cohortOperator: cohortOp, perEpoch: per.map((p) => ({ epoch: p.epoch, networkMissedRate: round(rate(p.netMissed, p.netN), 5), cohortMissedRate: round(rate(p.cohMissed, p.cohN), 5), cohortLostEth: round((p.cohIdeal - p.cohActual) / GWEI_PER_ETH, 6) })),
      slashed: slashedInWindow.map((r) => ({ index: r.index, slashedEpoch: r.withdrawableEpoch - 8192 })),
      missedProposals: missedDuties.map((d, i) => ({ slot: d.slot, validator: d.validatorIndex, clEstimateGwei: missedValue[i] })),
      exposureEstimateEth: round(lostGwei / GWEI_PER_ETH + missedProposalClEth, 6), missedProposalClEth,
      epochsSinceFinality: finDist,
    },
  };
}

const SYSTEM = `You are a validator reliability analyst for an institutional staking desk. Diagnose one window of Ethereum beacon-chain data.
Definitions: scope "network" = many unrelated validators were affected; "operator" = only the watched operator's validators; "none" = nothing abnormal.
kind: "client-bug" = a bug in consensus or execution client software; "infrastructure" = hardware, hosting, data-centre or network failure; "operator-change" = an upgrade, migration, configuration change or human error by the operator; "slashing" = validators were slashed; "none" = no incident.
If sourced news is given, use it only when it is about the same date and the same validators; otherwise ignore it.
Answer with JSON only: {"scope":"network|operator|none","kind":"client-bug|infrastructure|operator-change|slashing|none","client":"<client software at the root cause, or null>","rootCause":"<one sentence>","confidence":<0-1>}`;

function newsText(ps: Array<Purchase | null>): string {
  const ok = ps.filter((p): p is Purchase => !!p && p.ok);
  if (!ok.length) return 'Sourced news (Telegraph NEWS_SEARCH): no usable answer.';
  return ok.map((p, i) => {
    const f = p.fields ?? {};
    const src = Array.isArray(f.sources) ? (f.sources as unknown[]).slice(0, 6).map(String).join('; ') : '';
    return `Sourced news ${i + 1} (Telegraph NEWS_SEARCH, miner ${p.minerName ?? p.minerId}): ${String(f.answer ?? f.brief ?? '').slice(0, 1800)}${src ? `\nSources: ${src}` : ''}`;
  }).join('\n\n');
}

async function llmDiagnose(user: string, use: ReturnType<typeof newUse>): Promise<{ d: Diagnosis | null; raw: string; error: string | null }> {
  try {
    const { text } = await chat(SYSTEM, user, use, 600);
    return { d: parseDiagnosis(firstJson(text)), raw: text.slice(0, 1500), error: null };
  } catch (err) {
    return { d: null, raw: '', error: err instanceof Error ? err.message : String(err) };
  }
}

const startedAt = new Date().toISOString();
const ledger = new TgLedger(TG_MAX);
const cfg = llmConfig();
if (!NO_LLM && (!cfg || cfg.provider !== 'tencent-hunyuan')) throw new Error('Hunyuan is not configured (HUNYUAN_API_KEY, HUNYUAN_BASE_URL, HUNYUAN_MODEL)');
const use = cfg ? newUse(cfg) : null;
const head = await fetch(`${HEAD}/eth/v1/beacon/states/head/finality_checkpoints`).then((r) => r.json() as Promise<any>);
const finalizedSlot = firstSlot(Number(head.data.finalized.epoch));
const results: any[] = [];
for (const inc of INCIDENTS.filter((i) => !ONLY || ONLY.includes(i.id))) {
  log(`incident ${inc.id}`);
  const { f, detail } = await features(inc, finalizedSlot);
  const context = `${featuresText(inc, f)}\n${inc.operatorId === null ? 'The watched validators are P2P.org\'s Lido validators, shown for exposure; the question is what happened on the network.' : `The watched validators are those of Lido node operator ${inc.operatorName}.`}`;
  const rules = ruleDiagnosis(f);
  let news: Array<Purchase | null> = [];
  if (!NO_TG) {
    const day = new Date(inc.from).toUTCString().slice(5, 16);
    const query = inc.operatorId !== null ? `${inc.operatorName} Lido validators outage ${day}` : `Ethereum mainnet validators missed attestations ${day}`;
    news = [
      await ledger.routed(`#47 ${inc.id}`, 'NEWS_SEARCH_GENERAL', { query }, query),
      await ledger.pinned(`#47 ${inc.id}`, NEWS_PIN, 'NEWS_SEARCH_GENERAL', { query }),
    ];
  }
  const llm = NO_LLM || !use ? null : await llmDiagnose(context, use);
  const llmTg = NO_LLM || !use || NO_TG ? null : await llmDiagnose(`${context}\n\n${newsText(news)}`, use);
  const methods = {
    rules: { diagnosis: rules, score: scoreDiagnosis(rules, inc) },
    llm: llm?.d ? { diagnosis: llm.d, score: scoreDiagnosis(llm.d, inc), raw: llm.raw } : { error: llm?.error ?? 'not run' },
    llmTelegraph: llmTg?.d ? { diagnosis: llmTg.d, score: scoreDiagnosis(llmTg.d, inc), raw: llmTg.raw } : { error: llmTg?.error ?? 'not run' },
  };
  const reported = inc.truth.reportedLossEth;
  results.push({
    incident: { id: inc.id, title: inc.title, from: inc.from, to: inc.to, operator: inc.operatorName, truth: inc.truth, sources: inc.sources },
    features: f, detail, methods,
    exposure: { measuredEth: detail.exposureEstimateEth, reportedEth: reported, ratio: reported ? round((detail.exposureEstimateEth as number) / reported, 3) : null, note: 'measured = attestation rewards lost vs ideal over the window and one epoch after, plus the consensus reward of the next block for each missed proposal; execution-layer value of missed proposals is not estimated. For a network incident it is the exposure of P2P.org\'s Lido validators, not the network loss.' },
    telegraph: news.filter(Boolean).map((p) => ({ miner: p!.minerName, minerId: p!.minerId, mode: p!.mode, ok: p!.ok, brief: p!.fields?.brief ?? null, sources: p!.fields?.sources ?? null, receipt: p!.receipt?.hash ?? null, signal: p!.signal, costUsd: p!.costUsd, error: p!.error })),
  });
  log(`  rules ${JSON.stringify(methods.rules.score)}; llm ${'score' in methods.llm ? JSON.stringify(methods.llm.score) : methods.llm.error}; llm+tg ${'score' in methods.llmTelegraph ? JSON.stringify(methods.llmTelegraph.score) : methods.llmTelegraph.error}`);
}

const tally = (k: 'rules' | 'llm' | 'llmTelegraph') => {
  let pts = 0, max = 0, scope = 0, kind = 0, n = 0;
  for (const r of results) { const m = r.methods[k]; if (!m.score) continue; n++; pts += m.score.points; max += m.score.max; scope += m.score.scope ? 1 : 0; kind += m.score.kind ? 1 : 0; }
  return { windows: n, points: pts, max, accuracy: max ? round(pts / max, 3) : null, scopeRight: scope, kindRight: kind };
};
const record = {
  version: 'truvian-validator-incidents/1', useCase: '#47 Validator Reliability & Incident Intelligence', startedAt, finishedAt: new Date().toISOString(),
  sources: { beaconHead: HEAD, beaconArchive: ARCHIVE, lidoRegistry: '0x55032650b14df07b85bF18A3a3eC8E0Af2e028d5', calls: callLog },
  llm: use ? { ...use, note: 'Hunyuan hy4 through OpenRouter pinned to the Tencent provider, reasoning off' } : null,
  scoring: 'one point for scope, one for kind, one for naming the root-cause client when the write-up names one',
  totals: { rules: tally('rules'), llm: tally('llm'), llmTelegraph: tally('llmTelegraph') },
  results,
  telegraph: ledger.summary(),
};
mkdirSync(RUNS_DIR, { recursive: true });
const path = join(RUNS_DIR, `incidents-${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(path, JSON.stringify({ record, ...(await signAnyMemo(record)) }, null, 2));
log(`wrote ${path}`);
console.log(JSON.stringify(record.totals, null, 2));
for (const r of results) console.log(`${r.incident.id}: measured ${r.exposure.measuredEth} ETH vs reported ${r.exposure.reportedEth}; rules ${r.methods.rules.diagnosis.scope}/${r.methods.rules.diagnosis.kind}`);
