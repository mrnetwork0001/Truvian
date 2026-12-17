/**
 * Name screening against the loaded sanctions entries.
 *
 * Names are compared word by word after normalisation (accents, case,
 * punctuation, and words that carry no identity: Arabic particles such as
 * "al" or "bin", and legal forms such as "LLC" or "PJSC"). A query matches a
 * listed name when every word of the shorter of the two has a counterpart in
 * the other, exactly or as a close spelling (Jaro-Winkler at least 0.94 for
 * words of four letters or more: "Assad"/"Asad", but not "Maria"/"Mario"), and:
 *   - both have two or more words, with at most one unmatched word left on
 *     the longer side (a patronymic, a second surname), or
 *   - the whole names are the same word ("Hizballah", "Garantex").
 * One-word queries never match part of a longer listed name: "Putin" alone is
 * not a match for "PUTIN, Vladimir Vladimirovich", and is shown as a possible
 * match instead. Weak aliases (OFAC's quoted a.k.a.s, the UK's "low quality"
 * aliases) never make a match on their own; they are shown as possible.
 * Digital currency addresses listed by OFAC match exactly (EVM addresses
 * case-insensitively).
 */

export type ListId = 'OFAC_SDN' | 'OFAC_NON_SDN' | 'UN' | 'UK';

export interface ListedName { text: string; weak: boolean }

export interface Entry {
  list: ListId;
  id: string;
  name: string;
  type: 'individual' | 'entity' | 'vessel' | 'aircraft';
  programs: string[];
  names: ListedName[];
  addresses: string[];
}

const PARTICLES = new Set(['al', 'el', 'ul', 'bin', 'ibn', 'bint', 'de', 'da', 'del', 'della', 'di', 'du', 'la', 'le', 'van', 'von', 'der', 'den', 'the', 'of', 'and', 'for', 'y', 'e']);
const LEGAL_FORMS = new Set([
  'llc', 'ltd', 'limited', 'co', 'company', 'corp', 'corporation', 'inc', 'incorporated', 'plc', 'llp', 'lp',
  'jsc', 'ojsc', 'pjsc', 'cjsc', 'ao', 'oao', 'zao', 'pao', 'ooo', 'tov', 'gmbh', 'ag', 'sa', 'sas', 'sarl', 'srl', 'spa',
  'bv', 'nv', 'ab', 'as', 'oy', 'fze', 'fzco', 'fzc', 'fzllc', 'pte', 'pvt', 'sdn', 'bhd', 'kft', 'doo', 'sro',
]);

const FOLD: Record<string, string> = { ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', đ: 'd', ł: 'l', ı: 'i', þ: 'th', ð: 'd' };

export function normalize(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ßøæœđłıþð]/g, (c) => FOLD[c] ?? c)
    .replace(/['’‘`ʼʻ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Identity-bearing words of a name: normalised, without particles or legal forms. */
export function coreTokens(s: string): string[] {
  const all = normalize(s).split(' ').filter(Boolean);
  const core = all.filter((t) => !PARTICLES.has(t) && !LEGAL_FORMS.has(t));
  return core.length ? core : all;
}

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  const la = a.length, lb = b.length;
  if (!la || !lb) return 0;
  const window = Math.max(0, Math.floor(Math.max(la, lb) / 2) - 1);
  const ma = new Array<boolean>(la).fill(false);
  const mb = new Array<boolean>(lb).fill(false);
  let m = 0;
  for (let i = 0; i < la; i++) {
    for (let j = Math.max(0, i - window); j < Math.min(lb, i + window + 1); j++) {
      if (mb[j] || a[i] !== b[j]) continue;
      ma[i] = mb[j] = true; m++; break;
    }
  }
  if (!m) return 0;
  let t = 0, k = 0;
  for (let i = 0; i < la; i++) {
    if (!ma[i]) continue;
    while (!mb[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (m / la + m / lb + (m - t / 2) / m) / 3;
  let p = 0;
  while (p < Math.min(4, la, lb) && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}

export const FUZZY_MIN = 0.94;

export function tokenSim(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 4 || b.length < 4) return 0;
  if (/\d/.test(a) || /\d/.test(b)) return 0;
  const s = jaroWinkler(a, b);
  return s >= FUZZY_MIN ? s : 0;
}

export interface NameScore { score: number; match: boolean; matched: number }

/** Compares two token lists; see the module comment for the rule. */
export function scoreNames(q: string[], n: string[]): NameScore {
  if (!q.length || !n.length) return { score: 0, match: false, matched: 0 };
  const [short, long] = q.length <= n.length ? [q, n] : [n, q];
  const used = new Array<boolean>(long.length).fill(false);
  let matched = 0, simSum = 0;
  for (const s of short) {
    let best = 0, bestJ = -1;
    for (let j = 0; j < long.length; j++) {
      if (used[j]) continue;
      const v = tokenSim(s, long[j]!);
      if (v > best) { best = v; bestJ = j; if (v === 1) break; }
    }
    if (bestJ >= 0) { used[bestJ] = true; matched++; simSum += best; }
  }
  const score = matched ? (simSum / matched) * ((2 * matched) / (q.length + n.length)) : 0;
  const allShort = matched === short.length;
  const match = allShort && (
    (short.length === 1 && long.length === 1) ||
    (short.length >= 2 && long.length - matched <= 1)
  );
  return { score: Math.round(score * 1e6) / 1e6, match, matched };
}

const EVM = /^0x[0-9a-fA-F]{40}$/;
export function addressKey(s: string): string {
  const t = s.trim();
  return EVM.test(t) ? t.toLowerCase() : t;
}
export function looksLikeAddress(s: string): boolean {
  const t = s.trim();
  return EVM.test(t) || /^(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}$/.test(t) || /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(t) || (/^[1-9A-HJ-NP-Za-km-z]{26,95}$/.test(t) && !/\s/.test(t) && /\d/.test(t) && /[a-z]/.test(t) && /[A-Z]/.test(t));
}

export interface Hit {
  entry: Entry;
  matched_name: string;
  score: number;
  match: boolean;
  weak: boolean;
  by: 'name' | 'address';
}

/** A token index over every listed name, for candidate retrieval. */
export class SanctionsIndex {
  private names: { entry: Entry; text: string; weak: boolean; tokens: string[] }[] = [];
  private byToken = new Map<string, number[]>();
  private byPrefix = new Map<string, Set<string>>();
  private byAddress = new Map<string, Entry[]>();
  private entries: Entry[];

  constructor(entries: Entry[]) {
    this.entries = entries;
    for (const entry of entries) {
      for (const nm of entry.names) {
        const tokens = coreTokens(nm.text);
        if (!tokens.length) continue;
        const idx = this.names.push({ entry, text: nm.text, weak: nm.weak, tokens }) - 1;
        for (const t of new Set(tokens)) {
          let a = this.byToken.get(t);
          if (!a) { a = []; this.byToken.set(t, a); }
          a.push(idx);
          const p = t.slice(0, 2);
          let s = this.byPrefix.get(p);
          if (!s) { s = new Set(); this.byPrefix.set(p, s); }
          s.add(t);
        }
      }
      for (const a of entry.addresses) {
        const k = addressKey(a);
        const list = this.byAddress.get(k) ?? [];
        list.push(entry);
        this.byAddress.set(k, list);
      }
    }
  }

  get size(): number { return this.names.length; }

  entriesOf(list: ListId): Entry[] { return this.entries.filter((e) => e.list === list); }

  /** Every listed name scoring at least `floor`, best first, one per entry. */
  screen(query: string, floor = 0.6): Hit[] {
    if (looksLikeAddress(query)) {
      return (this.byAddress.get(addressKey(query)) ?? []).map((entry) => ({ entry, matched_name: query.trim(), score: 1, match: true, weak: false, by: 'address' as const }));
    }
    const q = coreTokens(query);
    if (!q.length) return [];
    const candidates = new Set<number>();
    for (const t of q) {
      for (const i of this.byToken.get(t) ?? []) candidates.add(i);
      if (t.length >= 4) {
        for (const other of this.byPrefix.get(t.slice(0, 2)) ?? []) {
          if (other !== t && tokenSim(t, other) > 0) for (const i of this.byToken.get(other) ?? []) candidates.add(i);
        }
      }
    }
    const best = new Map<Entry, Hit>();
    for (const i of candidates) {
      const nm = this.names[i]!;
      const s = scoreNames(q, nm.tokens);
      if (s.score < floor && !s.match) continue;
      const hit: Hit = { entry: nm.entry, matched_name: nm.text, score: s.score, match: s.match && !nm.weak, weak: nm.weak, by: 'name' };
      const prev = best.get(nm.entry);
      if (!prev || rank(hit) > rank(prev)) best.set(nm.entry, hit);
    }
    return [...best.values()].sort((a, b) => rank(b) - rank(a) || a.entry.list.localeCompare(b.entry.list) || a.entry.id.localeCompare(b.entry.id));
  }
}

const rank = (h: Hit) => (h.match ? 10 : 0) + h.score;
