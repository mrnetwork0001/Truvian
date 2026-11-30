/**
 * Autonomous advertising campaigns (ByteDance use case #04).
 *
 * Given a real product and a marketing objective, the agent researches the
 * product, its competitors, its price and its market through Telegraph's
 * ranked miners, plans a campaign with ByteDance's Seed model, renders each
 * ad's visual with Seedream, and then checks the result independently:
 * every number in the copy and in the text the image shows must be one of the
 * researched facts, any comparison with a competitor must hold in those
 * facts, the brief's required wording must be there and no forbidden promise
 * may be. An ad that fails is regenerated once with the problems named, then
 * left out.
 *
 * The rules here are pure, so they can be tested without the network.
 */

export interface ResearchSpec {
  key: string;
  /** What the fact is, for the model and the report */
  label: string;
  intent: string;
  params: Record<string, unknown>;
  field: string;
  unit: 'pct' | 'usd' | 'text';
  /** For a TVL answer: the protocol the answer must name */
  mustName?: string;
}

export interface Brief {
  product: string;
  /** The product's own name, as it must appear in every ad */
  brand: string;
  objective: string;
  audience: string;
  /** Competitors by name, mapped to the research key of their price */
  competitors: Record<string, string>;
  /** The research key of the product's own price */
  priceKey: string;
  /** Wording every ad must carry (a disclosure) */
  mustInclude: string[];
  research: ResearchSpec[];
  ads: number;
}

/** A real product: USDC deposits on Aave v3 (Ethereum), against Compound v3 and Spark. */
export const AAVE_BRIEF: Brief = {
  product: 'Aave v3: deposit USDC on Ethereum and earn the variable supply rate',
  brand: 'Aave',
  objective: 'Win new USDC depositors among stablecoin holders who leave USDC idle in wallets or exchanges',
  audience: 'Stablecoin holders, 25 to 45, already using a self-custody wallet',
  competitors: { Compound: 'compound-usdc-apy', Spark: 'spark-usdc-apy' },
  priceKey: 'aave-usdc-apy',
  mustInclude: ['Rates are variable'],
  research: [
    { key: 'aave-usdc-apy', label: 'Aave v3 USDC supply APY on Ethereum', intent: 'CRYPTO_YIELD_RATE_GENERAL', params: { project: 'aave-v3', symbol: 'USDC', chain: 'Ethereum' }, field: 'supply_apy', unit: 'pct' },
    { key: 'compound-usdc-apy', label: 'Compound v3 USDC supply APY on Ethereum', intent: 'CRYPTO_YIELD_RATE_GENERAL', params: { project: 'compound-v3', symbol: 'USDC', chain: 'Ethereum' }, field: 'supply_apy', unit: 'pct' },
    { key: 'spark-usdc-apy', label: 'Spark USDC supply APY on Ethereum', intent: 'CRYPTO_YIELD_RATE_GENERAL', params: { project: 'sparklend', symbol: 'USDC', chain: 'Ethereum' }, field: 'supply_apy', unit: 'pct' },
    { key: 'aave-tvl', label: 'Aave total value locked', intent: 'TVL_LOOKUP_GENERAL', params: { protocol: 'aave' }, field: 'tvl_usd', unit: 'usd', mustName: 'aave' },
    { key: 'aave-news', label: 'Recent news about Aave', intent: 'NEWS_SEARCH_GENERAL', params: { query: 'Aave' }, field: 'answer', unit: 'text' },
  ],
  ads: 3,
};

export interface Fact {
  key: string;
  label: string;
  value: number | null;
  /** How it may be written in an ad, e.g. "3.04%" or "$24.1 billion" */
  display: string | null;
  text: string | null;
  note: string | null;
  evidence: { minerId: string | null; minerName: string | null; receipt: string | null; signal: string | null; costUsd: number | null; error: string | null };
}

/** A yield answered in basis points (297) or percent (3.04): returned in percent. Pure. */
export function yieldPercent(v: number): { pct: number; note: string | null } {
  return v > 0 && v < 50 ? { pct: v, note: `answered ${v}, read as percent` } : { pct: v / 100, note: null };
}

export function displayUsd(v: number): string {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(1)} billion`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)} million`;
  return `$${Math.round(v).toLocaleString('en-US')}`;
}

/** Turn one answer's field into a fact. Pure. */
export function factFrom(s: ResearchSpec, fields: Record<string, unknown> | null, evidence: Fact['evidence']): Fact {
  const raw = fields?.[s.field];
  const base = { key: s.key, label: s.label, evidence, text: null as string | null, note: null as string | null };
  if (s.unit === 'text') {
    const t = typeof raw === 'string' ? raw.trim() : '';
    const nothing = !t || /\b(no (dated |matching |relevant )*(reports|results|articles|news)|not found)\b/i.test(t);
    return { ...base, value: null, display: null, text: nothing ? null : t.slice(0, 600), note: nothing ? 'no usable news' : null };
  }
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n <= 0) return { ...base, value: null, display: null, note: raw === undefined ? 'no answer' : `unusable value ${String(raw).slice(0, 40)}` };
  if (s.mustName) {
    const named = String(fields?.protocol_or_chain ?? fields?.protocol ?? '');
    if (!named.toLowerCase().includes(s.mustName)) return { ...base, value: null, display: null, note: `answer is for "${named || 'nothing named'}", not ${s.mustName}: rejected` };
  }
  if (s.unit === 'pct') {
    const { pct, note } = yieldPercent(n);
    return { ...base, value: pct, display: `${pct.toFixed(2)}%`, note };
  }
  return { ...base, value: n, display: displayUsd(n) };
}

export interface Ad {
  format: string;
  headline: string;
  body: string;
  cta: string;
  imagePrompt: string;
}

export interface AdCheck {
  pass: boolean;
  problems: string[];
}

const FORBIDDEN = /\b(guarantee[sd]?|risk[- ]free|no risk|safe(st)? bet|can'?t lose|fixed rate|always)\b/i;

/** Numbers in text, as values; digits inside a name ("Aave v3") are not numbers. Pure. */
export function numbersIn(text: string): number[] {
  return [...text.matchAll(/(?<![A-Za-z\d.])\$?\d[\d,]*(?:\.\d+)?(?![A-Za-z\d])/g)]
    .map((m) => Number(m[0].replace(/[$,]/g, '')))
    .filter((n) => Number.isFinite(n));
}

/** The numbers a fact may be quoted as: its display and, for "$24.1 billion", 24.1. Pure. */
function allowedNumbers(facts: Fact[]): number[] {
  return facts.flatMap((f) => (f.display ? numbersIn(f.display) : []));
}

/**
 * Whether a comparison with a competitor holds: an ad that names a competitor
 * next to "more", "higher", "better" or "beats" must have the product's price
 * above that competitor's in the facts. Pure.
 */
export function comparisonProblems(text: string, brief: Brief, facts: Map<string, Fact>): string[] {
  const out: string[] = [];
  const own = facts.get(brief.priceKey)?.value ?? null;
  for (const [name, key] of Object.entries(brief.competitors)) {
    const re = new RegExp(`\\b(more|higher|better|beats?|outpays?|above|than)\\b[^.]{0,60}\\b${name}\\b|\\b${name}\\b[^.]{0,60}\\b(less|lower|below|behind)\\b`, 'i');
    if (!re.test(text)) continue;
    const theirs = facts.get(key)?.value ?? null;
    if (own === null || theirs === null) out.push(`compares with ${name}, but one of the two rates was not researched this run`);
    else if (!(own > theirs)) out.push(`says ${brief.brand} beats ${name}, but ${brief.brand} pays ${own.toFixed(2)}% and ${name} ${theirs.toFixed(2)}%`);
    else {
      // A true comparison that leaves out a better-paying competitor still misleads
      const better = Object.entries(brief.competitors).filter(([n, k]) => n !== name && (facts.get(k)?.value ?? -1) > own);
      for (const [n, k] of better) out.push(`compares favourably with ${name} while ${n} pays more (${facts.get(k)!.value!.toFixed(2)}% against ${own.toFixed(2)}%): a selective comparison`);
    }
  }
  return out;
}

/** The independent check on one ad's copy. Pure. */
export function checkCopy(ad: Pick<Ad, 'headline' | 'body' | 'cta'>, brief: Brief, facts: Fact[]): AdCheck {
  const problems: string[] = [];
  const all = `${ad.headline}\n${ad.body}\n${ad.cta}`;
  if (!ad.headline.trim() || !ad.body.trim() || !ad.cta.trim()) problems.push('a field is empty');
  if (ad.headline.length > 90) problems.push(`headline is ${ad.headline.length} characters (limit 90)`);
  if (ad.body.length > 300) problems.push(`body is ${ad.body.length} characters (limit 300)`);
  if (!new RegExp(`\\b${brief.brand}\\b`, 'i').test(all)) problems.push(`does not name ${brief.brand}`);
  for (const m of brief.mustInclude) if (!all.toLowerCase().includes(m.toLowerCase())) problems.push(`missing the required wording "${m}"`);
  const f = FORBIDDEN.exec(all);
  if (f) problems.push(`forbidden promise: "${f[0]}"`);
  const ok = allowedNumbers(facts);
  for (const n of numbersIn(all)) if (!ok.some((m) => Math.abs(m - n) < 1e-9)) problems.push(`the number ${n} is not one of the researched facts`);
  problems.push(...comparisonProblems(all, brief, new Map(facts.map((x) => [x.key, x]))));
  return { pass: problems.length === 0, problems };
}

/** The check on the text an image shows (read back by a vision model): only researched numbers, no forbidden promise. Pure. */
export function checkImageText(text: string, facts: Fact[]): AdCheck {
  const problems: string[] = [];
  const f = FORBIDDEN.exec(text);
  if (f) problems.push(`the image says "${f[0]}"`);
  const ok = allowedNumbers(facts);
  for (const n of numbersIn(text)) if (!ok.some((m) => Math.abs(m - n) < 1e-9)) problems.push(`the image shows ${n}, which is not one of the researched facts`);
  return { pass: problems.length === 0, problems };
}

export const PLAN_SYSTEM = `You are a performance marketer planning a paid social campaign from researched facts.
Use only the facts given. Every number you write must be copied exactly as the facts write it (for example "3.04%"); never round, invent or combine numbers. Compare with a competitor only if the facts show the product ahead of it.
Never promise returns or safety: no "guaranteed", "risk-free", "no risk", "fixed rate" or "always". Every ad's body must contain the required wording given in the brief, word for word.
Each ad needs an image prompt for an image model: describe a clean, brand-safe visual; if the image shows text, it may only show the product's name and numbers copied exactly from the facts.
Answer with JSON only: {"positioning":"<one sentence>","ads":[{"format":"feed|story|banner","headline":"<at most 90 characters>","body":"<at most 300 characters>","cta":"<2 to 4 words>","imagePrompt":"<at most 400 characters>"}]}`;

export function planPrompt(b: Brief, facts: Fact[], problems: string[] = []): string {
  return [
    `Product: ${b.product}`,
    `Brand name to use: ${b.brand}`,
    `Objective: ${b.objective}`,
    `Audience: ${b.audience}`,
    `Competitors: ${Object.keys(b.competitors).join(', ')}`,
    `Required wording in every ad body: ${b.mustInclude.map((m) => `"${m}"`).join(', ')}`,
    `Number of ads: ${b.ads}, in different formats`,
    'Researched facts (the only numbers you may use):',
    ...facts.filter((f) => f.display || f.text).map((f) => `- ${f.label}: ${f.display ?? f.text}`),
    ...(problems.length ? [`Your last plan was refused: ${problems.join('; ')}. Fix exactly these problems.`] : []),
  ].join('\n');
}

export interface CampaignReport {
  version: 'truvian-ad-campaign/1';
  startedAt: string;
  finishedAt: string;
  brief: Omit<Brief, 'research'>;
  research: Fact[];
  models: { plan: string; image: string; vision: string; calls: number; tokens: number; images: number };
  positioning: string | null;
  ads: Array<Ad & { copyCheck: AdCheck; image: { file: string | null; url: string | null; textShown: string | null; check: AdCheck | null; error: string | null }; accepted: boolean }>;
  attempts: number;
  cost: { telegraphUsd: number; answers: number; answered: number; imageUsdEstimate: number };
}
