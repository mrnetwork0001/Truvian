/**
 * #45 Institutional Staking Reward & Performance Assurance: the pure rules.
 *
 * Inputs are beacon and execution facts (attestation rewards per epoch,
 * proposer duties, blocks, balances, withdrawals); outputs are per-validator
 * and per-set figures and the discrepancies between what was expected, what
 * the chain paid, and what a provider reported. No network here: tested in
 * src/scripts/test-staking.ts.
 *
 * Definitions (Altair-and-later accounting, as the beacon API reports it):
 *  - ideal reward: what the validator's effective balance would have earned
 *    for a timely, correct source, target and head vote in that epoch
 *    (the node's ideal_rewards row for that effective balance).
 *  - actual reward: head + target + source + inactivity as paid (penalties negative).
 *  - missed attestation: no timely source and no timely target credit
 *    (both components zero or negative): the vote was not included in time.
 *  - wrong target / late source / wrong head: the component that was lost
 *    while the attestation was otherwise counted.
 */
import type { EpochRewards, RewardParts } from './beacon.js';

export interface ValidatorAgg {
  index: number;
  epochs: number;
  idealGwei: number;
  actualGwei: number;
  missed: number;
  lateSource: number;
  wrongTarget: number;
  wrongHead: number;
  inactivityGwei: number;
  /** epochs in an inactivity leak, not classified */
  leakEpochs: number;
}

export const emptyAgg = (index: number): ValidatorAgg => ({ index, epochs: 0, idealGwei: 0, actualGwei: 0, missed: 0, lateSource: 0, wrongTarget: 0, wrongHead: 0, inactivityGwei: 0, leakEpochs: 0 });

const sumIdeal = (p: RewardParts) => p.head + p.target + p.source + p.inclusionDelay;
const sumActual = (p: RewardParts) => p.head + p.target + p.source + p.inclusionDelay + p.inactivity;

/** Add one epoch's rewards for one validator with effective balance `eb` (gwei). Returns false when the node had no row. */
export function addEpoch(agg: ValidatorAgg, rewards: EpochRewards, eb: number): boolean {
  const t = rewards.total.get(agg.index);
  const ideal = rewards.ideal.get(eb);
  if (!t || !ideal) return false;
  agg.epochs++;
  agg.idealGwei += sumIdeal(ideal);
  agg.actualGwei += sumActual(t);
  agg.inactivityGwei += t.inactivity;
  // In an inactivity leak (no finality for 4+ epochs) no vote earns a reward, so a zero cannot tell a
  // missed vote from a counted one: the epoch is counted for rewards but not classified.
  if (ideal.source <= 0 && ideal.target <= 0) { agg.leakEpochs++; return true; }
  const src = t.source > 0, tgt = t.target > 0;
  if (!src && !tgt) agg.missed++;
  else {
    if (!src) agg.lateSource++;
    if (!tgt) agg.wrongTarget++;
    if (ideal.head > 0 && t.head <= 0) agg.wrongHead++;
  }
  return true;
}

export interface SetSummary {
  validators: number;
  duties: number;
  missed: number;
  missedRate: number;
  lateSource: number;
  wrongTarget: number;
  wrongHead: number;
  idealGwei: number;
  actualGwei: number;
  /** actual / ideal, the attestation effectiveness of the set */
  effectiveness: number;
  lostGwei: number;
  /** validators with at least one missed attestation */
  withMisses: number;
  /** the 5 validators with the most missed attestations */
  worst: Array<{ index: number; missed: number; effectiveness: number }>;
}

export function summarizeSet(aggs: ValidatorAgg[]): SetSummary {
  const s = { validators: aggs.length, duties: 0, missed: 0, lateSource: 0, wrongTarget: 0, wrongHead: 0, idealGwei: 0, actualGwei: 0, withMisses: 0 };
  for (const a of aggs) {
    s.duties += a.epochs; s.missed += a.missed; s.lateSource += a.lateSource; s.wrongTarget += a.wrongTarget; s.wrongHead += a.wrongHead;
    s.idealGwei += a.idealGwei; s.actualGwei += a.actualGwei; if (a.missed > 0) s.withMisses++;
  }
  const worst = [...aggs].sort((x, y) => y.missed - x.missed || x.index - y.index).slice(0, 5)
    .map((a) => ({ index: a.index, missed: a.missed, effectiveness: a.idealGwei ? round(a.actualGwei / a.idealGwei, 6) : 0 }));
  return {
    ...s, missedRate: s.duties ? round(s.missed / s.duties, 6) : 0,
    effectiveness: s.idealGwei ? round(s.actualGwei / s.idealGwei, 6) : 0,
    lostGwei: s.idealGwei - s.actualGwei, worst,
  };
}

export function round(x: number, d: number): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

/** Integer square root (the spec's integer_squareroot). */
export function isqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = n, y = (x + 1n) / 2n;
  while (y < x) { x = y; y = (x + n / x) / 2n; }
  return x;
}

/**
 * Altair sync-committee reward per participating member per slot, in gwei,
 * from the total active balance (spec: process_sync_aggregate).
 */
export function syncRewardPerSlot(totalActiveGwei: bigint): bigint {
  const INCREMENT = 1_000_000_000n;
  const brpi = (INCREMENT * 64n) / isqrt(totalActiveGwei);
  const totalIncrements = totalActiveGwei / INCREMENT;
  const totalBaseRewards = brpi * totalIncrements;
  const maxParticipantRewards = (totalBaseRewards * 2n) / 64n / 32n;
  return maxParticipantRewards / 512n;
}

/** Expected proposals for a set over `slots` slots: its share of active stake times the slots. */
export function expectedProposals(setStakeGwei: number, activeStakeGwei: number, slots: number): number {
  return activeStakeGwei > 0 ? (setStakeGwei / activeStakeGwei) * slots : 0;
}

/** Poisson probability of seeing at most k events when `lambda` are expected (luck, not fault). */
export function poissonCdf(k: number, lambda: number): number {
  let term = Math.exp(-lambda), sum = term;
  for (let i = 1; i <= k; i++) { term *= lambda / i; sum += term; }
  return Math.min(1, sum);
}

export interface BalanceRecon {
  index: number;
  startGwei: number;
  endGwei: number;
  withdrawnGwei: number;
  attestationGwei: number;
  proposerGwei: number;
  /** end - start + withdrawn - attestation - proposer: sync committee rewards, slashing, top-ups, or an error */
  residualGwei: number;
  syncMember: boolean;
}

export function reconcileBalance(r: Omit<BalanceRecon, 'residualGwei'>): BalanceRecon {
  return { ...r, residualGwei: r.endGwei - r.startGwei + r.withdrawnGwei - r.attestationGwei - r.proposerGwei };
}

/**
 * Lido's exited count reconciled with the beacon chain: the registry's
 * totalExitedValidators is written by the AccountingOracle from the beacon
 * state at its reference slot, so it should equal the operator's keys whose
 * exit epoch is at or before the reference epoch.
 */
export function reconcileExited(registryExited: number, exitEpochs: number[], refEpoch: number) {
  const beaconAtRef = exitEpochs.filter((e) => e <= refEpoch).length;
  return { registryExited, beaconExitedAtRef: beaconAtRef, difference: registryExited - beaconAtRef, agrees: registryExited === beaconAtRef };
}

/** Annualised rate from a gain over a period: (gain / principal) * (year / period). */
export function annualise(gainGwei: number, principalGwei: number, seconds: number): number {
  return principalGwei > 0 && seconds > 0 ? (gainGwei / principalGwei) * ((365.25 * 86400) / seconds) : 0;
}

/** A deterministic sample of `n` integers in [0, max), seeded (mulberry32), for a reproducible baseline. */
export function seededSample(n: number, max: number, seed: number): number[] {
  let a = seed >>> 0;
  const rnd = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const out = new Set<number>();
  while (out.size < Math.min(n, max)) out.add(Math.floor(rnd() * max));
  return [...out].sort((x, y) => x - y);
}
