/**
 * #45 Institutional Staking Reward & Performance Assurance (P2P.org).
 *
 * Reconciles, over a window of finalized epochs, the staking performance and
 * rewards of every active validator P2P.org runs for Lido (operator 2 of
 * Lido's curated module, identified on chain: src/staking/lido.ts), against a
 * seeded random sample of the whole network as the baseline:
 *
 *  1. Lido's reported counts (deposited, exited, stuck) vs the beacon chain.
 *  2. Expected vs actual attestation rewards, epoch by epoch; missed,
 *     late-source, wrong-target and wrong-head votes.
 *  3. Proposals: duties, blocks produced or missed, consensus and
 *     execution-layer rewards, and whether each block paid Lido's EL rewards
 *     vault (Lido's fee-recipient rule); expected proposals from stake share.
 *  4. Balance reconciliation per validator: end - start + withdrawals must
 *     equal attestation + proposer rewards (+ sync committee rewards).
 *  5. Realised rate vs Lido's published APR (eth-api.lido.fi).
 *  6. Telegraph: VALIDATOR_PERFORMANCE_VERIFY answers (effective balance)
 *     from routed and pinned miners, judged against the finalized state.
 *
 * Usage:
 *   npx tsx src/scripts/staking-assure.ts [--operator 2] [--epochs 225] [--baseline 600]
 *        [--end <epoch>] [--tg-max 0.08] [--no-telegraph] [--loop N --every-epochs K]
 * Env: DOTENV_CONFIG_PATH (TELEGRAPH_API_KEY, SHIELD_MEMO_KEY for signing).
 * Writes staking/runs/assure-<time>.json (signed like a Shield memo).
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';
import {
  ARCHIVE, HEAD, attestationRewards, balancesAt, block, blockRewards, finality, firstSlot, GWEI_PER_ETH, inclusionGlobal,
  proposerDuties, slotTime, syncCommittee, validators, validatorsAt, type ValidatorRecord,
} from '../staking/beacon.js';
import { blocksLite, elReward } from '../staking/exec.js';
import { depositedKeys, EL_REWARDS_VAULT, LIDO_CREDENTIALS, lastOracleRefSlot, operator } from '../staking/lido.js';
import { callLog, fetchJson, mapLimit } from '../staking/net.js';
import {
  addEpoch, annualise, emptyAgg, expectedProposals, poissonCdf, reconcileBalance, reconcileExited, round, seededSample,
  summarizeSet, syncRewardPerSlot, type ValidatorAgg,
} from '../staking/assure.js';
import { RUNS_DIR, TgLedger, rankedMiners } from '../staking/tg.js';

const arg = (name: string, dflt?: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : dflt; };
const flag = (name: string) => process.argv.includes(`--${name}`);
const OPERATOR = Number(arg('operator', '2'));
const EPOCHS = Number(arg('epochs', '225'));
const BASELINE = Number(arg('baseline', '600'));
const TG_MAX = Number(arg('tg-max', '0.08'));
const NO_TG = flag('no-telegraph');
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const eth = (gwei: number) => round(gwei / GWEI_PER_ETH, 6);

async function runOnce(endOverride?: number) {
  const startedAt = new Date().toISOString();
  const fin = await finality();
  const E = endOverride ?? fin.finalizedEpoch - 3;
  const S = E - EPOCHS + 1;
  const startSlot = firstSlot(S + 1), endSlot = firstSlot(E + 2);
  const finalizedSlot = firstSlot(fin.finalizedEpoch);
  log(`window epochs ${S}..${E} (${slotTime(firstSlot(S)).toISOString()} to ${slotTime(firstSlot(E + 1)).toISOString()}), balance slots ${startSlot}..${endSlot}`);

  // 1. Lido's registry and the beacon chain
  const op = await operator(OPERATOR);
  log(`operator ${op.id} "${op.name}": deposited ${op.deposited}, exited ${op.exited}, stuck ${op.stuck}`);
  const keys = await depositedKeys(OPERATOR, op.deposited);
  const recs = await validators(keys, 'finalized');
  const byKey = new Map(recs.map((r) => [r.pubkey.toLowerCase(), r]));
  const unknownKeys = keys.filter((k) => !byKey.has(k.toLowerCase())).length;
  const statusCounts: Record<string, number> = {};
  for (const r of recs) statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;
  const refSlot = await lastOracleRefSlot();
  const exitedRecon = reconcileExited(op.exited, recs.map((r) => r.exitEpoch), Math.floor(refSlot / 32));
  const wrongCreds = recs.filter((r) => r.withdrawalCredentials.toLowerCase() !== LIDO_CREDENTIALS).map((r) => r.index);
  const slashedKeys = recs.filter((r) => r.slashed).map((r) => r.index);

  const inWindow = (r: ValidatorRecord) => r.activationEpoch <= S && r.exitEpoch > E + 2;
  const set = recs.filter(inWindow).sort((a, b) => a.index - b.index);
  const partial = recs.filter((r) => !inWindow(r) && r.activationEpoch <= E + 2 && r.exitEpoch > S).map((r) => r.index);
  const setIdx = set.map((r) => r.index);
  const setStake = set.reduce((s, r) => s + r.effectiveBalance, 0);
  log(`active through the window: ${set.length}; partly active: ${partial.length}`);

  // Baseline: a seeded random sample of validator indices, kept if active through the window and not the operator's
  const maxIndex = Math.max(...recs.map((r) => r.index), 2_000_000) + 400_000;
  const candidates = seededSample(BASELINE * 4, maxIndex, S);
  const candRecs = await validators(candidates, 'finalized');
  const opSet = new Set(recs.map((r) => r.index));
  const base = candRecs.filter((r) => inWindow(r) && !opSet.has(r.index)).slice(0, BASELINE);
  const baseIdx = base.map((r) => r.index);
  log(`baseline sample: ${base.length} active validators (seed ${S}, from ${candidates.length} drawn)`);

  // Effective balance at the window's start, for the ideal-reward row
  const atStart = await validatorsAt(startSlot, [...setIdx, ...baseIdx]);
  const ebStart = new Map(atStart.map((r) => [r.index, r.effectiveBalance]));

  // 2. Attestation rewards, epoch by epoch
  const aggs = new Map<number, ValidatorAgg>();
  for (const i of [...setIdx, ...baseIdx]) aggs.set(i, emptyAgg(i));
  const epochs: number[] = [];
  for (let e = S; e <= E; e++) epochs.push(e);
  const series: Array<{ epoch: number; setMissed: number; setEffectiveness: number; baseMissedRate: number }> = [];
  let noRow = 0, done = 0;
  const all = [...setIdx, ...baseIdx];
  const perEpoch = await mapLimit(epochs, 3, async (e) => {
    const rw = await attestationRewards(e, all);
    if (++done % 25 === 0) log(`rewards ${done}/${epochs.length}`);
    return rw;
  });
  for (const rw of perEpoch) {
    let sMiss = 0, sIdeal = 0, sAct = 0, bMiss = 0, bN = 0;
    for (const i of all) {
      const a = aggs.get(i)!;
      const before = { ...a };
      if (!addEpoch(a, rw, ebStart.get(i) ?? 32 * GWEI_PER_ETH)) { noRow++; continue; }
      if (opSet.has(i)) { sMiss += a.missed - before.missed; sIdeal += a.idealGwei - before.idealGwei; sAct += a.actualGwei - before.actualGwei; }
      else { bMiss += a.missed - before.missed; bN++; }
    }
    series.push({ epoch: rw.epoch, setMissed: sMiss, setEffectiveness: sIdeal ? round(sAct / sIdeal, 5) : 0, baseMissedRate: bN ? round(bMiss / bN, 5) : 0 });
  }
  const setSummary = summarizeSet(setIdx.map((i) => aggs.get(i)!));
  const baseSummary = summarizeSet(baseIdx.map((i) => aggs.get(i)!));
  log(`set effectiveness ${setSummary.effectiveness}, missed ${setSummary.missed}/${setSummary.duties}; baseline ${baseSummary.effectiveness}, ${baseSummary.missed}/${baseSummary.duties}`);

  // 3. Proposals
  const dutyEpochs: number[] = [];
  for (let e = S + 1; e <= E + 2; e++) dutyEpochs.push(e);
  const duties = (await mapLimit(dutyEpochs, 3, (e) => proposerDuties(e))).flat().filter((d) => d.slot > startSlot && d.slot <= endSlot);
  const setDuties = duties.filter((d) => opSet.has(d.validatorIndex) && setIdx.includes(d.validatorIndex));
  const baseSet = new Set(baseIdx);
  const baseDuties = duties.filter((d) => baseSet.has(d.validatorIndex));
  const proposals = await mapLimit(setDuties, 2, async (d) => {
    const b = await block(d.slot, finalizedSlot);
    if (!b) return { slot: d.slot, validator: d.validatorIndex, produced: false } as const;
    const cl = await blockRewards(d.slot);
    const el = b.elBlock !== null ? await elReward(b.elBlock, EL_REWARDS_VAULT) : null;
    const paysVault = !!el && (el.feeRecipient === EL_REWARDS_VAULT || BigInt(el.paidToPayeeWei) > 0n);
    return {
      slot: d.slot, validator: d.validatorIndex, produced: true, proposerMatches: b.proposer === d.validatorIndex, graffiti: b.graffiti,
      elBlock: b.elBlock, clRewardGwei: cl.total, elRewardWei: el?.payeeRewardWei ?? null, builtBy: el?.builtBy ?? null,
      feeRecipient: el?.feeRecipient ?? null, paysLidoVault: paysVault,
    } as const;
  });
  const baseProduced = await mapLimit(baseDuties, 3, async (d) => !!(await block(d.slot, finalizedSlot)));
  const act = await inclusionGlobal(Math.floor((await finality()).headSlot / 32) - 1).catch(() => null);
  const slotsInWindow = endSlot - startSlot;
  const expProp = act ? expectedProposals(setStake, act.activeGwei, slotsInWindow) : null;
  const produced = proposals.filter((p) => p.produced);
  const missedProposals = proposals.filter((p) => !p.produced);
  const clPropGwei = produced.reduce((s, p) => s + ('clRewardGwei' in p ? p.clRewardGwei : 0), 0);
  const elWei = produced.reduce((s, p) => s + BigInt('elRewardWei' in p && p.elRewardWei ? p.elRewardWei : '0'), 0n);
  log(`proposals: ${setDuties.length} duties, ${produced.length} produced, ${missedProposals.length} missed; expected ${expProp?.toFixed(2)}`);

  // 4. Withdrawals and balance reconciliation
  let elFrom: number | null = null, elTo: number | null = null;
  for (let s = startSlot + 1; s <= startSlot + 64 && elFrom === null; s++) { const b = await block(s, finalizedSlot); if (b?.elBlock) elFrom = b.elBlock; }
  for (let s = endSlot; s >= endSlot - 64 && elTo === null; s--) { const b = await block(s, finalizedSlot); if (b?.elBlock) elTo = b.elBlock; }
  if (elFrom === null || elTo === null) throw new Error('could not find the execution blocks bounding the window');
  log(`withdrawals: scanning execution blocks ${elFrom}..${elTo}`);
  const elBlocks = await blocksLite(elFrom, elTo);
  const withdrawn = new Map<number, number>();
  let withdrawalsSeen = 0;
  for (const b of elBlocks) for (const w of b.withdrawals) {
    withdrawalsSeen++;
    if (opSet.has(w.validatorIndex)) withdrawn.set(w.validatorIndex, (withdrawn.get(w.validatorIndex) ?? 0) + w.amountGwei);
  }
  const [balStart, balEnd] = [await balancesAt(startSlot, setIdx), await balancesAt(endSlot, setIdx)];
  const periodOf = (e: number) => Math.floor(e / 256);
  const syncPeriods = [...new Set([periodOf(S + 1), periodOf(E + 2)])];
  const syncMembers = new Set<number>();
  for (const p of syncPeriods) {
    const e = Math.max(p * 256, S + 1);
    for (const v of await syncCommittee(Math.min(endSlot, finalizedSlot), e)) if (opSet.has(v)) syncMembers.add(v);
  }
  const propByVal = new Map<number, number>();
  for (const p of produced) if ('clRewardGwei' in p) propByVal.set(p.validator, (propByVal.get(p.validator) ?? 0) + p.clRewardGwei);
  const recon = setIdx.map((i) => reconcileBalance({
    index: i, startGwei: balStart.get(i) ?? 0, endGwei: balEnd.get(i) ?? 0, withdrawnGwei: withdrawn.get(i) ?? 0,
    attestationGwei: aggs.get(i)!.actualGwei, proposerGwei: propByVal.get(i) ?? 0, syncMember: syncMembers.has(i),
  }));
  const nonSync = recon.filter((r) => !r.syncMember);
  const unexplained = nonSync.filter((r) => Math.abs(r.residualGwei) > 0);
  const syncPerSlot = act ? syncRewardPerSlot(BigInt(act.activeGwei)) : null;
  log(`reconciliation: ${nonSync.length - unexplained.length}/${nonSync.length} non-sync validators reconcile to the gwei; sync members ${syncMembers.size}`);

  // 5. Realised rate vs Lido's published APR
  const clIncome = recon.reduce((s, r) => s + r.endGwei - r.startGwei + r.withdrawnGwei, 0);
  const seconds = slotsInWindow * 12;
  const clApr = annualise(clIncome, setStake, seconds);
  const elApr = annualise(Number(elWei / 1_000_000_000n), setStake, seconds);
  const lidoLast = await fetchJson<any>('https://eth-api.lido.fi/v1/protocol/steth/apr/last').then((r) => r.body.data).catch((e) => ({ error: String(e) }));
  const lidoSma = await fetchJson<any>('https://eth-api.lido.fi/v1/protocol/steth/apr/sma').then((r) => ({ smaApr: r.body.data.smaApr, points: r.body.data.aprs.length })).catch((e) => ({ error: String(e) }));
  const baseClApr = null; // the baseline is judged on attestations only (no balance reads for it)

  // 6. Telegraph: effective balance checks
  const ledger = new TgLedger(TG_MAX);
  const tgChecks: any[] = [];
  if (!NO_TG) {
    const exitedOne = recs.filter((r) => r.status === 'withdrawal_done').sort((a, b) => b.index - a.index)[0];
    const compounding = candRecs.find((r) => r.status.startsWith('active') && r.effectiveBalance !== 32 * GWEI_PER_ETH && r.effectiveBalance > 32 * GWEI_PER_ETH);
    const targets: Array<{ label: string; rec: ValidatorRecord }> = [{ label: `active P2P.org (Lido) validator`, rec: set[Math.floor(set.length / 2)]! }];
    if (exitedOne) targets.push({ label: 'exited P2P.org (Lido) validator', rec: exitedOne });
    if (compounding) targets.push({ label: 'network validator with a compounding (0x02) balance', rec: compounding });
    const ranking = await rankedMiners('VALIDATOR_PERFORMANCE_VERIFY_GENERAL');
    // Specialists that say they read the beacon API, pinned in turn (catalog ids, read 2026-12-01)
    const specialists = ['914018', '1900999023', '793777'];
    let k = 0;
    for (const t of targets) {
      // read the effective balance again at the moment of asking (finalized state), so a change cannot be blamed on a miner
      const [now] = await validators([t.rec.index], 'finalized');
      const truth = now?.effectiveBalance ?? null;
      const params = { validator_index: t.rec.index };
      const q = `What is the effective balance of Ethereum beacon-chain validator index ${t.rec.index}, in gwei?`;
      const asks = [await ledger.routed(`#45 ${t.label}`, 'VALIDATOR_PERFORMANCE_VERIFY_GENERAL', params, q), await ledger.pinned(`#45 ${t.label}`, specialists[k++ % specialists.length]!, 'VALIDATOR_PERFORMANCE_VERIFY_GENERAL', params)];
      for (const a of asks) {
        if (!a) continue;
        const v = a.fields?.effective_balance;
        const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
        const asGwei = Number.isFinite(n) ? n : null;
        tgChecks.push({
          validator: t.rec.index, label: t.label, beaconEffectiveBalanceGwei: truth, answered: v ?? null,
          verdict: !a.ok ? 'no answer' : asGwei === null ? 'unreadable' : asGwei === truth ? 'exact' : truth !== null && asGwei * GWEI_PER_ETH === truth ? 'right value in ETH, not gwei' : 'wrong',
          miner: a.minerName, minerId: a.minerId, mode: a.mode, servedRank: a.servedRank, receipt: a.receipt?.hash ?? null, signal: a.signal, costUsd: a.costUsd, error: a.error,
        });
      }
    }
    log(`telegraph: ${tgChecks.length} answers, ${tgChecks.filter((c) => c.verdict === 'exact').length} exact; spent $${ledger.spentUsd.toFixed(2)}; ranking epoch ${ranking.epoch}`);
  }

  // Findings, each with its number
  const findings: string[] = [];
  findings.push(`Lido's registry says operator ${op.id} ("${op.name}") deposited ${op.deposited} validators and ${op.exited} exited; the beacon chain knows ${recs.length} of the ${keys.length} keys (${unknownKeys} unknown), all ${recs.length - wrongCreds.length === recs.length ? 'with' : 'NOT all with'} Lido's withdrawal credentials, ${exitedRecon.beaconExitedAtRef} exited at the oracle's reference epoch ${Math.floor(refSlot / 32)}: ${exitedRecon.agrees ? 'the reported exited count matches the chain exactly' : `a difference of ${exitedRecon.difference}`}. Slashed keys: ${slashedKeys.length}. Stuck (registry): ${op.stuck}.`);
  findings.push(`Attestations over ${EPOCHS} epochs: ${set.length} P2P.org validators, ${setSummary.duties} duties, ${setSummary.missed} missed (${(setSummary.missedRate * 100).toFixed(3)}%), effectiveness ${(setSummary.effectiveness * 100).toFixed(3)}% of ideal; network sample of ${base.length}: ${baseSummary.missed} missed (${(baseSummary.missedRate * 100).toFixed(3)}%), effectiveness ${(baseSummary.effectiveness * 100).toFixed(3)}%. Lost to imperfect votes: ${eth(setSummary.lostGwei)} ETH for the P2P.org set.`);
  findings.push(`Proposals: ${setDuties.length} duties (expected ${expProp === null ? 'n/a' : expProp.toFixed(2)} from stake share; P(at most ${setDuties.length}) = ${expProp === null ? 'n/a' : poissonCdf(setDuties.length, expProp).toFixed(3)}), ${produced.length} produced, ${missedProposals.length} missed; consensus rewards ${eth(clPropGwei)} ETH, execution rewards to Lido's vault ${round(Number(elWei) / 1e18, 6)} ETH; ${produced.filter((p) => 'paysLidoVault' in p && !p.paysLidoVault).length} block(s) did not pay Lido's EL rewards vault. Network sample: ${baseDuties.length} duties, ${baseProduced.filter((x) => !x).length} missed.`);
  findings.push(`Balance reconciliation: ${nonSync.length - unexplained.length} of ${nonSync.length} validators outside the sync committee reconcile to the gwei (end - start + withdrawals = attestation + proposer rewards); ${unexplained.length} do not${unexplained.length ? ` (largest residual ${Math.max(...unexplained.map((r) => Math.abs(r.residualGwei)))} gwei)` : ''}. ${syncMembers.size} sync committee member(s): residual ${recon.filter((r) => r.syncMember).map((r) => `${r.index}: ${eth(r.residualGwei)} ETH`).join(', ') || 'none'}${syncPerSlot ? ` (full participation pays ${syncPerSlot} gwei a slot)` : ''}.`);
  findings.push(`Realised gross rate of the set: consensus ${(clApr * 100).toFixed(3)}% + execution ${(elApr * 100).toFixed(3)}% = ${((clApr + elApr) * 100).toFixed(3)}% a year over this window; Lido publishes ${'apr' in lidoLast ? `${lidoLast.apr}% (last)` : 'n/a'} and ${'smaApr' in lidoSma ? `${Number(lidoSma.smaApr).toFixed(3)}% (7-day SMA)` : 'n/a'} for stETH holders, after Lido's 10% fee (gross equivalent ${'smaApr' in lidoSma ? (Number(lidoSma.smaApr) / 0.9).toFixed(3) : 'n/a'}%). One window's execution rewards depend on a handful of proposals, so the two are compared, not judged.`);
  if (tgChecks.length) findings.push(`Telegraph VALIDATOR_PERFORMANCE_VERIFY: ${tgChecks.filter((c) => c.verdict === 'exact').length} of ${tgChecks.length} answers gave the finalized effective balance exactly; ${tgChecks.filter((c) => c.verdict !== 'exact').map((c) => `${c.miner ?? c.minerId ?? 'no miner'} on ${c.validator}: ${c.verdict}${c.answered !== null ? ` (${c.answered})` : ''}`).join('; ') || 'no misses'}.`);

  const record = {
    version: 'truvian-staking-assure/1', useCase: '#45 Institutional Staking Reward & Performance Assurance', startedAt, finishedAt: new Date().toISOString(),
    sources: { beaconHead: HEAD, beaconArchive: ARCHIVE, executionRpc: process.env.STAKING_EL_RPC ?? 'https://ethereum-rpc.publicnode.com', lidoRegistry: '0x55032650b14df07b85bF18A3a3eC8E0Af2e028d5', lidoApi: 'https://eth-api.lido.fi/v1/protocol/steth/apr', calls: callLog },
    window: { startEpoch: S, endEpoch: E, epochs: EPOCHS, from: slotTime(firstSlot(S)).toISOString(), to: slotTime(firstSlot(E + 1)).toISOString(), balanceSlots: [startSlot, endSlot], finalizedEpochAtRun: fin.finalizedEpoch },
    operator: { ...op, keysOnBeacon: recs.length, unknownKeys, statusCounts, wrongCredentials: wrongCreds, slashed: slashedKeys, oracleRefSlot: refSlot, exitedReconciliation: exitedRecon },
    set: { validators: setIdx, partlyActive: partial.length, stakeGwei: setStake },
    baseline: { seed: S, drawn: candidates.length, validators: baseIdx },
    attestations: { set: setSummary, baseline: baseSummary, missingRows: noRow, series },
    proposals: { duties: setDuties.length, expected: expProp === null ? null : round(expProp, 3), luckPAtMost: expProp === null ? null : round(poissonCdf(setDuties.length, expProp), 4), activeStakeGwei: act?.activeGwei ?? null, list: proposals, clRewardGwei: clPropGwei, elRewardWei: elWei.toString(), baseline: { duties: baseDuties.length, missed: baseProduced.filter((x) => !x).length } },
    balances: { elBlocks: [elFrom, elTo], withdrawalsSeen, syncMembers: [...syncMembers], syncRewardPerSlotGwei: syncPerSlot?.toString() ?? null, reconciled: nonSync.length - unexplained.length, notReconciled: unexplained, syncResiduals: recon.filter((r) => r.syncMember).map((r) => ({ ...r, fullParticipationEveryBlockGwei: syncPerSlot === null ? null : (syncPerSlot * BigInt(slotsInWindow)).toString() })), totals: { startGwei: recon.reduce((s, r) => s + r.startGwei, 0), endGwei: recon.reduce((s, r) => s + r.endGwei, 0), withdrawnGwei: recon.reduce((s, r) => s + r.withdrawnGwei, 0) } },
    rates: { clApr: round(clApr, 6), elApr: round(elApr, 6), lidoLast, lidoSma, baseClApr },
    telegraph: { ...ledger.summary(), checks: tgChecks },
    findings,
  };
  mkdirSync(RUNS_DIR, { recursive: true });
  const path = join(RUNS_DIR, `assure-${startedAt.replace(/[:.]/g, '-')}.json`);
  writeFileSync(path, JSON.stringify({ record, ...(await signAnyMemo(record)) }, null, 2));
  log(`wrote ${path}`);
  for (const f of findings) console.log(`- ${f}`);
  return E;
}

const loops = Number(arg('loop', '1'));
const every = Number(arg('every-epochs', '25'));
let end = arg('end') ? Number(arg('end')) : undefined;
for (let i = 0; i < loops; i++) {
  const last = await runOnce(end);
  if (i + 1 < loops) {
    // continuous mode: wait until `every` more epochs are finalized past the last window, then reconcile again
    for (;;) {
      const f = await finality();
      if (f.finalizedEpoch - 3 >= last + every) { end = last + every; break; }
      await new Promise((r) => setTimeout(r, 60_000));
    }
  }
}
