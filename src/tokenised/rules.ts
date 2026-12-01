/**
 * The tokenised-asset desk's rules (Ethereum use case #52): how a mark is
 * struck, how a Telegraph answer is reconciled with the chain, which
 * discrepancies are material, and the diligence decision. Pure: no network,
 * no clock (the run passes its date in), so the same inputs give the same memo.
 */
import { agreement, num, type Agreement } from '../treasury/buyer.js';

export type Severity = 'act' | 'watch' | 'uncertain' | 'info';

export interface Finding {
  severity: Severity;
  topic: 'identity' | 'supply' | 'holders' | 'balance' | 'restrictions' | 'control' | 'nav' | 'disclosure' | 'issuer' | 'status' | 'activity' | 'telegraph';
  text: string;
  /** Input ids in the memo (chain reads C, disclosures D, Telegraph answers T) */
  evidence: string[];
}

export interface Mark {
  supplyWhole: number | null;
  navUsd: number | null;
  markUsd: number | null;
  basis: string;
}

/** Ethereum supply times NAV, or no mark when either is missing. Rounded to cents. */
export function strikeMark(supplyWhole: number | null, navUsd: number | null, navBasis: string): Mark {
  if (supplyWhole === null || navUsd === null) return { supplyWhole, navUsd, markUsd: null, basis: `no mark: ${supplyWhole === null ? 'supply unreadable' : navBasis}` };
  return { supplyWhole, navUsd, markUsd: Math.round(supplyWhole * navUsd * 100) / 100, basis: `Ethereum totalSupply at the pinned block × NAV (${navBasis})` };
}

/** "$316.16M", "$1.97B", "659,752,196" -> USD. Null for anything else. */
export function parseUsdFigure(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = raw.replace(/\s+/g, '').match(/^\$?([\d,]+(?:\.\d+)?)([MBK])?$/i);
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ''));
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? '').toUpperCase() as 'K' | 'M' | 'B'] ?? 1;
  return Number.isFinite(n) ? n * mult : null;
}

/** A supply or balance answer against the chain (0.5%: Telegraph reads near the head, the desk at the finalized block). */
export function reconcileNumber(fields: Record<string, unknown> | null, field: string, chainValue: number | null, tolerancePct = 0.5): Agreement {
  return agreement(num(fields, field), chainValue, tolerancePct, 0.000001);
}

export interface RegistryVerdict {
  status: 'confirmed' | 'inactive' | 'different-entity' | 'unanswered';
  legalName: string | null;
  registrationId: string | null;
  jurisdiction: string | null;
  active: boolean | null;
  note: string;
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !['the', 'of', 'ltd', 'limited', 'llc', 'lp', 'inc', 'a', 'and'].includes(w));

/** Does the registry's legal name name the entity asked for? Most of the asked name's words must appear. */
export function sameEntity(asked: string, answered: string | null): boolean {
  if (!answered) return false;
  const a = words(asked);
  const b = new Set(words(answered));
  if (a.length === 0) return false;
  const hit = a.filter((w) => b.has(w)).length;
  return hit / a.length >= 0.6;
}

export function readRegistry(asked: string, fields: Record<string, unknown> | null): RegistryVerdict {
  if (!fields) return { status: 'unanswered', legalName: null, registrationId: null, jurisdiction: null, active: null, note: 'no usable registry answer' };
  const legalName = typeof fields.legal_name === 'string' && fields.legal_name.trim() ? fields.legal_name.trim() : null;
  const raw = fields.active;
  const active = typeof raw === 'boolean' ? raw : typeof raw === 'string' ? (/^(true|yes|active|1)$/i.test(raw.trim()) ? true : /^(false|no|0|inactive|dissolved|struck off|closed)$/i.test(raw.trim()) ? false : null) : null;
  const registrationId = fields.registration_id !== undefined && fields.registration_id !== null && String(fields.registration_id).trim() ? String(fields.registration_id).trim() : null;
  const jurisdiction = typeof fields.jurisdiction === 'string' ? fields.jurisdiction : null;
  if (!sameEntity(asked, legalName)) return { status: 'different-entity', legalName, registrationId, jurisdiction, active, note: legalName ? `the registry answer names "${legalName}", not "${asked}"` : 'the registry answer gives no legal name' };
  if (active === false) return { status: 'inactive', legalName, registrationId, jurisdiction, active, note: `"${legalName}" is reported not active` };
  if (active !== true) return { status: 'unanswered', legalName, registrationId, jurisdiction, active, note: `"${legalName}" found, standing not stated` };
  return { status: 'confirmed', legalName, registrationId, jurisdiction, active, note: `"${legalName}" is registered and active${registrationId ? ` (${registrationId})` : ''}` };
}

/** Words in filings or news an institution must read before relying on the asset. */
const WATCH_WORDS = ['terminat', 'wind down', 'wind-down', 'sunset', 'liquidat', 'enforcement', 'charged', 'lawsuit', 'sued', 'investigation', 'freeze', 'frozen', 'paused', 'exploit', 'hack', 'depeg', 'delist', 'suspend', 'halt', 'redemption gate', 'cease'];

export function watchHits(text: string | null): string[] {
  if (!text) return [];
  const t = text.toLowerCase();
  return WATCH_WORDS.filter((w) => t.includes(w));
}

/** Days from `today` (YYYY-MM-DD) to `date` (YYYY-MM-DD), by calendar date. */
export function daysUntil(today: string, date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export type Decision = 'PROCEED_IF_ELIGIBLE' | 'PROCEED_WITH_CONDITIONS' | 'REVIEW' | 'REDEEM_OR_EXIT' | 'DO_NOT_PROCEED';

export interface DecisionInput {
  paused: boolean | null;
  terminationDays: number | null;
  findings: Finding[];
  mark: Mark;
}

/**
 * The bilateral diligence decision: may an eligible institution hold, accept
 * or keep this token today, and on what conditions?
 *  - paused: DO_NOT_PROCEED (the token cannot move).
 *  - announced termination: REDEEM_OR_EXIT, with the days left.
 *  - any 'act' finding: REVIEW (do not rely on the memo until it is resolved).
 *  - 'uncertain' findings or no mark: PROCEED_WITH_CONDITIONS (each one is a condition).
 *  - otherwise PROCEED_IF_ELIGIBLE: the institution must still pass the issuer's onboarding.
 */
export function decide(d: DecisionInput): { decision: Decision; conditions: string[] } {
  const conditions: string[] = [];
  if (d.paused === true) return { decision: 'DO_NOT_PROCEED', conditions: ['the token is paused at the pinned block: no transfer or redemption on chain'] };
  if (d.terminationDays !== null) {
    return { decision: 'REDEEM_OR_EXIT', conditions: [`the issuer terminates the product in ${d.terminationDays} days: redeem with the issuer or sell before then; do not accept it as new collateral`] };
  }
  const act = d.findings.filter((f) => f.severity === 'act');
  if (act.length) return { decision: 'REVIEW', conditions: act.map((f) => f.text) };
  for (const f of d.findings.filter((x) => x.severity === 'uncertain')) conditions.push(f.text);
  if (d.mark.markUsd === null) conditions.push(`no mark from the chain (${d.mark.basis}): value it from the issuer's statement`);
  return { decision: conditions.length ? 'PROCEED_WITH_CONDITIONS' : 'PROCEED_IF_ELIGIBLE', conditions };
}

/** Compare the Ethereum mark with an issuer's all-chains total: Ethereum alone cannot exceed it. */
export function checkAgainstIssuerTotal(markUsd: number | null, issuerTotalUsd: number | null, label: string, evidence: string[]): Finding | null {
  if (markUsd === null || issuerTotalUsd === null) return null;
  const share = markUsd / issuerTotalUsd;
  if (share > 1.02) return { severity: 'act', topic: 'supply', text: `The Ethereum mark ($${fmtUsd(markUsd)}) is more than the issuer's own all-chains figure (${label}: $${fmtUsd(issuerTotalUsd)}): one of them is wrong.`, evidence };
  return { severity: 'info', topic: 'supply', text: `Ethereum holds ${(share * 100).toFixed(1)}% of the issuer's stated total (${label}: $${fmtUsd(issuerTotalUsd)}).`, evidence };
}

export function fmtUsd(n: number | null): string {
  return n === null ? 'n/a' : n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 0 : 4 });
}
