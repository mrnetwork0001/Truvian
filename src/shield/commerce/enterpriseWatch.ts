/**
 * Continuous enterprise intelligence (Tencent use case #02).
 *
 * A business names the companies it depends on: suppliers, customers,
 * counterparties, competitors. Each cycle the watch buys, from Telegraph's
 * ranked miners, a sanctions screen, the registry record, recent regulatory
 * filings and a news search for each one, compares them with the last cycle,
 * and turns what changed into events. A significant event (newly sanctioned,
 * no longer active in the registry) goes to the decision-investigation desk,
 * which investigates the company and writes the case under fixed rules, in a
 * signed memo the business can act on.
 *
 * Measured on 2026-11-30: sanctions and registry answers were reliable (they
 * flagged Garantex Europe OU and cleared Coinbase), filings answered for one of
 * two companies, and news search timed out or returned unrelated sources, so
 * news only counts when its answer names the company.
 *
 * The rules here are pure, so they can be tested without the network.
 */

export type Role = 'supplier' | 'customer' | 'counterparty' | 'competitor';

export interface WatchedCompany {
  company: string;
  jurisdiction: string;
  role: Role;
}

export const DEFAULT_COMPANIES: WatchedCompany[] = [
  { company: 'Coinbase Global, Inc.', jurisdiction: 'United States', role: 'counterparty' },
  { company: 'Circle Internet Financial, LLC', jurisdiction: 'United States', role: 'supplier' },
  { company: 'Kraken (Payward, Inc.)', jurisdiction: 'United States', role: 'counterparty' },
  { company: 'Garantex Europe OU', jurisdiction: 'Estonia', role: 'counterparty' },
];

/** What one cycle learned about one company. null = that answer did not come back. */
export interface Snapshot {
  company: string;
  jurisdiction: string;
  role: Role;
  sanctioned: boolean | null;
  sanctionMatches: string[];
  /** Set when the screen said "matched" but no matched name shares a word with the company's name */
  sanctionOtherName?: string | null;
  registryActive: boolean | null;
  legalName: string | null;
  /** Set when the registry answered for another entity ("KRAKEN OIL & GAS V LLC" for Kraken, 2 Dec); its status is then not the company's */
  registryOtherName?: string | null;
  filingCount: number | null;
  filings: string[];
  newsMentions: string | null;
  /** Telegraph receipts and signals for the answers, by fact */
  evidence: Record<string, { minerId: string | null; receipt: string | null; signal: string | null; costUsd: number | null; error: string | null }>;
}

export interface WatchEvent {
  company: string;
  severity: 'act' | 'watch';
  kind: 'sanctioned' | 'sanction-near-match' | 'sanction-cleared' | 'registry-inactive' | 'registry-restored' | 'registry-other-name' | 'new-filings' | 'news';
  text: string;
  /** Whether it goes to the investigation desk */
  investigate: boolean;
}

const asBool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : null);
const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : []);
const asNum = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** The words of a company name that identify it ("Coinbase" from "Coinbase Global, Inc."). */
export function nameTokens(company: string): string[] {
  const stop = new Set(['inc', 'llc', 'ltd', 'ou', 'plc', 'gmbh', 'corp', 'corporation', 'company', 'co', 'global', 'group', 'holdings', 'the', 'sa', 'ag', 'bv', 'europe', 'financial', 'internet']);
  return company.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !stop.has(w));
}

/**
 * Whether a registry's legal name is the watched company: it must share an
 * identifying word with the company's name and add none of its own, so
 * "Payward, Inc." and "COINBASE GLOBAL, INC." are the company and
 * "KRAKEN OIL & GAS V LLC" (another entity, returned for Kraken on 2 Dec) is not.
 */
export function sameEntity(company: string, legalName: string): boolean {
  const ours = new Set(nameTokens(company));
  const theirs = nameTokens(legalName);
  return theirs.length > 0 && theirs.every((t) => ours.has(t));
}

/** Build a snapshot from the four answers' fields (null when an answer is missing). Pure. */
export function snapshotFrom(w: WatchedCompany, f: {
  sanctions: Record<string, unknown> | null;
  registry: Record<string, unknown> | null;
  filings: Record<string, unknown> | null;
  news: Record<string, unknown> | null;
}, evidence: Snapshot['evidence']): Snapshot {
  const newsText = typeof f.news?.answer === 'string' ? f.news.answer : typeof f.news?.brief === 'string' ? f.news.brief : null;
  const tokens = nameTokens(w.company);
  // "No matching reports for <query> were found" names the company because it repeats the query: not a mention.
  const nothing = newsText ? /\b(no (dated |matching |relevant )*(reports|results|articles|news|coverage)|not found|were not found|no matches|nothing (was )?found)\b/i.test(newsText) : true;
  const mentions = newsText && !nothing && tokens.some((t) => newsText.toLowerCase().includes(t)) ? newsText.slice(0, 400) : null;
  // A "match" on another name ("KRAKERN LIMITED" for Kraken, 2 Dec) is not the company: it must share an
  // identifying word with the company's name to count. Otherwise it is kept as a near match for a person.
  const matches = asList(f.sanctions?.matches).slice(0, 5);
  const said = f.sanctions ? asBool(f.sanctions.matched) : null;
  const named = matches.filter((m) => { const words = new Set(nameTokens(m)); return tokens.some((t) => words.has(t)); });
  const otherName = said === true && matches.length > 0 && named.length === 0;
  const legal = typeof f.registry?.legal_name === 'string' && f.registry.legal_name.trim() ? f.registry.legal_name.trim() : null;
  // A registry record for another entity says nothing about this company: keep its name for a person, drop its status
  const otherEntity = legal !== null && !sameEntity(w.company, legal);
  return {
    company: w.company,
    jurisdiction: w.jurisdiction,
    role: w.role,
    sanctioned: otherName ? null : said,
    sanctionMatches: otherName ? [] : matches,
    sanctionOtherName: otherName ? matches[0]!.slice(0, 160) : null,
    registryActive: f.registry && !otherEntity ? asBool(f.registry.active) : null,
    legalName: otherEntity ? null : legal,
    registryOtherName: otherEntity ? legal!.slice(0, 160) : null,
    filingCount: f.filings ? asNum(f.filings.filing_count) : null,
    filings: asList(f.filings?.filings).slice(0, 10),
    newsMentions: mentions,
    evidence,
  };
}

/**
 * Events from this cycle against the last. A company seen for the first time
 * raises an event only for a state that already needs action (sanctioned,
 * inactive), so the first cycle is a baseline, not a flood. Pure.
 */
export function events(now: Snapshot[], before: Snapshot[] | null): WatchEvent[] {
  const prev = new Map((before ?? []).map((s) => [s.company, s]));
  const out: WatchEvent[] = [];
  for (const s of now) {
    const p = prev.get(s.company);
    const who = `${s.company} (${s.role}, ${s.jurisdiction})`;
    if (s.sanctioned === true && p?.sanctioned !== true) {
      out.push({ company: s.company, severity: 'act', kind: 'sanctioned', investigate: true,
        text: `${who} ${p ? 'is now' : 'is'} on a sanctions list${s.sanctionMatches[0] ? `: ${s.sanctionMatches[0].slice(0, 160)}` : ''}. Stop payments and new business until a person reviews it.` });
    }
    if (s.sanctionOtherName && p?.sanctionOtherName !== s.sanctionOtherName) {
      out.push({ company: s.company, severity: 'watch', kind: 'sanction-near-match', investigate: false,
        text: `${who}: the sanctions screen matched another name, "${s.sanctionOtherName}". It shares no word with the company's name, so it is not counted as a match; a person should compare them.` });
    }
    if (p?.sanctioned === true && s.sanctioned === false) {
      out.push({ company: s.company, severity: 'watch', kind: 'sanction-cleared', investigate: false, text: `${who} no longer matches a sanctions list. Confirm the delisting before resuming business.` });
    }
    if (s.registryActive === false && p?.registryActive !== false) {
      out.push({ company: s.company, severity: 'act', kind: 'registry-inactive', investigate: true,
        text: `${who} ${p ? 'is no longer' : 'is not'} active in its corporate registry. A contract or payment may go to an entity that cannot perform.` });
    }
    if (p?.registryActive === false && s.registryActive === true) {
      out.push({ company: s.company, severity: 'watch', kind: 'registry-restored', investigate: false, text: `${who} is active in its registry again.` });
    }
    if (s.registryOtherName && p?.registryOtherName !== s.registryOtherName) {
      out.push({ company: s.company, severity: 'watch', kind: 'registry-other-name', investigate: false,
        text: `${who}: the registry answered for another entity, "${s.registryOtherName}", so its status is not counted; a person should look the company up.` });
    }
    if (p && s.filingCount !== null && p.filingCount !== null && s.filingCount > p.filingCount) {
      const fresh = s.filings.filter((x) => !p.filings.includes(x));
      out.push({ company: s.company, severity: 'watch', kind: 'new-filings', investigate: false,
        text: `${who} has ${s.filingCount - p.filingCount} new regulatory filing(s)${fresh.length ? `: ${fresh.slice(0, 3).join(', ')}` : ''}.` });
    }
    if (s.newsMentions && s.newsMentions !== p?.newsMentions) {
      out.push({ company: s.company, severity: 'watch', kind: 'news', investigate: false, text: `News naming ${s.company}: ${s.newsMentions.slice(0, 200)}` });
    }
  }
  return out;
}

/** The brief the investigation desk reads for a company's events in one cycle (one investigation per company). */
export function briefFor(es: WatchEvent[], s: Snapshot): string {
  return `Continuous monitoring flagged one of our ${s.role}s. ${es.map((e) => e.text).join(' ')} We need to decide whether to keep paying, contracting with or onboarding ${s.company}, registered in ${s.jurisdiction}. Investigate the company and recommend whether we proceed.`;
}

export interface CycleReport {
  version: 'truvian-enterprise-watch/1';
  startedAt: string;
  finishedAt: string;
  companies: Snapshot[];
  events: WatchEvent[];
  /** Investigations opened for significant events, with their signed memos */
  investigations: Array<{ company: string; kinds: Array<WatchEvent['kind']>; memoId: string | null; recommendation: string | null; url: string | null; error: string | null }>;
  comparedWith: string | null;
  cost: { answers: number; answered: number; telegraphUsd: number };
}
