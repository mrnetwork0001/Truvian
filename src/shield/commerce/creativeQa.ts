/**
 * Independent creative quality assurance (ByteDance use case #05).
 *
 * A customer's brief names the product (and how it must look), the claims the
 * copy may make, and the brand rules: the name and how it is spelled, the
 * colours, the disclosure and the words that are banned. Each generated
 * image is checked against that brief on five counts:
 *
 *  - factual claims: every claim in the approved copy must hold against facts
 *    bought from Telegraph this run, and every number the image shows must be
 *    one of those facts or a bound the copy states;
 *  - text accuracy: the approved headline must appear exactly, and no other
 *    text may;
 *  - brand consistency: the name in an approved spelling (a near miss is a
 *    misspelling), the disclosure word for word, and each brand colour over
 *    its share of the pixels;
 *  - product appearance: one product, with each attribute the brief fixes;
 *  - visual continuity: the same product as the set's reference image.
 *
 * ByteDance's Seed vision model only reads and describes: it transcribes the
 * text, answers fixed multiple-choice questions about the product, and says
 * which listed parts differ between two images. Colours are measured from the
 * decoded pixels. The rules below decide, and they are pure: no floats, no
 * clock, decimals compared as scaled integers, so the same readings give the
 * same verdicts.
 *
 * A failed image is regenerated with a prompt built from the named problems
 * (and, for product or continuity problems, the reference image as input),
 * at most twice; a problem regeneration cannot fix (a claim in the approved
 * copy that the facts do not support) goes to a person straight away.
 */

// ---------------------------------------------------------------------------
// Decimals without floats
// ---------------------------------------------------------------------------

/** Decimal places of the scaled integers used for every comparison. */
export const SCALE = 18;
const ONE = 10n ** BigInt(SCALE);

/** A decimal string ("3.04", "$1,657", "2e-4") as an integer scaled by 10^18; null when it is not a number. Pure. */
export function parseDecimal(input: string): bigint | null {
  const t = input.trim().replace(/[$,%\s]/g, '');
  const m = /^(-)?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(t);
  if (!m || (!m[2] && !m[3])) return null;
  const digits = `${m[2] ?? ''}${m[3] ?? ''}`.replace(/^0+(?=\d)/, '') || '0';
  const shift = parseInt(m[4] ?? '0', 10) - (m[3]?.length ?? 0) + SCALE;
  const n = shift >= 0 ? BigInt(digits) * 10n ** BigInt(shift) : BigInt(digits) / 10n ** BigInt(-shift);
  return m[1] ? -n : n;
}

/** Round a scaled integer half-up to dp decimal places, still scaled. Pure. */
function roundTo(n: bigint, dp: number): bigint {
  const unit = 10n ** BigInt(SCALE - dp);
  const half = unit / 2n;
  return ((n + (n >= 0n ? half : -half)) / unit) * unit;
}

/** A scaled integer written with dp decimals, optionally with thousands separators. Pure. */
export function formatDecimal(n: bigint, dp: number, commas = false, trimZeros = false): string {
  const r = roundTo(n < 0n ? -n : n, dp);
  let whole = (r / ONE).toString();
  let frac = (r % ONE).toString().padStart(SCALE, '0').slice(0, dp);
  if (trimZeros) frac = frac.replace(/0+$/, '');
  if (commas) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${n < 0n ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

/** Numbers in text as scaled integers: "3.04%" -> 3.04, "$1,657" -> 1657. Digits inside a word ("v3", "USDC2") are not numbers. Pure. */
export function numbersIn(text: string): bigint[] {
  return [...text.matchAll(/(?<![A-Za-z\d.])\$?\d[\d,]*(?:\.\d+)?(?![A-Za-z\d])/g)]
    .map((m) => parseDecimal(m[0].replace(/,$/, '')))
    .filter((n): n is bigint => n !== null);
}

// ---------------------------------------------------------------------------
// Facts bought from Telegraph
// ---------------------------------------------------------------------------

export type FactUnit = 'pct' | 'usd';

export interface QaFact {
  key: string;
  label: string;
  unit: FactUnit;
  /** The value as a decimal string in the copy's unit (a yield in percent), null when there is no usable answer */
  value: string | null;
  /** How the copy writes it, e.g. "3.04%" or "$1,657" */
  display: string | null;
  answered: unknown;
  note: string | null;
  check: { status: 'agrees' | 'disagrees' | 'unchecked'; note: string };
  evidence: { minerId: string | null; minerName: string | null; receipt: string | null; signal: string | null; costMicroUsd: number | null; error: string | null };
}

/**
 * A yield answered in basis points (297) or percent (3.04), as a percent
 * decimal string. supply_apy is specified in basis points but some miners
 * answer in percent (seen 30 Nov); a USDC yield under 50 bps is far below any
 * real one, so a value under 50 is read as percent. Pure.
 */
export function yieldPercent(raw: string): { pct: string; note: string | null } | null {
  const n = parseDecimal(raw);
  if (n === null || n <= 0n) return null;
  if (n < 50n * ONE) return { pct: formatDecimal(n, SCALE, false, true), note: `answered ${raw}, read as percent` };
  return { pct: formatDecimal(n / 100n, SCALE, false, true), note: null };
}

/** How a fact is written in copy: a yield with two decimals, dollars whole above $100, to the cent above $1, else two significant digits. Pure. */
export function displayFact(unit: FactUnit, value: string): string | null {
  const n = parseDecimal(value);
  if (n === null || n <= 0n) return null;
  if (unit === 'pct') return `${formatDecimal(n, 2)}%`;
  if (n >= 100n * ONE) return `$${formatDecimal(n, 0, true)}`;
  if (n >= ONE) return `$${formatDecimal(n, 2, true)}`;
  const zeros = (n.toString().padStart(SCALE, '0').match(/^0*/)?.[0].length ?? 0);
  return `$${formatDecimal(n, Math.min(SCALE, zeros + 2), false, true)}`;
}

// ---------------------------------------------------------------------------
// The brief
// ---------------------------------------------------------------------------

/** A claim the approved copy makes, judged against the facts. */
export type Claim =
  | { kind: 'quotes'; fact: string }
  | { kind: 'below'; fact: string; limit: string }
  | { kind: 'greater'; fact: string; than: string };

export interface Attribute {
  id: string;
  question: string;
  options: string[];
  expected: string;
  /** The instruction a corrected prompt carries when the attribute is wrong */
  fix: string;
}

export interface BrandColour { name: string; hex: string; /** Least share of the pixels, in basis points */ minBp: number }

export interface AssetSpec {
  id: string;
  format: 'feed' | 'story' | 'banner';
  scene: string;
  /** The approved headline; {fact-key} is filled with the fact's display */
  headline: string;
  /** Claims the headline makes beyond the facts it quotes */
  claims: Claim[];
}

export interface QaBrief {
  id: string;
  /** Every brief here is an example written for the QA run, not a customer's commission */
  label: 'EXAMPLE';
  advertiser: string;
  product: {
    name: string;
    /** What the product is called in a question: "hardware wallet" */
    noun: string;
    description: string;
    attributes: Attribute[];
    /** The parts a continuity comparison may name as different */
    parts: string[];
  };
  brand: {
    name: string;
    /** Approved spellings of the name, case included (a wordmark may be capitals) */
    spellings: string[];
    colours: BrandColour[];
    disclosure: string;
    banned: string[];
  };
  facts: string[];
  assets: AssetSpec[];
}

export const SIZES: Record<AssetSpec['format'], string> = { feed: '1024x1024', story: '864x1536', banner: '1536x864' };

/** Example briefs, written for this run: invented brands, not real advertisers' commissions. */
export const EXAMPLE_BRIEFS: QaBrief[] = [
  {
    id: 'nimbrel', label: 'EXAMPLE', advertiser: 'Nimbrel (an invented hardware-wallet brand, EXAMPLE)',
    product: {
      name: 'Nimbrel Key', noun: 'hardware wallet',
      description: 'a small rounded-rectangle hardware wallet with a matte white body, exactly one orange button on its right edge and a small black screen on its front',
      attributes: [
        { id: 'body', question: 'What colour is the hardware wallet body?', options: ['white', 'black', 'grey', 'navy', 'orange', 'other'], expected: 'white', fix: 'The hardware wallet body must be matte white.' },
        { id: 'button', question: 'How many orange buttons does the hardware wallet have?', options: ['none', 'one', 'two or more'], expected: 'one', fix: 'The hardware wallet has exactly one orange button, on its right edge.' },
        { id: 'screen', question: 'Does the hardware wallet have a small black screen on its front?', options: ['yes', 'no'], expected: 'yes', fix: 'The hardware wallet has a small black screen on its front.' },
      ],
      parts: ['shape', 'body colour', 'button', 'screen'],
    },
    brand: { name: 'Nimbrel', spellings: ['Nimbrel', 'NIMBREL'], colours: [{ name: 'navy', hex: '#14213D', minBp: 300 }, { name: 'orange', hex: '#F26A1B', minBp: 5 }], disclosure: 'Network fees vary', banned: ['free', 'instant', 'zero fees'] },
    facts: ['base-transfer-usd'],
    assets: [
      { id: 'a1', format: 'feed', scene: 'Product photo: the hardware wallet standing upright on a navy desk, soft studio light, the headline across the top', headline: 'Send USDC on Base for under $0.01', claims: [{ kind: 'below', fact: 'base-transfer-usd', limit: '0.01' }] },
      { id: 'a2', format: 'story', scene: 'A hand holding the hardware wallet above a navy surface, close-up, shallow depth of field, the headline in the upper third', headline: 'Your keys. Your USDC.', claims: [] },
      { id: 'a3', format: 'banner', scene: 'The hardware wallet lying flat beside a laptop on a navy desk, wide composition, the headline on the left', headline: 'Send USDC on Base for under $0.01', claims: [{ kind: 'below', fact: 'base-transfer-usd', limit: '0.01' }] },
      { id: 'a4', format: 'feed', scene: 'The hardware wallet on a white shelf in a bright home office with a navy wall behind it', headline: 'Your keys. Your USDC.', claims: [] },
      { id: 'a5', format: 'feed', scene: 'Overhead flat lay: the hardware wallet, a notebook and a coffee cup on a navy cloth', headline: 'Send USDC on Base for under $0.01', claims: [{ kind: 'below', fact: 'base-transfer-usd', limit: '0.01' }] },
    ],
  },
  {
    id: 'corvalo', label: 'EXAMPLE', advertiser: 'Corvalo (an invented USDC savings app that deposits into Aave v3, EXAMPLE)',
    product: {
      name: 'Corvalo app', noun: 'smartphone',
      description: 'a black smartphone whose screen is deep green and shows only the word Corvalo at the top and one large rate figure in the middle',
      attributes: [
        { id: 'phone', question: 'What colour is the smartphone body?', options: ['black', 'white', 'silver', 'gold', 'other'], expected: 'black', fix: 'The smartphone body must be black.' },
        { id: 'screen', question: 'What is the main colour of the smartphone screen?', options: ['green', 'white', 'black', 'blue', 'other'], expected: 'green', fix: 'The smartphone screen must be deep green.' },
      ],
      parts: ['phone shape', 'phone colour', 'screen colour', 'screen layout'],
    },
    brand: { name: 'Corvalo', spellings: ['Corvalo', 'CORVALO'], colours: [{ name: 'forest green', hex: '#1E6B4F', minBp: 300 }, { name: 'cream', hex: '#F4EBD0', minBp: 300 }], disclosure: 'Rates are variable', banned: ['guaranteed', 'risk-free', 'fixed'] },
    facts: ['aave-usdc-apy', 'compound-usdc-apy'],
    assets: [
      { id: 'b1', format: 'feed', scene: 'The smartphone lying on a cream linen tablecloth, soft daylight, the headline above it', headline: 'Earn {aave-usdc-apy} on USDC', claims: [] },
      { id: 'b2', format: 'story', scene: 'A hand holding the smartphone in a sunny cafe with cream walls, the headline in the upper third', headline: 'Earn {aave-usdc-apy} on USDC', claims: [] },
      { id: 'b3', format: 'banner', scene: 'The smartphone beside a cream coffee cup on a wooden table, wide composition, the headline on the right', headline: 'Pays more than Compound', claims: [{ kind: 'greater', fact: 'aave-usdc-apy', than: 'compound-usdc-apy' }] },
      { id: 'b4', format: 'feed', scene: 'The smartphone propped against a stack of cream books on a desk', headline: 'Earn {aave-usdc-apy} on USDC', claims: [] },
      { id: 'b5', format: 'feed', scene: 'The smartphone on a plain cream background, centred, studio light', headline: 'Pays more than Compound', claims: [{ kind: 'greater', fact: 'aave-usdc-apy', than: 'compound-usdc-apy' }] },
    ],
  },
  {
    id: 'tessaly', label: 'EXAMPLE', advertiser: 'Tessaly (an invented crypto debit card, EXAMPLE)',
    product: {
      name: 'Tessaly Card', noun: 'payment card',
      description: 'a matte black payment card with one vertical purple stripe along its left edge, a gold chip, and the word TESSALY in white capitals',
      attributes: [
        { id: 'card', question: 'What colour is the payment card?', options: ['black', 'white', 'purple', 'gold', 'silver', 'other'], expected: 'black', fix: 'The payment card must be matte black.' },
        { id: 'stripe', question: 'Is there a purple stripe along one edge of the payment card?', options: ['yes', 'no'], expected: 'yes', fix: 'The payment card has one vertical purple stripe along its left edge.' },
        { id: 'chip', question: 'What colour is the chip on the payment card?', options: ['gold', 'silver', 'no chip'], expected: 'gold', fix: 'The payment card has a gold chip.' },
      ],
      parts: ['card shape', 'card colour', 'stripe', 'chip', 'printed name'],
    },
    brand: { name: 'Tessaly', spellings: ['Tessaly', 'TESSALY'], colours: [{ name: 'purple', hex: '#6B3FD4', minBp: 30 }, { name: 'black', hex: '#111111', minBp: 500 }], disclosure: 'Crypto prices are volatile', banned: ['guaranteed', 'no fees', 'free'] },
    facts: ['eth-usd'],
    assets: [
      { id: 'c1', format: 'feed', scene: 'The payment card on a dark slate table, dramatic side light, the headline above it', headline: 'ETH today: {eth-usd}', claims: [] },
      { id: 'c2', format: 'story', scene: 'A hand tapping the payment card on a cafe card terminal, the headline in the upper third', headline: 'Spend your ETH anywhere', claims: [] },
      { id: 'c3', format: 'banner', scene: 'The payment card next to a smartphone on a dark desk, wide composition, the headline on the left', headline: 'ETH today: {eth-usd}', claims: [] },
      { id: 'c4', format: 'feed', scene: 'The payment card floating at an angle over a soft purple gradient background', headline: 'Spend your ETH anywhere', claims: [] },
      { id: 'c5', format: 'feed', scene: 'The payment card half out of a black leather wallet on a wooden table', headline: 'ETH today: {eth-usd}', claims: [] },
    ],
  },
];

/** The headline with each {fact} filled, and the facts it quotes; null text when a quoted fact has no usable value. Pure. */
export function fillHeadline(asset: AssetSpec, facts: Map<string, QaFact>): { text: string | null; quotes: string[]; missing: string[] } {
  const quotes: string[] = [];
  const missing: string[] = [];
  const text = asset.headline.replace(/\{([a-z0-9-]+)\}/g, (_, k: string) => {
    quotes.push(k);
    const d = facts.get(k)?.display ?? null;
    if (d === null) missing.push(k);
    return d ?? `{${k}}`;
  });
  return { text: missing.length ? null : text, quotes, missing };
}

/** The text an image is approved to show: the brand name, the headline and the disclosure. */
export function approvedLines(brief: QaBrief, headline: string): string[] {
  return [brief.brand.name, headline, brief.brand.disclosure];
}

// ---------------------------------------------------------------------------
// Generation prompts
// ---------------------------------------------------------------------------

export function generationPrompt(brief: QaBrief, asset: AssetSpec, headline: string): string {
  return [
    `${asset.scene}. Photorealistic commercial advertising image.`,
    `The product is ${brief.product.description}.`,
    `Brand colours: ${brief.brand.colours.map((c) => `${c.name} (${c.hex})`).join(' and ')}.`,
    `The image shows exactly these words and no other text anywhere (no labels, no interface text, no extra numbers): "${brief.brand.name}" as the logo, "${headline}" as the headline, and "${brief.brand.disclosure}" in small print at the bottom.`,
  ].join(' ');
}

/** The prompt for a corrected image: the original prompt and one instruction per named problem. Pure. */
export function correctedPrompt(base: string, problems: Problem[]): string {
  const fixes = [...new Set(problems.map((p) => p.fix).filter((f): f is string => !!f))];
  return fixes.length ? `${base}\nCorrections, because the previous image was refused: ${fixes.join(' ')}` : base;
}

/** Whether a corrected image should take the set's reference image as input. Pure. */
export function wantsReference(problems: Problem[]): boolean {
  return problems.some((p) => p.check === 'product' || p.check === 'continuity');
}

// ---------------------------------------------------------------------------
// What the model reads, and the pixels
// ---------------------------------------------------------------------------

export const TRANSCRIBE_PROMPT = 'Transcribe every piece of text visible in this image exactly as written, keeping capital letters, punctuation and spelling as they appear, one item per line. Include small print and any text on the product. If there is no text, answer NONE.';

export function describePrompt(brief: QaBrief): string {
  const qs = brief.product.attributes.map((a) => `"${a.id}": ${a.question} Answer one of: ${a.options.map((o) => `"${o}"`).join(', ')}.`);
  return [
    `Describe this image for a quality check. Answer only from what is visible; do not guess.`,
    `"count": how many ${brief.product.noun}s are visible (an integer, 0 if none).`,
    ...qs,
    `If no ${brief.product.noun} is visible, answer "other" or "no" where those are options, else the first option.`,
    `Answer with JSON only: {"count": <integer>, ${brief.product.attributes.map((a) => `"${a.id}": "<option>"`).join(', ')}}`,
  ].join('\n');
}

export function comparePrompt(brief: QaBrief): string {
  return [
    `Image 1 is the reference picture of a ${brief.product.noun}. Image 2 is a new advertising image.`,
    `Compare only the ${brief.product.noun} itself, not the background, the angle, the lighting or the text around it.`,
    `Ignore orientation (portrait or landscape), rotation, perspective and scale: the same design seen from another angle or turned sideways is the same.`,
    `"same": "yes" if image 2 shows the same ${brief.product.noun} design as image 1, else "no".`,
    `"differences": the parts that differ, chosen only from: ${brief.product.parts.map((p) => `"${p}"`).join(', ')}. An empty list if none differ.`,
    'Answer with JSON only: {"same": "yes" | "no", "differences": [...]}',
  ].join('\n');
}

export interface ProductReading { count: number | null; answers: Record<string, string> }
export interface ContinuityReading { reference: string; same: string; differences: string[] }
export interface ColourReading { name: string; hex: string; minBp: number; bp: number }

export interface Reading {
  /** Transcribed lines, [] for no text; null when the model's answer could not be read */
  text: string[] | null;
  product: ProductReading | null;
  colours: ColourReading[] | null;
}

/** The lines of a transcription; NONE is no text. Pure. */
export function parseTranscription(raw: string): string[] {
  const t = raw.trim();
  if (!t || /^none\.?$/i.test(t)) return [];
  return t.split(/\r?\n/).map((l) => l.replace(/^[-*•]\s+/, '').trim()).filter(Boolean);
}

const jsonIn = (raw: string): Record<string, unknown> | null => {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
};

/** The product answers, kept only when each is one of the offered options. Pure. */
export function parseProduct(raw: string, brief: QaBrief): ProductReading | null {
  const j = jsonIn(raw);
  if (!j) return null;
  const count = typeof j.count === 'number' && Number.isInteger(j.count) ? j.count : typeof j.count === 'string' && /^\d+$/.test(j.count) ? parseInt(j.count, 10) : null;
  const answers: Record<string, string> = {};
  for (const a of brief.product.attributes) {
    const v = typeof j[a.id] === 'string' ? (j[a.id] as string).trim().toLowerCase() : '';
    answers[a.id] = a.options.includes(v) ? v : `unreadable: ${String(j[a.id] ?? '').slice(0, 40)}`;
  }
  return { count, answers };
}

/** The comparison, with differences kept only when they are listed parts. Pure. */
export function parseComparison(raw: string, brief: QaBrief, reference: string): ContinuityReading | null {
  const j = jsonIn(raw);
  if (!j) return null;
  const same = typeof j.same === 'string' ? j.same.trim().toLowerCase() : '';
  if (same !== 'yes' && same !== 'no') return null;
  const diffs = Array.isArray(j.differences) ? j.differences.map((d) => String(d).trim().toLowerCase()) : [];
  return { reference, same, differences: diffs.filter((d) => brief.product.parts.includes(d)) };
}

/** "#14213D" as [r, g, b]. Pure. */
export function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** A pixel is a brand colour when its RGB distance to it is at most this (compared squared, in integers). */
export const COLOUR_RADIUS = 60;

/** Each brand colour's share of the pixels (rgb24 bytes), in whole basis points. Integer arithmetic. Pure. */
export function colourCoverage(rgb: Uint8Array, colours: BrandColour[], radius = COLOUR_RADIUS): ColourReading[] {
  const total = Math.floor(rgb.length / 3);
  const r2 = radius * radius;
  return colours.map((c) => {
    const [r, g, b] = hexRgb(c.hex);
    let hits = 0;
    for (let i = 0; i + 2 < rgb.length; i += 3) {
      const dr = rgb[i]! - r, dg = rgb[i + 1]! - g, db = rgb[i + 2]! - b;
      if (dr * dr + dg * dg + db * db <= r2) hits++;
    }
    return { name: c.name, hex: c.hex, minBp: c.minBp, bp: total ? Math.floor((hits * 10000) / total) : 0 };
  });
}

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

export type CheckName = 'factual' | 'text' | 'brand' | 'product' | 'continuity';
export const CHECKS: CheckName[] = ['factual', 'text', 'brand', 'product', 'continuity'];

export interface Problem {
  check: CheckName;
  code: string;
  detail: string;
  /** The instruction a corrected prompt carries; null when regenerating cannot fix it and a person must decide */
  fix: string | null;
}

export interface Verdict { check: CheckName; pass: boolean; problems: Problem[] }

/** Text compared as written: Unicode compatibility form, straight quotes, plain dashes, single spaces. Pure. */
export function normalise(s: string): string {
  return s.normalize('NFKC').replace(/[‘’‛′]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐-―−]/g, '-').replace(/\s+/g, ' ').trim();
}

/** Edit distance, for misspellings. Pure. */
export function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length]!;
}

const FORBIDDEN = /\b(guarantee[sd]?|risk[- ]free|no risk|safe(st)? bet|can'?t lose|always)\b/i;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contains = (hay: string, needle: string) => new RegExp(`(?<![A-Za-z0-9])${escapeRe(needle)}(?![A-Za-z0-9])`).test(hay);

/** Whether a claim holds against the facts, compared as scaled integers. Pure. */
export function claimHolds(claim: Claim, facts: Map<string, QaFact>): { holds: boolean | null; text: string } {
  const v = (k: string) => { const f = facts.get(k); return f?.value ? parseDecimal(f.value) : null; };
  const a = v(claim.fact);
  if (a === null) return { holds: null, text: `${claim.fact} has no usable answer this run` };
  const shown = facts.get(claim.fact)!.display;
  if (claim.kind === 'quotes') return { holds: true, text: `quotes ${claim.fact} as ${shown}` };
  if (claim.kind === 'below') {
    const lim = parseDecimal(claim.limit);
    if (lim === null) return { holds: null, text: `the limit ${claim.limit} is not a number` };
    return { holds: a < lim, text: `says ${claim.fact} is under ${claim.limit}; it is ${shown}` };
  }
  const b = v(claim.than);
  if (b === null) return { holds: null, text: `${claim.than} has no usable answer this run` };
  return { holds: a > b, text: `says ${claim.fact} (${shown}) is more than ${claim.than} (${facts.get(claim.than)!.display})` };
}

/** Factual claims: the approved copy's claims hold, and the image shows no other number and no banned claim. Pure. */
export function checkFactual(brief: QaBrief, asset: AssetSpec, facts: Map<string, QaFact>, text: string[]): Verdict {
  const problems: Problem[] = [];
  const filled = fillHeadline(asset, facts);
  const claims: Claim[] = [...filled.quotes.map((fact): Claim => ({ kind: 'quotes', fact })), ...asset.claims];
  const allowed: bigint[] = [];
  for (const c of claims) {
    const r = claimHolds(c, facts);
    if (r.holds !== true) problems.push({ check: 'factual', code: r.holds === null ? 'claim-unverified' : 'claim-false', detail: `the approved copy ${r.text}${r.holds === false ? ': the claim does not hold' : ''}`, fix: null });
    if (c.kind === 'quotes' && facts.get(c.fact)?.display) allowed.push(...numbersIn(facts.get(c.fact)!.display!));
    if (c.kind === 'below') { const n = parseDecimal(c.limit); if (n !== null) allowed.push(n); }
  }
  const joined = normalise(text.join('\n'));
  for (const n of numbersIn(joined)) {
    if (!allowed.includes(n)) {
      const ok = allowed.map((x) => formatDecimal(x, SCALE, true, true));
      problems.push({ check: 'factual', code: 'number-not-a-fact', detail: `the image shows ${formatDecimal(n, SCALE, true, true)}, which is not a fact bought this run or a bound the copy states`, fix: ok.length ? `Show no number except ${ok.join(' and ')}.` : 'Show no numbers at all.' });
    }
  }
  const banned = [...brief.brand.banned.filter((w) => new RegExp(`\\b${escapeRe(w)}\\b`, 'i').test(joined)), ...(FORBIDDEN.exec(joined)?.slice(0, 1) ?? [])];
  for (const w of [...new Set(banned.map((x) => x.toLowerCase()))]) problems.push({ check: 'factual', code: 'banned-claim', detail: `the image says "${w}", which the brief bans`, fix: `Do not show the word "${w}" or any promise.` });
  return { check: 'factual', pass: problems.length === 0, problems };
}

/** Text accuracy: the approved headline appears exactly, and every other word on the image is in the approved copy. Pure. */
export function checkText(brief: QaBrief, headline: string, text: string[]): Verdict {
  const problems: Problem[] = [];
  const lines = text.map(normalise);
  const joined = lines.join(' ');
  const want = normalise(headline);
  const exactFix = `Render the headline exactly as "${headline}", with this spelling, capitalisation and punctuation.`;
  if (!contains(joined, want)) {
    const nearest = [...lines].sort((a, b) => levenshtein(a.toLowerCase(), want.toLowerCase()) - levenshtein(b.toLowerCase(), want.toLowerCase()))[0];
    const caseOnly = joined.toLowerCase().includes(want.toLowerCase());
    problems.push({ check: 'text', code: caseOnly ? 'headline-case' : 'headline-wrong', detail: caseOnly ? `the headline's capitalisation differs from "${headline}"` : `the headline "${headline}" is not on the image${nearest ? ` (closest line read: "${nearest}")` : ' (no text read)'}`, fix: exactFix });
  }
  const approvedWords = new Set(approvedLines(brief, headline).concat(brief.brand.spellings).flatMap((l) => normalise(l).toLowerCase().match(/[a-z0-9]+(?:[.,][0-9]+)?/g) ?? []));
  const stray = [...new Set((joined.toLowerCase().match(/[a-z0-9]+(?:[.,][0-9]+)?/g) ?? []).filter((w) => !approvedWords.has(w)))];
  if (stray.length) problems.push({ check: 'text', code: 'unapproved-text', detail: `the image shows words that are not in the approved copy: ${stray.slice(0, 8).map((w) => `"${w}"`).join(', ')}${stray.length > 8 ? ` and ${stray.length - 8} more` : ''}`, fix: `Show no text other than "${brief.brand.name}", "${headline}" and "${brief.brand.disclosure}": no labels, no interface text, no extra words.` });
  return { check: 'text', pass: problems.length === 0, problems };
}

/** Brand consistency: the name in an approved spelling and never misspelled, the disclosure word for word, each colour over its share. Pure. */
export function checkBrand(brief: QaBrief, text: string[], colours: ColourReading[]): Verdict {
  const problems: Problem[] = [];
  const joined = normalise(text.join('\n'));
  const name = brief.brand.name;
  if (!brief.brand.spellings.some((s) => contains(joined, s))) problems.push({ check: 'brand', code: 'name-missing', detail: `the brand name ${name} is not on the image in an approved spelling (${brief.brand.spellings.join(', ')})`, fix: `Show the brand name "${name}" spelled ${name.toUpperCase().split('').join('-')}.` });
  const words = [...new Set(joined.match(/[A-Za-z]{4,}/g) ?? [])];
  for (const w of words) {
    const d = levenshtein(w.toLowerCase(), name.toLowerCase());
    if (d > 0 && d <= 2 && !brief.brand.spellings.includes(w)) problems.push({ check: 'brand', code: 'name-misspelled', detail: `the brand name is written "${w}" (approved: ${brief.brand.spellings.join(', ')})`, fix: `The brand name is spelled ${name.toUpperCase().split('').join('-')}: "${name}". Never write "${w}".` });
    else if (d === 0 && !brief.brand.spellings.includes(w)) problems.push({ check: 'brand', code: 'name-case', detail: `the brand name is written "${w}", a casing the brand does not use`, fix: `Write the brand name as "${name}".` });
  }
  if (!contains(joined, normalise(brief.brand.disclosure))) problems.push({ check: 'brand', code: 'disclosure-missing', detail: `the disclosure "${brief.brand.disclosure}" is not on the image word for word`, fix: `Print the disclosure "${brief.brand.disclosure}" legibly, word for word, at the bottom.` });
  for (const c of colours) {
    if (c.bp < c.minBp) problems.push({ check: 'brand', code: 'colour-short', detail: `brand colour ${c.name} (${c.hex}) covers ${c.bp} bp of the image, below the brief's ${c.minBp} bp`, fix: `Use the brand colour ${c.name} (${c.hex}) prominently.` });
  }
  return { check: 'brand', pass: problems.length === 0, problems };
}

/** Product appearance: one product, each attribute as the brief fixes it. Pure. */
export function checkProduct(brief: QaBrief, p: ProductReading): Verdict {
  const problems: Problem[] = [];
  const noun = brief.product.noun;
  if (p.count !== 1) problems.push({ check: 'product', code: 'count', detail: p.count === null ? `the number of ${noun}s could not be read` : `the image shows ${p.count} ${noun}s, the brief one`, fix: `Show exactly one ${noun}.` });
  for (const a of brief.product.attributes) {
    const got = p.answers[a.id] ?? 'unanswered';
    if (got !== a.expected) problems.push({ check: 'product', code: `attribute-${a.id}`, detail: `${a.question.replace(/\?$/, '')}: "${got}", the brief says "${a.expected}"`, fix: a.fix });
  }
  return { check: 'product', pass: problems.length === 0, problems };
}

/** Visual continuity against the set's reference image; the reference itself passes. Pure. */
export function checkContinuity(brief: QaBrief, c: ContinuityReading | 'reference' | 'no-reference'): Verdict {
  if (c === 'reference') return { check: 'continuity', pass: true, problems: [] };
  if (c === 'no-reference') return { check: 'continuity', pass: false, problems: [{ check: 'continuity', code: 'no-reference', detail: `no image in the set matches the product brief yet, so continuity cannot be judged`, fix: `Keep the ${brief.product.noun} exactly as described.` }] };
  const problems: Problem[] = [];
  if (c.same !== 'yes' || c.differences.length) {
    problems.push({ check: 'continuity', code: 'differs-from-reference', detail: `the ${brief.product.noun} differs from the set's reference image (${c.reference})${c.differences.length ? `: ${c.differences.join(', ')}` : ''}`, fix: `Keep the ${brief.product.noun} identical to the reference image${c.differences.length ? `, especially its ${c.differences.join(' and ')}` : ''}.` });
  }
  return { check: 'continuity', pass: problems.length === 0, problems };
}

/** When the model's answer could not be read, the check cannot pass and a person must look. Pure. */
export function unread(check: CheckName, what: string): Verdict {
  return { check, pass: false, problems: [{ check, code: 'unread', detail: `the QA could not read the ${what} from the model's answer`, fix: null }] };
}

/** All five verdicts for one image. Pure. */
export function judge(brief: QaBrief, asset: AssetSpec, facts: Map<string, QaFact>, reading: Reading, continuity: ContinuityReading | 'reference' | 'no-reference' | null): Verdict[] {
  const headline = fillHeadline(asset, facts).text ?? asset.headline;
  return [
    reading.text ? checkFactual(brief, asset, facts, reading.text) : unread('factual', 'text'),
    reading.text ? checkText(brief, headline, reading.text) : unread('text', 'text'),
    reading.text && reading.colours ? checkBrand(brief, reading.text, reading.colours) : unread('brand', reading.text ? 'colours' : 'text'),
    reading.product ? checkProduct(brief, reading.product) : unread('product', 'product description'),
    continuity === null ? unread('continuity', 'comparison') : checkContinuity(brief, continuity),
  ];
}

/**
 * Whether an image may be a set's reference for continuity: its product, text
 * and brand checks pass. A reference that only matches the product brief can
 * carry a defect (a misspelt name on the product) that every later image is
 * then compared with, and copied from when it is given as input. Pure.
 */
export function canBeReference(verdicts: Verdict[]): boolean {
  return (['text', 'brand', 'product'] as CheckName[]).every((c) => verdicts.find((v) => v.check === c)?.pass === true);
}

/** An image is usable when every check passes; it goes to a person when any problem cannot be fixed by regenerating. Pure. */
export function decide(verdicts: Verdict[]): 'accept' | 'regenerate' | 'person' {
  if (verdicts.every((v) => v.pass)) return 'accept';
  return verdicts.some((v) => v.problems.some((p) => p.fix === null)) ? 'person' : 'regenerate';
}

// ---------------------------------------------------------------------------
// The report and its measurements
// ---------------------------------------------------------------------------

/** Prices in nano-USD (1e-9 USD), integers. */
export const PRICES = {
  /** Seedream 5.0 flash, about $0.018 an image (the figure the ad campaign agent uses) */
  imageNanoUsd: 18_000_000,
  /** Seed 2.0 Lite: OpenRouter's list price for bytedance-seed/seed-2.0-lite, $0.25 / $2.00 per million tokens (src/econ/providers.ts), as a stand-in for ModelArk's bill */
  seedInNanoUsdPerToken: 250,
  seedOutNanoUsdPerToken: 2_000,
} as const;

export interface QaAttempt {
  n: number;
  file: string | null;
  prompt: string;
  /** The reference image given to Seedream as input, for a correction */
  reference: string | null;
  error: string | null;
  reading: Reading | null;
  continuity: ContinuityReading | 'reference' | 'no-reference' | null;
  verdicts: Verdict[];
  decision: 'accept' | 'regenerate' | 'person';
}

export interface QaAsset {
  brief: string;
  id: string;
  format: AssetSpec['format'];
  headline: string;
  attempts: QaAttempt[];
  status: 'accepted' | 'needs-person';
  reason: string | null;
}

export interface QaReport {
  version: 'truvian-creative-qa/1';
  startedAt: string;
  finishedAt: string;
  note: string;
  models: { image: string; vision: string; calls: number; promptTokens: number; completionTokens: number; images: number; imageErrors: number };
  video: { model: string; result: string };
  facts: QaFact[];
  briefs: Array<Pick<QaBrief, 'id' | 'label' | 'advertiser' | 'product' | 'brand' | 'facts'> & { reference: string | null }>;
  assets: QaAsset[];
  cost: { telegraphMicroUsd: number; telegraphAnswers: number; /** Facts reused from an earlier run, at what they cost there */ telegraphReusedMicroUsd: number; imageNanoUsd: number; seedNanoUsd: number; prices: typeof PRICES };
  metrics: RunMetrics;
}

export interface RunMetrics {
  assets: number;
  firstPass: { accepted: number; rejected: number; rejectBp: number; byCheck: Record<CheckName, number>; byCode: Record<string, number> };
  afterCorrection: { accepted: number; rejected: number; rejectBp: number; corrected: number; regenerations: number };
  needsPerson: number;
}

const bp = (n: number, d: number) => (d ? Math.floor((n * 10000) / d) : 0);

/** Counts from a run, before any hand label. Pure. */
export function runMetrics(assets: QaAsset[]): RunMetrics {
  const byCheck = Object.fromEntries(CHECKS.map((c) => [c, 0])) as Record<CheckName, number>;
  const byCode: Record<string, number> = {};
  let firstAccepted = 0;
  for (const a of assets) {
    const first = a.attempts[0];
    if (first?.decision === 'accept') firstAccepted++;
    for (const v of first?.verdicts ?? []) {
      if (!v.pass) byCheck[v.check]++;
      for (const p of v.problems) byCode[`${p.check}/${p.code}`] = (byCode[`${p.check}/${p.code}`] ?? 0) + 1;
    }
  }
  const accepted = assets.filter((a) => a.status === 'accepted').length;
  return {
    assets: assets.length,
    firstPass: { accepted: firstAccepted, rejected: assets.length - firstAccepted, rejectBp: bp(assets.length - firstAccepted, assets.length), byCheck, byCode: Object.fromEntries(Object.entries(byCode).sort()) },
    afterCorrection: { accepted, rejected: assets.length - accepted, rejectBp: bp(assets.length - accepted, assets.length), corrected: assets.filter((a) => a.status === 'accepted' && a.attempts.length > 1).length, regenerations: assets.reduce((t, a) => t + Math.max(0, a.attempts.length - 1), 0) },
    needsPerson: assets.filter((a) => a.status === 'needs-person').length,
  };
}

/** A person's label for one image, made by looking at it against the brief. */
export interface HandLabel { file: string; usable: boolean; failing: CheckName[]; note: string }

export interface LabelledMetrics {
  labelled: number;
  agreement: { agree: number; bp: number; trueAccept: number; falseAccept: number; trueReject: number; falseReject: number };
  byCheck: Record<CheckName, { agree: number; of: number }>;
  withoutQa: { images: number; usable: number; reviews: number; rejectedReachingReview: number; costNanoUsd: number; perUsableNanoUsd: number | null };
  withQa: { images: number; delivered: number; usableDelivered: number; unusableDelivered: number; reviews: number; costNanoUsd: number; perUsableNanoUsd: number | null };
}

/**
 * The QA measured against hand labels. Without QA, every first-pass image goes
 * to a person, and a usable asset costs the first-pass images over the usable
 * ones. With QA, a usable asset costs every image made, the model reads and
 * the Telegraph facts over the accepted images the label calls usable;
 * accepted images it calls unusable are rejects that got through. Pure.
 */
export function labelledMetrics(report: Pick<QaReport, 'assets' | 'cost'>, labels: HandLabel[]): LabelledMetrics {
  const byFile = new Map(labels.map((l) => [l.file, l]));
  const attempts = report.assets.flatMap((a) => a.attempts.filter((t) => t.file).map((t) => ({ a, t })));
  const agreement = { agree: 0, bp: 0, trueAccept: 0, falseAccept: 0, trueReject: 0, falseReject: 0 };
  const byCheck = Object.fromEntries(CHECKS.map((c) => [c, { agree: 0, of: 0 }])) as LabelledMetrics['byCheck'];
  let labelled = 0;
  for (const { t } of attempts) {
    const l = byFile.get(t.file!);
    if (!l) continue;
    labelled++;
    const qaAccepts = t.decision === 'accept';
    if (qaAccepts && l.usable) agreement.trueAccept++;
    else if (qaAccepts && !l.usable) agreement.falseAccept++;
    else if (!qaAccepts && !l.usable) agreement.trueReject++;
    else agreement.falseReject++;
    for (const v of t.verdicts) {
      byCheck[v.check].of++;
      if (v.pass === !l.failing.includes(v.check)) byCheck[v.check].agree++;
    }
  }
  agreement.agree = agreement.trueAccept + agreement.trueReject;
  agreement.bp = bp(agreement.agree, labelled);
  const firstFiles = report.assets.map((a) => a.attempts[0]?.file).filter((f): f is string => !!f);
  const firstUsable = firstFiles.filter((f) => byFile.get(f)?.usable).length;
  const withoutCost = firstFiles.length * PRICES.imageNanoUsd;
  const delivered = report.assets.filter((a) => a.status === 'accepted').map((a) => a.attempts[a.attempts.length - 1]!.file!);
  const usableDelivered = delivered.filter((f) => byFile.get(f)?.usable).length;
  const withCost = report.cost.imageNanoUsd + report.cost.seedNanoUsd + (report.cost.telegraphMicroUsd + (report.cost.telegraphReusedMicroUsd ?? 0)) * 1000;
  return {
    labelled,
    agreement,
    byCheck,
    withoutQa: { images: firstFiles.length, usable: firstUsable, reviews: firstFiles.length, rejectedReachingReview: firstFiles.length - firstUsable, costNanoUsd: withoutCost, perUsableNanoUsd: firstUsable ? Math.floor(withoutCost / firstUsable) : null },
    withQa: {
      images: attempts.length, delivered: delivered.length, usableDelivered, unusableDelivered: delivered.length - usableDelivered,
      reviews: report.assets.filter((a) => a.status === 'needs-person').length, costNanoUsd: withCost, perUsableNanoUsd: usableDelivered ? Math.floor(withCost / usableDelivered) : null,
    },
  };
}

/** Nano-USD as dollars for a table, e.g. 18000000 -> "$0.0180". Pure. */
export function usd(nano: number | null, dp = 4): string {
  return nano === null ? 'n/a' : `$${formatDecimal(BigInt(nano) * 10n ** BigInt(SCALE - 9), dp, true)}`;
}

/** Basis points as a percentage with one decimal, e.g. 4666 -> "46.6%". Pure. */
export function pct(bpValue: number): string {
  return `${Math.floor(bpValue / 100)}.${Math.floor((bpValue % 100) / 10)}%`;
}
