/**
 * #46 Institutional Staking Allocation Intelligence: the pure part. Scores
 * staking options across networks from measured facts, applies sourced
 * intelligence (protocol changes read from Telegraph news, yield disputes
 * between Telegraph specialists and the primary source) as explicit,
 * recorded adjustments, and turns scores into an allocation under a simple
 * institutional policy. No network here.
 */

export interface StakingOption {
  id: string;
  network: 'ethereum' | 'solana' | 'cosmos' | 'polygon';
  label: string;
  /** Net reward rate to the staker, as a fraction (0.03 = 3%) */
  apr: number | null;
  aprSource: string;
  /** Yearly supply growth of the staked asset from issuance, when the protocol fixes it (fraction) */
  inflation: number | null;
  /** Days to get the asset back by the protocol's own exit path, measured now */
  exitDays: number | null;
  exitSource: string;
  /** USD in DEX pools that trade the position (an LST) against its base asset; null for native staking */
  dexLiquidityUsd: number | null;
  /** Fewest validators (or entities) that together hold more than a third of stake */
  nakamoto: number | null;
  /** Share of the network's stake behind the option's operator or protocol (fraction) */
  stakeShare: number | null;
  /** The operator's measured performance relative to the network: 1 = as good as the network, below 1 = worse */
  performanceRatio: number | null;
  performanceNote: string;
}

export interface Adjustment {
  optionIds: string[];
  dimension: 'reward' | 'exit' | 'decentralization' | 'performance' | 'protocol';
  delta: number;
  reason: string;
  /** Telegraph receipts or signals the reason rests on */
  evidence: string[];
}

export interface ScoredOption {
  id: string;
  label: string;
  network: StakingOption['network'];
  realYield: number | null;
  scores: { reward: number; exit: number; decentralization: number; performance: number; protocol: number };
  total: number;
  eligible: boolean;
  why: string[];
}

export const WEIGHTS = { reward: 0.35, exit: 0.25, decentralization: 0.15, performance: 0.15, protocol: 0.1 } as const;
/** Policy: positions must be exitable within 30 days; at most 40% in one network; liquid within 1 day if an LST has $50M+ of DEX liquidity */
export const POLICY = { maxExitDays: 30, maxPerNetwork: 0.4, lstLiquidUsd: 50_000_000 };

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Real yield: the reward net of the asset's own issuance, (1 + apr) / (1 + inflation) - 1. */
export function realYield(apr: number | null, inflation: number | null): number | null {
  if (apr === null) return null;
  return inflation === null ? apr : (1 + apr) / (1 + inflation) - 1;
}

/** Effective exit: one day when an LST has deep DEX liquidity, else the protocol's own exit time. */
export function effectiveExitDays(o: StakingOption): number | null {
  if (o.dexLiquidityUsd !== null && o.dexLiquidityUsd >= POLICY.lstLiquidUsd) return Math.min(1, o.exitDays ?? 1);
  return o.exitDays;
}

export function scoreOption(o: StakingOption, adjustments: Adjustment[] = []): ScoredOption {
  const why: string[] = [];
  const ry = realYield(o.apr, o.inflation);
  // reward: 6% real yield or more is full marks; a negative real yield is zero
  let reward = ry === null ? 0 : clamp(ry / 0.06);
  if (o.inflation !== null && o.apr !== null) why.push(`real yield ${(ry! * 100).toFixed(2)}% (${(o.apr * 100).toFixed(2)}% reward against ${(o.inflation * 100).toFixed(2)}% issuance)`);
  const exitD = effectiveExitDays(o);
  let exit = exitD === null ? 0 : clamp(1 - exitD / POLICY.maxExitDays);
  let decentralization = o.nakamoto === null ? 0.5 : clamp(o.nakamoto / 20);
  if (o.stakeShare !== null && o.stakeShare > 0.2) { decentralization *= 0.5; why.push(`${(o.stakeShare * 100).toFixed(1)}% of the network's stake sits behind this option`); }
  let performance = o.performanceRatio === null ? 0.5 : clamp(o.performanceRatio);
  let protocol = 1;
  for (const a of adjustments.filter((x) => x.optionIds.includes(o.id))) {
    if (a.dimension === 'reward') reward = clamp(reward + a.delta);
    if (a.dimension === 'exit') exit = clamp(exit + a.delta);
    if (a.dimension === 'decentralization') decentralization = clamp(decentralization + a.delta);
    if (a.dimension === 'performance') performance = clamp(performance + a.delta);
    if (a.dimension === 'protocol') protocol = clamp(protocol + a.delta);
    why.push(`${a.dimension} ${a.delta > 0 ? '+' : ''}${a.delta}: ${a.reason}`);
  }
  const scores = { reward: r3(reward), exit: r3(exit), decentralization: r3(decentralization), performance: r3(performance), protocol: r3(protocol) };
  const total = r3(100 * (WEIGHTS.reward * reward + WEIGHTS.exit * exit + WEIGHTS.decentralization * decentralization + WEIGHTS.performance * performance + WEIGHTS.protocol * protocol));
  const eligible = exitD !== null && exitD <= POLICY.maxExitDays && o.apr !== null;
  if (!eligible) why.push(o.apr === null ? 'no reward rate could be measured' : `exit takes ${exitD === null ? 'an unknown time' : `${exitD.toFixed(1)} days`}, over the ${POLICY.maxExitDays}-day policy`);
  return { id: o.id, label: o.label, network: o.network, realYield: ry === null ? null : r3(ry * 100) / 100, scores, total, eligible, why };
}

/**
 * Allocation: weights proportional to the square of the score among eligible
 * options, then capped at POLICY.maxPerNetwork per network (excess
 * redistributed to the other networks' options in proportion).
 */
export function allocate(scored: ScoredOption[]): Record<string, number> {
  const el = scored.filter((s) => s.eligible && s.total > 0);
  const w = new Map(el.map((s) => [s.id, s.total ** 2]));
  const norm = () => { const t = [...w.values()].reduce((a, b) => a + b, 0); for (const [k, v] of w) w.set(k, t ? v / t : 0); };
  norm();
  for (let iter = 0; iter < 10; iter++) {
    const byNet = new Map<string, number>();
    for (const s of el) byNet.set(s.network, (byNet.get(s.network) ?? 0) + (w.get(s.id) ?? 0));
    const over = [...byNet].filter(([, v]) => v > POLICY.maxPerNetwork + 1e-9);
    if (!over.length) break;
    const capped = new Set(over.map(([n]) => n));
    let excess = 0;
    for (const [n, v] of over) for (const s of el.filter((x) => x.network === n)) { const nv = (w.get(s.id)! / v) * POLICY.maxPerNetwork; excess += w.get(s.id)! - nv; w.set(s.id, nv); }
    const others = el.filter((s) => !capped.has(s.network));
    const ot = others.reduce((a, s) => a + (w.get(s.id) ?? 0), 0);
    if (!ot) break;
    for (const s of others) w.set(s.id, w.get(s.id)! + excess * (w.get(s.id)! / ot));
  }
  const out: Record<string, number> = {};
  for (const s of scored) out[s.id] = Math.round((w.get(s.id) ?? 0) * 1000) / 1000;
  return out;
}

/** Nakamoto coefficient: fewest stakes (largest first) that together exceed `threshold` of the total. */
export function nakamoto(stakes: number[], threshold = 1 / 3): number {
  const s = [...stakes].sort((a, b) => b - a);
  const total = s.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (let i = 0; i < s.length; i++) { acc += s[i]!; if (acc > total * threshold) return i + 1; }
  return s.length;
}

/** Relative gap between a specialist's figure and the primary source's. */
export function relGap(answer: number, primary: number): number {
  return primary === 0 ? Infinity : Math.abs(answer - primary) / Math.abs(primary);
}

export interface ProtocolChange { network: string; change: string; status: string; date: string | null; effect: string; source: string }

/**
 * Turn protocol changes read from sourced news into score adjustments. Only
 * live or scheduled changes move a score; proposals are recorded, not applied.
 */
export function adjustmentsFromChanges(changes: Array<ProtocolChange & { evidence: string[] }>, optionsByNetwork: Record<string, string[]>): Adjustment[] {
  const out: Adjustment[] = [];
  for (const c of changes) {
    const ids = optionsByNetwork[c.network] ?? [];
    if (!ids.length || !/^(live|scheduled)$/i.test(c.status)) continue;
    const reason = `${c.change} (${c.status}${c.date ? `, ${c.date}` : ''}; ${c.source})`;
    const map: Record<string, [Adjustment['dimension'], number] | undefined> = {
      reward_down: ['reward', -0.1], reward_up: ['reward', 0.1], exit_slower: ['exit', -0.1], exit_faster: ['exit', 0.1],
      risk_up: ['protocol', -0.25], risk_down: ['protocol', 0.1],
    };
    const m = map[c.effect];
    if (m) out.push({ optionIds: ids, dimension: m[0], delta: m[1], reason, evidence: c.evidence });
  }
  return out;
}

/** Bech32 encoding (BIP-173), for Cosmos consensus addresses. */
export function bech32Encode(hrp: string, data: Uint8Array): string {
  const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  const words: number[] = [];
  let acc = 0, bits = 0;
  for (const b of data) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { bits -= 5; words.push((acc >> bits) & 31); } }
  if (bits > 0) words.push((acc << (5 - bits)) & 31);
  const polymod = (values: number[]) => {
    const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let chk = 1;
    for (const v of values) { const top = chk >> 25; chk = ((chk & 0x1ffffff) << 5) ^ v; for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= G[i]!; }
    return chk;
  };
  const hrpExpand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
  const mod = polymod([...hrpExpand, ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = Array.from({ length: 6 }, (_, i) => (mod >> (5 * (5 - i))) & 31);
  return `${hrp}1${[...words, ...checksum].map((w) => CHARSET[w]).join('')}`;
}
