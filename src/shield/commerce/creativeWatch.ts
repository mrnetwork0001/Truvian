/**
 * Continuous creative intelligence (ByteDance use case #06).
 *
 * An advertiser's live campaigns make claims that depend on the market: a
 * savings app's yield, an exchange's price, a wallet's fee, "pays more than X".
 * Each cycle the watch buys the facts behind those claims from Telegraph's
 * ranked miners, checks them against the chain where a chain read exists,
 * and finds the ads whose claims no longer hold. For each outdated ad,
 * ByteDance's Seed model writes new copy from the fresh facts only, and a
 * fixed check refuses any copy with a number that is not one of those facts
 * or with a forbidden promise, before it is accepted.
 *
 * The rules here are pure, so they can be tested without the network.
 */

export type FactKey = 'aave-usdc-apy' | 'compound-usdc-apy' | 'eth-usd' | 'base-gas-gwei' | 'base-transfer-usd';

export interface FactSpec {
  key: FactKey;
  intent: string;
  params: Record<string, unknown>;
  question: string;
  field: string;
  /** How the fact is written in copy */
  unit: 'pct' | 'usd' | 'gwei';
  /** How far a stated value may drift before the claim is outdated */
  tolerance: number;
}

export const FACTS: FactSpec[] = [
  { key: 'aave-usdc-apy', intent: 'CRYPTO_YIELD_RATE_GENERAL', params: { project: 'aave-v3', symbol: 'USDC', chain: 'Ethereum' }, question: 'Aave v3 USDC supply APY on Ethereum', field: 'supply_apy', unit: 'pct', tolerance: 0.25 },
  { key: 'compound-usdc-apy', intent: 'CRYPTO_YIELD_RATE_GENERAL', params: { project: 'compound-v3', symbol: 'USDC', chain: 'Ethereum' }, question: 'Compound v3 USDC supply APY on Ethereum', field: 'supply_apy', unit: 'pct', tolerance: 0.25 },
  { key: 'eth-usd', intent: 'CRYPTO_PRICE_USD', params: { symbol: 'ETH' }, question: 'ETH price in USD', field: 'price_usd', unit: 'usd', tolerance: 0.05 },
  { key: 'base-gas-gwei', intent: 'GAS_PRICE_GENERAL', params: { chain: 'base' }, question: 'Gas price on Base', field: 'gas_price_gwei', unit: 'gwei', tolerance: 0.5 },
  { key: 'base-transfer-usd', intent: 'GAS_PRICE_GENERAL', params: { chain: 'base' }, question: 'Gas price on Base', field: 'transfer_fee_usd', unit: 'usd', tolerance: 0.5 },
];

/** A claim an ad makes. equals: within the fact's tolerance (relative for usd/gwei, percentage points for pct). */
export type Claim =
  | { kind: 'equals'; fact: FactKey; stated: number }
  | { kind: 'below'; fact: FactKey; limit: number }
  | { kind: 'above'; fact: FactKey; limit: number }
  | { kind: 'greater'; fact: FactKey; than: FactKey };

export interface Creative {
  headline: string;
  body: string;
  cta: string;
  claims: Claim[];
}

export interface Campaign {
  id: string;
  advertiser: string;
  product: string;
  audience: string;
  objective: string;
  /** The facts this campaign's copy may use: the ones its market depends on */
  facts: FactKey[];
  creative: Creative;
}

/** Example campaigns, written for this watch: they are not a real advertiser's ads. */
export const EXAMPLE_CAMPAIGNS: Campaign[] = [
  {
    id: 'savings-aave', advertiser: 'A DeFi savings app (example)', product: 'USDC savings through Aave v3 on Ethereum',
    audience: 'Stablecoin holders comparing savings rates', objective: 'Sign-ups to deposit USDC', facts: ['aave-usdc-apy', 'compound-usdc-apy'],
    creative: { headline: 'Earn 4.5% on your USDC', body: 'Put idle USDC to work on Aave v3 and earn 4.5% a year, withdraw any time.', cta: 'Start earning', claims: [{ kind: 'equals', fact: 'aave-usdc-apy', stated: 4.5 }] },
  },
  {
    id: 'compare-compound', advertiser: 'A lending aggregator (example)', product: 'USDC lending routed to Compound v3',
    audience: 'Yield seekers choosing between lending protocols', objective: 'Deposits routed to Compound', facts: ['compound-usdc-apy', 'aave-usdc-apy'],
    creative: { headline: 'Compound pays more on USDC than Aave', body: 'Our router sends your USDC to Compound v3, the better-paying market on Ethereum.', cta: 'Deposit now', claims: [{ kind: 'greater', fact: 'compound-usdc-apy', than: 'aave-usdc-apy' }] },
  },
  {
    id: 'exchange-eth', advertiser: 'A crypto exchange (example)', product: 'Buying ETH on the exchange',
    audience: 'Retail buyers waiting for a dip', objective: 'First ETH purchases', facts: ['eth-usd'],
    creative: { headline: 'ETH under $2,000', body: 'ETH is trading under $2,000. Buy in minutes with your card.', cta: 'Buy ETH', claims: [{ kind: 'below', fact: 'eth-usd', limit: 2000 }] },
  },
  {
    id: 'wallet-base', advertiser: 'A self-custody wallet (example)', product: 'Sending stablecoins on Base',
    audience: 'People sending money abroad', objective: 'Wallet installs', facts: ['base-transfer-usd', 'base-gas-gwei'],
    creative: { headline: 'Send money on Base for under a tenth of a cent', body: 'A transfer on Base costs less than $0.001 in network fees.', cta: 'Get the wallet', claims: [{ kind: 'below', fact: 'base-transfer-usd', limit: 0.001 }] },
  },
];

export interface FactReading {
  key: FactKey;
  /** The value in the copy's unit (a yield in percent), null when there is no usable answer */
  value: number | null;
  /** How the fact is written in copy, e.g. "3.04%" */
  display: string | null;
  answered: unknown;
  note: string | null;
  check: { status: 'agrees' | 'disagrees' | 'unchecked'; note: string; chainValue: number | null };
  evidence: { minerId: string | null; minerName: string | null; receipt: string | null; signal: string | null; costUsd: number | null; latencyMs: number | null; error: string | null };
}

/** A yield answered in basis points (297) or percent (3.04): returned in percent. Pure. */
export function yieldPercent(v: number): { pct: number; note: string | null } {
  // supply_apy is specified in basis points, but some miners answer in percent (seen 30 Nov).
  // A USDC lending yield under 50 bps is far below any real one, so a value under 50 is percent.
  return v > 0 && v < 50 ? { pct: v, note: `answered ${v}, read as percent` } : { pct: v / 100, note: null };
}

export function display(unit: FactSpec['unit'], v: number): string {
  if (unit === 'pct') return `${v.toFixed(2)}%`;
  if (unit === 'gwei') return `${Number(v.toPrecision(3))} gwei`;
  if (v >= 100) return `$${Math.round(v).toLocaleString('en-US')}`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${Number(v.toPrecision(2))}`;
}

export interface ClaimResult {
  claim: Claim;
  status: 'holds' | 'outdated' | 'unverified';
  text: string;
}

/** Whether each claim still holds against this cycle's facts. A fact with no usable value leaves the claim unverified. Pure. */
export function judgeClaims(c: Creative, facts: Map<FactKey, FactReading>): ClaimResult[] {
  const spec = new Map(FACTS.map((f) => [f.key, f]));
  return c.claims.map((claim): ClaimResult => {
    const f = facts.get(claim.fact);
    const v = f?.value ?? null;
    if (v === null) return { claim, status: 'unverified', text: `${claim.fact}: no usable answer this cycle, so the claim is neither confirmed nor refuted` };
    const shown = f!.display ?? String(v);
    if (claim.kind === 'equals') {
      const s = spec.get(claim.fact)!;
      const drift = s.unit === 'pct' ? Math.abs(v - claim.stated) : Math.abs(v - claim.stated) / Math.max(Math.abs(claim.stated), 1e-12);
      const ok = drift <= s.tolerance;
      return { claim, status: ok ? 'holds' : 'outdated', text: `the ad says ${display(s.unit, claim.stated)}; ${claim.fact} is now ${shown}${ok ? '' : ` (beyond the ${s.unit === 'pct' ? `${s.tolerance} point` : `${s.tolerance * 100}%`} tolerance)`}` };
    }
    if (claim.kind === 'below' || claim.kind === 'above') {
      const ok = claim.kind === 'below' ? v < claim.limit : v > claim.limit;
      return { claim, status: ok ? 'holds' : 'outdated', text: `the ad says ${claim.fact} is ${claim.kind} ${claim.limit}; it is now ${shown}` };
    }
    const o = facts.get(claim.than);
    if (o?.value === null || o?.value === undefined) return { claim, status: 'unverified', text: `${claim.than}: no usable answer this cycle` };
    const ok = v > o.value;
    return { claim, status: ok ? 'holds' : 'outdated', text: `the ad says ${claim.fact} (${shown}) is greater than ${claim.than} (${o.display}); ${ok ? 'it still is' : 'it no longer is'}` };
  });
}

/** An ad is outdated when any claim is; it is regenerated only when every fact it needs was usable. Pure. */
export function verdictFor(results: ClaimResult[]): 'current' | 'outdated' | 'unverified' {
  if (results.some((r) => r.status === 'outdated')) return results.some((r) => r.status === 'unverified') ? 'unverified' : 'outdated';
  return results.some((r) => r.status === 'unverified') ? 'unverified' : 'current';
}

const FORBIDDEN = /\b(guarantee[sd]?|risk[- ]free|no risk|safe(st)? bet|can'?t lose|always)\b/i;

/** Numbers in copy, as values: "3.04%" -> 3.04, "$1,658" -> 1658. Digits inside a name ("Aave v3") are not numbers. Pure. */
export function numbersIn(text: string): number[] {
  return [...text.matchAll(/(?<![A-Za-z\d.])\$?\d[\d,]*(?:\.\d+)?(?![A-Za-z\d])/g)]
    .map((m) => Number(m[0].replace(/[$,]/g, '').replace(/,$/, '')))
    .filter((n) => Number.isFinite(n));
}

export interface QaResult {
  pass: boolean;
  problems: string[];
  /** Facts the copy quotes, by their exact value */
  cites: FactKey[];
}

/**
 * The fixed check on generated copy: every number must be one of the facts
 * given to the model (as written in their display form), no forbidden
 * promise, and no empty field. Pure.
 */
export function qaCheck(c: Pick<Creative, 'headline' | 'body' | 'cta'>, facts: FactReading[]): QaResult {
  const problems: string[] = [];
  const all = `${c.headline}\n${c.body}\n${c.cta}`;
  if (!c.headline.trim() || !c.body.trim() || !c.cta.trim()) problems.push('a field is empty');
  if (c.headline.length > 90) problems.push(`headline is ${c.headline.length} characters (limit 90)`);
  if (c.body.length > 280) problems.push(`body is ${c.body.length} characters (limit 280)`);
  const f = FORBIDDEN.exec(all);
  if (f) problems.push(`forbidden promise: "${f[0]}"`);
  const allowed = facts.filter((x) => x.display).map((x) => ({ key: x.key, nums: numbersIn(x.display!) }));
  const cites = new Set<FactKey>();
  for (const n of numbersIn(all)) {
    const hit = allowed.find((a) => a.nums.some((m) => Math.abs(m - n) < 1e-9));
    if (hit) cites.add(hit.key);
    else problems.push(`the number ${n} is not one of the facts bought this cycle`);
  }
  return { pass: problems.length === 0, problems, cites: [...cites] };
}

/** Claims for accepted new copy: each fact it quotes, at the value quoted, so the next cycle can tell when it goes stale. Pure. */
export function claimsFor(cites: FactKey[], facts: Map<FactKey, FactReading>): Claim[] {
  return cites.flatMap((k) => (facts.get(k)?.value === null || facts.get(k)?.value === undefined ? [] : [{ kind: 'equals' as const, fact: k, stated: facts.get(k)!.value! }]));
}

export const CREATIVE_SYSTEM = `You write advertising copy for a live campaign whose old ad has become outdated.
Use only the facts given. Every number in your copy must be copied exactly as written in the facts (for example "3.04%" or "$1,658"); do not round, combine or invent numbers, and do not use any other number.
Never promise returns or safety: no "guaranteed", "risk-free", "no risk" or "always". If the facts no longer support the old ad's angle, choose an honest angle the facts do support.
Answer with JSON only: {"headline":"<at most 90 characters>","body":"<at most 280 characters>","cta":"<2 to 4 words>"}`;

/** The facts a campaign's copy may use. Pure. */
export function factsFor(c: Campaign, facts: FactReading[]): FactReading[] {
  return facts.filter((f) => c.facts.includes(f.key) && f.display);
}

export function creativePrompt(c: Campaign, outdated: ClaimResult[], facts: FactReading[], problems: string[] = []): string {
  return [
    `Advertiser: ${c.advertiser}`,
    `Product: ${c.product}`,
    `Audience: ${c.audience}`,
    `Objective: ${c.objective}`,
    `Old ad: ${JSON.stringify({ headline: c.creative.headline, body: c.creative.body, cta: c.creative.cta })}`,
    `Why it is outdated: ${outdated.map((r) => r.text).join('; ')}`,
    `Facts bought this cycle (the only numbers you may use):`,
    ...facts.filter((f) => f.display).map((f) => `- ${FACTS.find((s) => s.key === f.key)!.question}: ${f.display}`),
    ...(problems.length ? [`Your last draft was refused: ${problems.join('; ')}. Fix exactly these problems.`] : []),
  ].join('\n');
}

export interface CreativeCycleReport {
  version: 'truvian-creative-watch/1';
  startedAt: string;
  finishedAt: string;
  model: { provider: 'bytedance-modelark'; model: string; calls: number; tokens: number };
  facts: FactReading[];
  campaigns: Array<{
    id: string;
    advertiser: string;
    verdict: 'current' | 'outdated' | 'unverified';
    claims: ClaimResult[];
    before: Creative;
    /** The accepted new creative, when the ad was outdated and new copy passed the check */
    after: Creative | null;
    drafts: Array<{ headline: string; body: string; cta: string; qa: QaResult }>;
  }>;
  cost: { answers: number; answered: number; telegraphUsd: number };
}
