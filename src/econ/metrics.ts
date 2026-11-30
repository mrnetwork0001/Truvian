/**
 * Deterministic translation scoring for the provider-economics benchmark.
 * Pure: no network, no clock, no randomness, so the same outputs always score
 * the same. Tested by `npx tsx src/econ/test-econ.ts`.
 *
 *  - chrF: character n-gram F-score (n = 1..6, beta = 2, whitespace ignored),
 *    the sacrebleu 2.x formulation. Sentence scores and a corpus score from
 *    summed n-gram statistics. Checked against sacrebleu 2.6.0 in the test.
 *  - completeness checks: non-empty, right script for the target language,
 *    numbers kept as digits (those the human reference also keeps as digits:
 *    a business text's "4 months" spelled "vier Monate" counts as a miss),
 *    names kept in Latin-script targets (those the reference keeps verbatim;
 *    a transliteration into Chinese or Japanese is correct and not checked),
 *    and a sane length against the reference (no commentary, no truncation).
 *
 * A task is "fulfilled" when every completeness check passes. Correctness is
 * chrF, reported separately.
 */

export const CHRF_ORDER = 6;
export const CHRF_BETA = 2;

/** Per order n: [hypothesis n-grams, reference n-grams, matching n-grams]. */
export type ChrfStats = number[];

function charNgrams(s: string, n: number): Map<string, number> {
  const chars = Array.from(s.replace(/\s+/g, ''));
  const m = new Map<string, number>();
  for (let i = 0; i + n <= chars.length; i++) {
    const g = chars.slice(i, i + n).join('');
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

export function chrfStats(hyp: string, ref: string): ChrfStats {
  const out: number[] = [];
  for (let n = 1; n <= CHRF_ORDER; n++) {
    const h = charNgrams(hyp, n), r = charNgrams(ref, n);
    let hc = 0, rc = 0, match = 0;
    for (const v of h.values()) hc += v;
    for (const v of r.values()) rc += v;
    for (const [g, v] of h) match += Math.min(v, r.get(g) ?? 0);
    out.push(hc, rc, match);
  }
  return out;
}

/** chrF from statistics (sacrebleu 2.x CHRF._compute_f_score), 0..100. */
export function chrfFromStats(stats: ChrfStats): number {
  const factor = CHRF_BETA ** 2;
  let avgPrec = 0, avgRec = 0, effOrder = 0;
  for (let i = 0; i < CHRF_ORDER; i++) {
    const hc = stats[3 * i]!, rc = stats[3 * i + 1]!, m = stats[3 * i + 2]!;
    if (hc > 0 && rc > 0) {
      avgPrec += m / hc;
      avgRec += m / rc;
      effOrder += 1;
    }
  }
  if (effOrder === 0) return 0;
  avgPrec /= effOrder;
  avgRec /= effOrder;
  if (avgPrec + avgRec === 0) return 0;
  const score = ((1 + factor) * avgPrec * avgRec) / (factor * avgPrec + avgRec);
  return 100 * score;
}

export const sentenceChrf = (hyp: string, ref: string) => chrfFromStats(chrfStats(hyp, ref));

/** Corpus chrF: n-gram statistics summed over every sentence, then one F-score. */
export function corpusChrf(pairs: Array<{ hyp: string; ref: string }>): number {
  const sum = new Array(CHRF_ORDER * 3).fill(0) as number[];
  for (const p of pairs) chrfStats(p.hyp, p.ref).forEach((v, i) => (sum[i]! += v));
  return chrfFromStats(sum);
}

// ---------------------------------------------------------------------------
// Completeness checks
// ---------------------------------------------------------------------------

export type Target = 'de' | 'es' | 'zh' | 'ja';

const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
const LATIN = /[A-Za-zÀ-ÖØ-öø-ÿĀ-ž]/gu;
const HAN = /\p{Script=Han}/gu;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const LETTER = /\p{L}/gu;

/** Is the text in the target language's script (and, for Latin targets, not left in English)? */
export function rightScript(text: string, target: Target, source: string): boolean {
  const letters = count(text, LETTER);
  if (letters === 0) return false;
  if (target === 'ja') return count(text, KANA) > 0 && (count(text, KANA) + count(text, HAN)) / letters >= 0.5;
  if (target === 'zh') return count(text, KANA) === 0 && count(text, HAN) / letters >= 0.5;
  // de, es: mostly Latin letters and not the English source handed back
  return count(text, LATIN) / letters >= 0.9 && norm(text) !== norm(source);
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Digit groups, with thousands separators and decimal marks dropped ("1,200.5" -> "12005"). */
export function numbers(s: string): string[] {
  return (s.match(/\d[\d.,]*\d|\d/g) ?? []).map((n) => n.replace(/[.,]/g, ''));
}

/** Capitalised or all-caps Latin words not at the start of the sentence: names, acronyms, units. */
export function names(s: string): string[] {
  const words = s.split(/\s+/).slice(1).map((w) => w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, ''));
  return words.filter((w) => /^[A-Z][A-Za-z\-']+$/.test(w) || /^[A-Z]{2,}\d*$/.test(w));
}

/**
 * The source tokens the reference keeps verbatim: an output must keep them too.
 * Names are only required for Latin-script targets: the FLORES Chinese and
 * Japanese references often add the Latin name in brackets after a
 * transliteration ("莫尔 (Moll)"), and a transliteration alone is a correct
 * translation, so it is not counted against a model.
 */
export function anchors(source: string, reference: string, target?: Target): { numbers: string[]; names: string[] } {
  const refNums = new Set(numbers(reference));
  const refLower = reference.toLowerCase();
  const latin = target === undefined || target === 'de' || target === 'es';
  return {
    numbers: [...new Set(numbers(source).filter((n) => refNums.has(n)))],
    names: latin ? [...new Set(names(source).filter((w) => refLower.includes(w.toLowerCase())))] : [],
  };
}

export interface Checks {
  nonEmpty: boolean;
  rightLanguage: boolean;
  numbersKept: boolean;
  namesKept: boolean;
  /** Output length within 0.4x..2.5x of the reference, in characters */
  saneLength: boolean;
  missing: string[];
}

export function checkOutput(output: string, source: string, reference: string, target: Target): Checks {
  const out = output.trim();
  const a = anchors(source, reference, target);
  const outNums = new Set(numbers(out));
  const outLower = out.toLowerCase();
  const missing = [
    ...a.numbers.filter((n) => !outNums.has(n)).map((n) => `number ${n}`),
    ...a.names.filter((w) => !outLower.includes(w.toLowerCase())).map((w) => `name ${w}`),
  ];
  const ratio = Array.from(out).length / Math.max(1, Array.from(reference.trim()).length);
  return {
    nonEmpty: out.length > 0,
    rightLanguage: rightScript(out, target, source),
    numbersKept: a.numbers.every((n) => outNums.has(n)),
    namesKept: a.names.every((w) => outLower.includes(w.toLowerCase())),
    saneLength: ratio >= 0.4 && ratio <= 2.5,
    missing,
  };
}

export const fulfilled = (c: Checks) => c.nonEmpty && c.rightLanguage && c.numbersKept && c.namesKept && c.saneLength;

/** Nearest-rank percentile of a list of numbers (p in 0..100). */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * s.length);
  return s[Math.min(s.length - 1, Math.max(0, rank - 1))]!;
}
