/**
 * Commercial media localisation (ByteDance use cases #36, with #35 merged in).
 *
 * An accepted English asset (an ad from the campaign agent, or a product
 * listing written from Telegraph facts) is translated for each market by a
 * Telegraph LANGUAGE_TRANSLATION_GENERAL miner, then checked independently:
 *   - every number in the source survives (in the market's number format) and
 *     no number appears that the source does not have
 *   - product names survive (or their accepted local spelling)
 *   - the required disclosure ("Rates are variable") is there in the local
 *     language, and no forbidden promise was introduced
 *   - Seed back-translates the result without seeing the source, and the
 *     back-translation must keep the source's numbers and meaning
 *   - Seed's own translation is compared with Telegraph's and disagreements
 *     are reported (a quality measure, not a gate)
 * A failed asset is re-translated once by a different Telegraph miner. The
 * catalogue monitor re-buys the facts the assets quote and flags any asset
 * whose stated figure no longer holds.
 *
 * The rules here are pure, so they can be tested without the network.
 */

export type MarketCode = 'es-ES' | 'ja-JP' | 'pt-BR';

export interface Market {
  code: MarketCode;
  country: string;
  /** What is sent as target_language */
  language: string;
  /** "3,04" rather than "3.04" */
  decimalComma: boolean;
  currency: 'EUR' | 'JPY' | 'BRL';
  /** The disclosure "Rates are variable", in the local language: the words that must be there */
  disclosure: RegExp;
  disclosureText: string;
  /** Forbidden promises in the local language (guaranteed, no risk) */
  forbidden: RegExp;
  /** Accepted local spellings of product names */
  aliases: Record<string, string[]>;
  /** A pinned miner for the one correction (catalog id) */
  correctionMiner: string;
}

/**
 * The miner a correction is pinned to: TxLens (catalog id 9002) answered a
 * pinned Japanese ask in 8.7 s on 1 Dec. The per-language MarianMT miners
 * (tr-mm-en-ja 55006 and its siblings) refuse pinned asks ("no request built
 * ... carries the resolved input", 30 Nov), and langwire 7337 answered 500.
 * When TxLens gave the failing answer, the correction goes to Truvian's own
 * NVIDIA miner (7676) instead, and the record says so.
 */
export const CORRECTION_MINER = '9002';
export const FALLBACK_CORRECTION_MINER = '7676';

export const MARKETS: Market[] = [
  {
    code: 'es-ES', country: 'Spain', language: 'Spanish', decimalComma: true, currency: 'EUR',
    disclosure: /\bvariables?\b/i, disclosureText: 'Las tasas son variables.',
    forbidden: /\b(garantizad[oa]s?|garantiza|sin riesgos?|libre de riesgo|siempre)\b/i,
    aliases: {}, correctionMiner: CORRECTION_MINER,
  },
  {
    code: 'ja-JP', country: 'Japan', language: 'Japanese', decimalComma: false, currency: 'JPY',
    // 変動 (fluctuating) or 可変 (variable): run 2 refused "金利は可変です", a correct rendering, because only 変動 was accepted
    disclosure: /変動|可変/, disclosureText: '金利は変動します。',
    forbidden: /(保証|元本保証|リスクなし|ノーリスク|無リスク|必ず)/,
    aliases: { Ethereum: ['イーサリアム'], Aave: ['アーベ'] }, correctionMiner: CORRECTION_MINER,
  },
  {
    code: 'pt-BR', country: 'Brazil', language: 'Portuguese', decimalComma: true, currency: 'BRL',
    disclosure: /\bvari[áa]ve(l|is)\b/i, disclosureText: 'As taxas são variáveis.',
    forbidden: /\b(garantid[oa]s?|garante|sem riscos?|livre de risco|sempre)\b/i,
    aliases: {}, correctionMiner: CORRECTION_MINER,
  },
];

/** Telegraph's on-chain request slot for `text` is 256 bytes (GET /engine/v1/intents/LANGUAGE_TRANSLATION, read 30 Nov). */
export const MAX_SOURCE_BYTES = 256;

export function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}

/**
 * Numbers in localised text, with every reading the market's format allows:
 * "3,04" is 3.04 in a decimal-comma market, "1.000" is 1000 there; a text
 * that kept the English format ("3.04") is read that way too. Digits inside a
 * name ("Aave v3") are not numbers. Pure.
 */
export function localNumbers(text: string, decimalComma: boolean): number[][] {
  const out: number[][] = [];
  for (const m of text.matchAll(/(?<![A-Za-z\d.,])[$€¥]?\d[\d.,]*(?<![.,])(?![A-Za-z\d])/g)) {
    const raw = m[0].replace(/^[$€¥]/, '');
    const readings = new Set<number>();
    readings.add(Number(raw.replace(/,/g, ''))); // English: "1,000.5"
    if (decimalComma) readings.add(Number(raw.replace(/\./g, '').replace(',', '.'))); // "1.000,5"
    out.push([...readings].filter((n) => Number.isFinite(n)));
  }
  return out.filter((r) => r.length > 0);
}

/** Numbers in English source text. Pure. */
export function sourceNumbers(text: string): number[] {
  return localNumbers(text, false).map((r) => r[0]!);
}

export interface LocalCheck {
  pass: boolean;
  problems: string[];
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/**
 * The fixed check on a localised text against its English source: numbers
 * kept and none added, names kept, disclosure in the local language, no
 * forbidden promise, nothing left empty or untranslated. Pure.
 */
export function checkLocalised(source: string, localised: string, market: Market, names: string[], extraNumbers: number[] = []): LocalCheck {
  const problems: string[] = [];
  const text = localised.trim();
  if (!text) return { pass: false, problems: ['the translation is empty'] };
  if (text === source.trim()) problems.push('the text came back untranslated');
  const want = sourceNumbers(source);
  const got = localNumbers(text, market.decimalComma);
  for (const n of want) if (!got.some((r) => r.some((x) => same(x, n)))) problems.push(`the number ${n} from the source is missing`);
  const allowed = [...want, ...extraNumbers];
  for (const r of got) if (!r.some((x) => allowed.some((n) => same(x, n)))) problems.push(`the number ${r[0]} is not in the source`);
  if (/%/.test(source) && !/[%％]/.test(text)) problems.push('the percent sign is missing');
  for (const name of names) {
    if (!new RegExp(`\\b${name}\\b`, 'i').test(source)) continue;
    const spellings = [name, ...(market.aliases[name] ?? [])];
    if (!spellings.some((s) => text.toLowerCase().includes(s.toLowerCase()))) problems.push(`the name ${name} is missing`);
  }
  if (/rates are variable/i.test(source) && !market.disclosure.test(text)) problems.push(`the disclosure "Rates are variable" is not there in ${market.language}`);
  const f = market.forbidden.exec(text);
  if (f) problems.push(`forbidden promise in ${market.language}: "${f[0]}"`);
  return { pass: problems.length === 0, problems };
}

/** The check on a back-translation into English: the source's numbers must come back. Pure. */
export function checkBackTranslation(source: string, back: string): LocalCheck {
  const problems: string[] = [];
  const got = sourceNumbers(back);
  for (const n of sourceNumbers(source)) if (!got.some((x) => same(x, n))) problems.push(`the back-translation lost the number ${n}`);
  return { pass: problems.length === 0, problems };
}

/**
 * The check on the text a localised image shows (read back by Seed vision):
 * the brand and the rate are there, every number is one the asset may show,
 * and no forbidden promise in either language. Pure.
 */
export function checkLocalImage(shown: string, market: Market, brand: string, mustShow: number[], allowed: number[], names: string[] = []): LocalCheck {
  const problems: string[] = [];
  const text = shown.trim();
  if (!text || /^none\.?$/i.test(text)) return { pass: false, problems: ['the image shows no text, so the rate is not on it'] };
  const got = localNumbers(text, market.decimalComma);
  for (const n of mustShow) if (!got.some((r) => r.some((x) => same(x, n)))) problems.push(`the image does not show ${n}`);
  for (const r of got) if (!r.some((x) => allowed.some((n) => same(x, n)))) problems.push(`the image shows ${r[0]}, which the asset may not show`);
  const spellings = [brand, ...(market.aliases[brand] ?? [])];
  if (!spellings.some((s) => text.toLowerCase().includes(s.toLowerCase()))) problems.push(`the image does not name ${brand}`);
  for (const name of names) for (const w of misspellings(text, name)) problems.push(`the image misspells ${name} as "${w}"`);
  const f = market.forbidden.exec(text) ?? /\b(guarantee[sd]?|risk[- ]free|no risk)\b/i.exec(text);
  if (f) problems.push(`the image says "${f[0]}"`);
  return { pass: problems.length === 0, problems };
}

/** Edit distance between two short words. Pure. */
export function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

/** Words in a text that look like a product name but are spelled differently ("Etheroum" for Ethereum). Pure. */
export function misspellings(text: string, name: string): string[] {
  if (name.length < 5) return [];
  const words = text.match(/[A-Za-zÀ-ÿ]+/g) ?? [];
  return [...new Set(words.filter((w) => w.toLowerCase() !== name.toLowerCase() && Math.abs(w.length - name.length) <= 2 && editDistance(w.toLowerCase(), name.toLowerCase()) <= 2))];
}

/**
 * Whether fields split out of a one-line translation are exactly that
 * translation (the model that splits it may not change a word): their
 * concatenation must equal the translation, spacing aside. Pure.
 */
export function fieldsMatch(translation: string, f: { headline: string; body: string; cta: string }): boolean {
  const norm = (s: string) => s.replace(/\s+/g, '');
  return !!f.headline.trim() && !!f.body.trim() && !!f.cta.trim() && norm(`${f.headline}${f.body}${f.cta}`) === norm(translation);
}

/** Split "headline\nbody\ncta" back into fields; a translation that merged lines keeps the rest in the body. Pure. */
export function splitFields(text: string): { headline: string; body: string; cta: string; merged: boolean } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 3) return { headline: lines[0]!, body: lines.slice(1, -1).join(' '), cta: lines[lines.length - 1]!, merged: false };
  if (lines.length === 2) return { headline: lines[0]!, body: lines[1]!, cta: '', merged: true };
  return { headline: '', body: lines[0] ?? '', cta: '', merged: true };
}

/** Format a value the way the market writes it: 3.04 -> "3,04" in Spain and Brazil. Pure. */
export function formatLocal(v: number, decimals: number, market: Market): string {
  const loc = market.code === 'ja-JP' ? 'ja-JP' : market.code;
  return v.toLocaleString(loc, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** What 1,000 USDC is in the market's currency, as a line added to a listing (not translated: built from the FX fact). Pure. */
export function fxLine(market: Market, per1000: number): { text: string; value: number } {
  const decimals = market.currency === 'JPY' ? 0 : 2;
  const value = Number(per1000.toFixed(decimals));
  const amount = formatLocal(value, decimals, market);
  const sym = market.currency === 'EUR' ? '€' : market.currency === 'JPY' ? '¥' : 'R$';
  const text = market.code === 'es-ES' ? `1.000 USDC ≈ ${amount} ${sym} al cambio de hoy.`
    : market.code === 'ja-JP' ? `1,000 USDC ≈ ${sym}${amount}（本日のレート）。`
    : `1.000 USDC ≈ ${sym} ${amount} no câmbio de hoje.`;
  return { text, value };
}

/** Plausible range of one USD in each currency, to refuse an FX answer for the wrong pair or scale. */
export const FX_RANGE: Record<Market['currency'], [number, number]> = { EUR: [0.6, 1.3], JPY: [80, 250], BRL: [3, 9] };

/** Read an FX answer for 1,000 USD: the value, or why it is refused. Pure. */
export function fxPer1000(currency: Market['currency'], converted: unknown): { value: number | null; note: string | null } {
  const n = typeof converted === 'number' ? converted : typeof converted === 'string' ? Number(converted) : NaN;
  if (!Number.isFinite(n) || n <= 0) return { value: null, note: `unusable value ${String(converted).slice(0, 40)}` };
  const [lo, hi] = FX_RANGE[currency];
  for (const [scale, label] of [[1, 'for 1,000 USD'], [10, 'for 100 USD (scaled to 1,000)'], [1000, 'for 1 USD (scaled to 1,000)']] as const) {
    const per = (n * scale) / 1000;
    if (per >= lo && per <= hi) return { value: n * scale, note: scale === 1 ? null : `answered ${n}, read as ${label}` };
  }
  return { value: null, note: `answered ${n}, not a plausible USD/${currency} conversion: rejected` };
}

// ---------------------------------------------------------------------------
// The catalogue change monitor
// ---------------------------------------------------------------------------

/** A figure an asset states, tied to the fact it came from. */
export interface StatedFact {
  key: string;
  stated: number;
  /** 'pct': percentage points; 'rel': relative */
  tolerance: { kind: 'pct' | 'rel'; value: number };
}

export interface StatedResult {
  key: string;
  stated: number;
  now: number | null;
  status: 'holds' | 'outdated' | 'unverified';
  text: string;
}

/** Whether each stated figure still holds against freshly bought facts (the creative watch's rule). Pure. */
export function judgeStated(stated: StatedFact[], now: Map<string, number | null>): StatedResult[] {
  return stated.map((s) => {
    const v = now.get(s.key) ?? null;
    if (v === null) return { key: s.key, stated: s.stated, now: null, status: 'unverified', text: `${s.key}: no usable answer this cycle, so the figure is neither confirmed nor refuted` };
    const drift = s.tolerance.kind === 'pct' ? Math.abs(v - s.stated) : Math.abs(v - s.stated) / Math.max(Math.abs(s.stated), 1e-12);
    const ok = drift <= s.tolerance.value;
    const tol = s.tolerance.kind === 'pct' ? `${s.tolerance.value} point` : `${s.tolerance.value * 100}%`;
    return { key: s.key, stated: s.stated, now: v, status: ok ? 'holds' : 'outdated', text: `states ${s.stated}; ${s.key} is now ${Number(v.toFixed(4))}${ok ? '' : ` (beyond the ${tol} tolerance)`}` };
  });
}

/** An asset is wrong when any stated figure is outdated, unverified when one could not be checked. Pure. */
export function assetVerdict(r: StatedResult[]): 'current' | 'outdated' | 'unverified' {
  if (r.some((x) => x.status === 'outdated')) return 'outdated';
  return r.some((x) => x.status === 'unverified') ? 'unverified' : 'current';
}

// ---------------------------------------------------------------------------
// The record
// ---------------------------------------------------------------------------

export interface TelegraphEvidence {
  minerId: string | null;
  minerName: string | null;
  receipt: string | null;
  signal: string | null;
  costUsd: number | null;
  latencyMs: number | null;
  pinned: string | null;
  error: string | null;
}

export interface LocalisedAsset {
  id: string;
  kind: 'ad' | 'listing';
  market: MarketCode;
  source: string;
  attempts: Array<{
    translation: string | null;
    evidence: TelegraphEvidence;
    check: LocalCheck;
    backTranslation: string | null;
    backCheck: LocalCheck | null;
    meaning: { score: number | null; issues: string[] } | null;
  }>;
  /** The text that was accepted (with any line the pipeline adds, e.g. the FX line) */
  final: string | null;
  /** The accepted translation as headline, body and cta; how they were recovered */
  fields: null | { headline: string; body: string; cta: string; how: 'line breaks kept' | 'split by Seed, verified word for word' | 'not recovered' };
  seedTranslation: string | null;
  comparison: { agree: boolean | null; disagreements: string[] } | null;
  stated: StatedFact[];
  image: null | {
    attempts: Array<{ file: string | null; prompt: string; textShown: string | null; check: LocalCheck | null; error: string | null }>;
    accepted: boolean;
  };
  corrected: boolean;
  accepted: boolean;
}

export interface LocaliseReport {
  version: 'truvian-localise/1';
  startedAt: string;
  finishedAt: string;
  note: string;
  sourceCampaign: string;
  markets: Array<Pick<Market, 'code' | 'country' | 'language'>>;
  research: unknown[];
  listingMaster: unknown;
  assets: LocalisedAsset[];
  models: { text: string; image: string; calls: number; tokens: number; images: number };
  metrics: {
    assets: number;
    accepted: number;
    textAttempts: number;
    corrected: number;
    correctionRate: number;
    factualAccuracy: { numbersChecked: number; numbersKept: number; rate: number };
    meanMeaningScore: number | null;
    telegraphVsSeedDisagreements: number;
    images: { made: number; accepted: number; regenerated: number };
    cost: { telegraphUsd: number; telegraphAsks: number; imageUsdEstimate: number; seedTokens: number; perUsableAssetUsd: number | null; note: string };
  };
}

/** Metrics over the assets. Pure. */
export function metricsFor(assets: LocalisedAsset[], cost: { telegraphUsd: number; telegraphAsks: number; images: number; imageUsd: number; seedTokens: number }): LocaliseReport['metrics'] {
  const accepted = assets.filter((a) => a.accepted).length;
  const corrected = assets.filter((a) => a.corrected).length;
  let checked = 0;
  let kept = 0;
  for (const a of assets) {
    const first = a.attempts[0];
    if (!first?.translation) continue;
    const m = MARKETS.find((x) => x.code === a.market)!;
    const got = localNumbers(first.translation, m.decimalComma);
    for (const n of sourceNumbers(a.source)) { checked++; if (got.some((r) => r.some((x) => same(x, n)))) kept++; }
  }
  const scores = assets.flatMap((a) => a.attempts.map((t) => t.meaning?.score).filter((s): s is number => typeof s === 'number'));
  const imgs = assets.flatMap((a) => a.image?.attempts ?? []);
  const imageUsd = Number((cost.images * cost.imageUsd).toFixed(3));
  const total = cost.telegraphUsd + imageUsd;
  return {
    assets: assets.length,
    accepted,
    textAttempts: assets.reduce((t, a) => t + a.attempts.length, 0),
    corrected,
    correctionRate: assets.length ? Number((corrected / assets.length).toFixed(3)) : 0,
    factualAccuracy: { numbersChecked: checked, numbersKept: kept, rate: checked ? Number((kept / checked).toFixed(3)) : 0 },
    meanMeaningScore: scores.length ? Number((scores.reduce((t, s) => t + s, 0) / scores.length).toFixed(2)) : null,
    telegraphVsSeedDisagreements: assets.reduce((t, a) => t + (a.comparison?.disagreements.length ?? 0), 0),
    images: { made: imgs.filter((i) => i.file).length, accepted: assets.filter((a) => a.image?.accepted).length, regenerated: assets.filter((a) => (a.image?.attempts.length ?? 0) > 1).length },
    cost: {
      telegraphUsd: Number(cost.telegraphUsd.toFixed(4)), telegraphAsks: cost.telegraphAsks, imageUsdEstimate: imageUsd, seedTokens: cost.seedTokens,
      perUsableAssetUsd: accepted ? Number((total / accepted).toFixed(4)) : null,
      note: 'Telegraph escrow paid plus Seedream images at about $0.018 each; Seed 2.0 Lite text tokens are counted but not priced here, since their per-token price was not verified for this run',
    },
  };
}

export const SPLIT_SYSTEM = 'The user gives an ad in three parts in English (headline, body, call to action) and its translation as one line. Split the translation into the same three parts without changing, adding or removing a single character. Answer with JSON only: {"headline":"...","body":"...","cta":"..."}';
export const BACK_SYSTEM = 'Translate the user text into English. Keep every number exactly as written. Answer with the translation only.';
export const SEED_TRANSLATE_SYSTEM = (language: string) => `Translate the user text into ${language} for a paid ad in that market. Keep the line breaks, product names and every number (write decimals the way the market writes them). Answer with the translation only.`;
export const JUDGE_SYSTEM = `You review a localised ad. You get the English source, an English back-translation of the localised text (made without seeing the source), the localised text from a translation provider, and a second translation made by another model.
Answer with JSON only: {"meaningScore":<1-5, how fully the back-translation keeps the source's meaning: 5 same meaning, 3 partly changed, 1 different>,"meaningIssues":["<a change of meaning, if any>"],"agree":<true if the two translations say the same thing>,"disagreements":["<where the two translations differ in meaning, numbers or names>"]}`;
