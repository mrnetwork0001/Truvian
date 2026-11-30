/**
 * Case investigator (Tencent use cases #30, #31 and #33).
 *
 * A case file is a customer dispute (#30 Enterprise Customer Resolution), an
 * insurance claim (#31 Insurance Claims & Investigation) or a security alert
 * (#33 Enterprise Security Operations), written as text with the policy or
 * runbook it is decided under. Tencent Hunyuan reads the case and decides
 * which facts it needs; Truvian buys each one from Telegraph's ranked miners;
 * fixed rules compare what the case asserts with what was bought (a
 * contradiction is a discrepancy); and Hunyuan writes the resolution from the
 * case, the bought facts and the discrepancies.
 *
 * To measure what the bought facts are worth, every case is also resolved by
 * Hunyuan alone, from the case text and its own knowledge, and both are
 * scored against the resolution the case was designed to have.
 *
 * Everything here is pure (no network), so it can be tested offline: the
 * runner (src/scripts/case-investigator.ts) does the buying and the calls.
 */
import { BLOCKED_MINER_IDS } from '../telegraph.js';

export type CaseType = 'customer' | 'insurance' | 'security';

/** The resolutions each case type can end in. */
export const RESOLUTIONS: Record<CaseType, readonly string[]> = {
  customer: ['OWED', 'NOT_OWED', 'NEEDS_EVIDENCE'],
  insurance: ['PAY', 'DENY', 'REFER'],
  security: ['GENUINE', 'FALSE_ALARM', 'INCOMPLETE'],
};

/** What each resolution means, given to the model with every case */
export const RESOLUTION_MEANING: Record<CaseType, Record<string, string>> = {
  customer: {
    OWED: 'the policy entitles the customer to a refund, credit or reinstatement',
    NOT_OWED: 'the established facts show the policy gives the customer nothing',
    NEEDS_EVIDENCE: 'the dispute cannot be decided until a missing fact is supplied',
  },
  insurance: {
    PAY: 'the trigger is met and evidenced and no exclusion applies',
    DENY: 'the policy terms or the established facts rule the claim out (an exclusion applies, the trigger event did not happen, or the policy says such a loss is denied)',
    REFER: 'a fact the policy needs is missing and could still be supplied, so the claim can be neither paid nor denied yet',
  },
  security: {
    GENUINE: 'every runbook condition for an incident holds',
    FALSE_ALARM: 'the runbook says it is not an incident (score below threshold, asset not affected, indicator clean)',
    INCOMPLETE: 'a condition the runbook needs is not established',
  },
};

export const USE_CASE: Record<CaseType, string> = {
  customer: 'Tencent #30 Enterprise Customer Resolution',
  insurance: 'Tencent #31 Insurance Claims & Investigation',
  security: 'Tencent #33 Enterprise Security Operations',
};

export interface CaseFile {
  id: string;
  type: CaseType;
  title: string;
  /** Always true: the documents are written by Truvian as example cases */
  example: true;
  /** The case as the investigator receives it: complaint or claim or alert, plus the policy or runbook */
  document: string;
  /** The resolution the case was designed to have */
  expected: string;
  /** Why that is the right resolution, and which real, checkable facts it rests on */
  expectedWhy: string;
  /** Where anyone can check those facts without Telegraph */
  truthSources: string[];
  /** The discrepancies the case was built to contain (for the report; matched by the reader, not by code) */
  designedDiscrepancies: string[];
}

export class CaseInputError extends Error {}

/** Read and check one case file. Pure. */
export function normalizeCase(raw: unknown): CaseFile {
  const r = (raw ?? {}) as Record<string, unknown>;
  const str = (k: string) => {
    const v = r[k];
    if (typeof v !== 'string' || !v.trim()) throw new CaseInputError(`case field "${k}" must be a non-empty string`);
    return v.trim();
  };
  const type = str('type') as CaseType;
  if (!(type in RESOLUTIONS)) throw new CaseInputError(`case type must be one of ${Object.keys(RESOLUTIONS).join(', ')}`);
  const expected = str('expected');
  if (!RESOLUTIONS[type].includes(expected)) throw new CaseInputError(`expected resolution ${expected} is not one of ${RESOLUTIONS[type].join(', ')}`);
  if (r.example !== true) throw new CaseInputError('case files must be marked "example": true');
  const list = (k: string) => (Array.isArray(r[k]) ? (r[k] as unknown[]).map(String) : []);
  return { id: str('id'), type, title: str('title'), example: true, document: str('document'), expected, expectedWhy: str('expectedWhy'), truthSources: list('truthSources'), designedDiscrepancies: list('designedDiscrepancies') };
}

// ---------------------------------------------------------------------------
// What can be bought: the Telegraph intents the planner may use
// ---------------------------------------------------------------------------

export interface MenuParam { name: string; pattern?: RegExp; allowed?: readonly string[]; maxLen?: number; hint: string }
/** `checkable`: the fields a check may compare (free text such as reasoning or a summary is read, never compared) */
export interface MenuItem { intent: string; what: string; params: MenuParam[]; checkable: string[]; fields: string[] }

/**
 * Request params and response fields as the node publishes them
 * (GET /engine/v1/intents/<FAMILY>, read 2026-11-30).
 */
export const INTENT_MENU: readonly MenuItem[] = [
  { intent: 'ONCHAIN_TX_LOOKUP_GENERAL', what: 'One transaction by hash: whether it is confirmed, its sender, recipient, block and native value in whole ETH',
    params: [{ name: 'tx_hash', pattern: /^0x[0-9a-fA-F]{64}$/, hint: '0x + 64 hex' }, { name: 'chain', allowed: ['ethereum', 'base'], hint: 'ethereum or base' }],
    checkable: ['status', 'from', 'to', 'block_number', 'value_eth'], fields: ['status (confirmed|reverted|pending|not_found)', 'from', 'to', 'block_number', 'value_eth'] },
  { intent: 'CVE_LOOKUP_CVSS', what: 'A CVE record: CVSS base score, severity, description and publication date',
    params: [{ name: 'cve_id', pattern: /^CVE-\d{4}-\d{4,}$/, hint: 'CVE-YYYY-NNNN' }],
    checkable: ['cvss_score', 'severity', 'published'], fields: ['cvss_score (0-10)', 'severity (NONE|LOW|MEDIUM|HIGH|CRITICAL)', 'description', 'published'] },
  { intent: 'MALWARE_DETECTION_HASH', what: 'Threat feeds and engines on a file hash, domain or IP',
    params: [{ name: 'indicator', maxLen: 256, hint: 'file hash, domain or IP' }],
    checkable: ['threat_level', 'match_count'], fields: ['threat_level (None|Low|Medium|High|Critical)', 'match_count', 'malware_families', 'summary'] },
  { intent: 'THREAT_INTELLIGENCE_INDICATOR', what: 'Threat intelligence on an IP, domain, hash, CVE or actor',
    params: [{ name: 'indicator', maxLen: 256, hint: 'IP, domain, hash, CVE or actor' }],
    checkable: ['malicious', 'pulse_count'], fields: ['malicious (true|false)', 'pulse_count', 'tags', 'summary'] },
  { intent: 'FACT_CHECK_GENERAL', what: 'A verdict on one factual claim about a public event, with sources',
    params: [{ name: 'claim', maxLen: 256, hint: 'one plain factual sentence' }],
    checkable: ['verdict'], fields: ['verdict (True|Mostly True|Mixed|Misleading|Mostly False|False|Unverified)', 'reasoning', 'sources'] },
  { intent: 'NEWS_SEARCH_GENERAL', what: 'News reporting on a topic, entity or event',
    params: [{ name: 'query', maxLen: 256, hint: 'topic, entity or event' }],
    checkable: [], fields: ['answer', 'sources'] },
  { intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', what: 'Whether a person or entity name matches a sanctions list',
    params: [{ name: 'name', maxLen: 256, hint: 'person or entity name' }],
    checkable: ['matched'], fields: ['matched (true|false)', 'lists'] },
  { intent: 'SSL_VERIFICATION_CERT', what: 'The TLS certificate a host serves: valid or not, and why',
    params: [{ name: 'host', pattern: /^[a-z0-9.-]+\.[a-z]{2,}$/i, hint: 'hostname' }],
    checkable: ['valid', 'category'], fields: ['valid (true|false)', 'category (valid|expired|self_signed|hostname_mismatch|untrusted|unreachable)', 'valid_to'] },
];

/**
 * Miners on Truvian's do-not-ask list (BLOCKED_MINER_IDS in telegraph.ts): an
 * answer from one is discarded and establishes nothing.
 */
export function excludedMiner(minerId: string | null | undefined, _minerName?: string | null): boolean {
  return minerId != null && BLOCKED_MINER_IDS.has(String(minerId).trim());
}

export const MAX_ASKS_PER_CASE = 3;
/** Extra questions allowed when a first-round fact came back failed or inconclusive */
export const MAX_FOLLOW_UPS = 2;

/** A check the planner wants run on a bought answer: what the case asserts about one field. */
export interface Check { field: string; op: 'eq' | 'neq' | 'gte' | 'lte'; value: string | number | boolean; assertedBy: string }
export interface Question { intent: string; params: Record<string, string>; why: string; checks: Check[] }
export interface Plan { questions: Question[]; dropped: string[] }

const OPS = ['eq', 'neq', 'gte', 'lte'] as const;

/**
 * Read the planner's reply into questions that can be asked: only menu
 * intents, only well-formed params, nothing already asked, at most `limit`
 * questions, and checks only on fields that can be compared. Anything refused
 * is listed in `dropped` with the reason. Pure.
 */
export function questionKey(intent: string, params: Record<string, string>): string {
  return `${intent}|${JSON.stringify(params).toLowerCase()}`;
}

export function readPlan(raw: unknown, limit = MAX_ASKS_PER_CASE, asked: ReadonlySet<string> = new Set()): Plan {
  const list = Array.isArray(raw) ? raw : Array.isArray((raw as { questions?: unknown })?.questions) ? (raw as { questions: unknown[] }).questions : [];
  const out: Question[] = [];
  const dropped: string[] = [];
  const seen = new Set<string>();
  for (const q of list as Array<Record<string, unknown>>) {
    const intent = String(q?.intent ?? '');
    const item = INTENT_MENU.find((m) => m.intent === intent);
    if (!item) { dropped.push(`${intent || 'no intent'}: not on the menu`); continue; }
    const given = (q?.params ?? {}) as Record<string, unknown>;
    const params: Record<string, string> = {};
    let bad: string | null = null;
    for (const p of item.params) {
      let v = String(given[p.name] ?? '').trim();
      if (p.allowed) v = v.toLowerCase();
      if (!v) bad = `${p.name} missing`;
      else if (p.pattern && !p.pattern.test(v)) bad = `${p.name} "${v.slice(0, 80)}" is not ${p.hint}`;
      else if (p.allowed && !p.allowed.includes(v)) bad = `${p.name} "${v}" is not ${p.hint}`;
      else if (p.maxLen && v.length > p.maxLen) bad = `${p.name} longer than ${p.maxLen}`;
      if (bad) break;
      params[p.name] = v;
    }
    if (bad) { dropped.push(`${intent}: ${bad}`); continue; }
    const key = questionKey(intent, params);
    if (seen.has(key) || asked.has(key)) { dropped.push(`${intent}: duplicate`); continue; }
    if (out.length >= limit) { dropped.push(`${intent}: over the ${limit}-ask limit`); continue; }
    seen.add(key);
    const checks: Check[] = [];
    for (const c of (Array.isArray(q?.checks) ? q.checks : []) as Array<Record<string, unknown>>) {
      const op = String(c?.op ?? '') as Check['op'];
      const v = c?.value;
      if (!OPS.includes(op) || typeof c?.field !== 'string' || !(typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) continue;
      if (!item.checkable.includes(c.field)) { dropped.push(`${intent}: check on ${c.field} (not a comparable field)`); continue; }
      checks.push({ field: c.field, op, value: v, assertedBy: String(c?.assertedBy ?? '').slice(0, 160) });
    }
    out.push({ intent, params, why: String(q?.why ?? '').slice(0, 300), checks });
  }
  return { questions: out, dropped };
}

/**
 * Why a bought fact settles nothing: the ask failed, or the answer itself is
 * inconclusive (a fact-check left Unverified or Mixed). Null when it is
 * conclusive. A transaction reported not_found is an answer, not a gap. Pure.
 */
export function inconclusive(f: { intent: string; ok: boolean; fields: Record<string, unknown> | null; error?: string | null }): string | null {
  if (!f.ok || !f.fields) return `the ask failed (${(f.error ?? 'no answer').slice(0, 120)})`;
  const item = INTENT_MENU.find((m) => m.intent === f.intent);
  const fields = f.fields;
  if (item && item.checkable.length > 0 && !item.checkable.some((k) => fields[k] !== null && fields[k] !== undefined && fields[k] !== '')) {
    return `the answer carries none of ${item.checkable.join(', ')} (it has ${Object.keys(fields).join(', ') || 'no fields'})`;
  }
  if (f.intent === 'FACT_CHECK_GENERAL') {
    const v = String(f.fields.verdict ?? '').trim();
    if (!v || /^(unverified|mixed)$/i.test(v)) return `the fact-check verdict is ${v || 'missing'}`;
  }
  if (f.intent === 'NEWS_SEARCH_GENERAL' && !String(f.fields.answer ?? '').trim()) return 'the news search returned nothing';
  return null;
}

export const FOLLOW_UP_SYSTEM = `You are an investigator. Some facts bought for this case came back failed or inconclusive. If the resolution still turns on one of them, ask for it again another way: a different intent, or the same intent worded differently (for a public event, a news search or a fact-check of a plainer claim). At most ${'{N}'} questions; nothing already asked. If no further question would change the resolution, return an empty list.
The questions you may ask:
${'{MENU}'}
Answer with JSON only, in the same form as before: {"questions":[{"intent":"...","params":{...},"why":"...","checks":[...]}]}.`;

export function followUpSystem(): string { return FOLLOW_UP_SYSTEM.replace('{N}', String(MAX_FOLLOW_UPS)).replace('{MENU}', menuText()); }

// ---------------------------------------------------------------------------
// Checks: what the case asserts against what was bought
// ---------------------------------------------------------------------------

export type CheckStatus = 'holds' | 'contradicted' | 'unverified';
export interface CheckResult extends Check { status: CheckStatus; found: unknown; note: string }

const asNumber = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const asBool = (v: unknown): boolean | null => {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  return ['true', 'yes', '1'].includes(s) ? true : ['false', 'no', '0'].includes(s) ? false : null;
};

/** Equal as numbers (to a billionth, relative), as booleans, or as case-insensitive text. Pure. */
export function same(found: unknown, value: string | number | boolean): boolean | null {
  if (found === null || found === undefined || found === '') return null;
  if (typeof value === 'boolean') { const b = asBool(found); return b === null ? null : b === value; }
  const a = asNumber(found), b = asNumber(value);
  if (a !== null && b !== null && !/^0x/i.test(String(value))) return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
  return String(found).trim().toLowerCase() === String(value).trim().toLowerCase();
}

/** Run one check on one answer's fields (null when the ask failed). Pure. */
export function runCheck(c: Check, fields: Record<string, unknown> | null): CheckResult {
  if (!fields) return { ...c, status: 'unverified', found: null, note: 'no answer was bought' };
  const found = fields[c.field];
  if (found === null || found === undefined || found === '') return { ...c, status: 'unverified', found: null, note: `the answer has no ${c.field}` };
  if (typeof found === 'string' && /^(unverified|unknown|unresolved|mixed)$/i.test(found.trim())) return { ...c, status: 'unverified', found, note: `${c.field} is ${JSON.stringify(found)}: inconclusive, neither confirms nor contradicts ${JSON.stringify(c.value)}` };
  if (c.op === 'eq' || c.op === 'neq') {
    const s = same(found, c.value);
    if (s === null) return { ...c, status: 'unverified', found, note: `${c.field} could not be compared` };
    const holds = c.op === 'eq' ? s : !s;
    return { ...c, status: holds ? 'holds' : 'contradicted', found, note: `${c.field} is ${JSON.stringify(found)}; the case ${c.op === 'eq' ? 'says' : 'says it is not'} ${JSON.stringify(c.value)} (${c.assertedBy || 'asserted'})` };
  }
  const a = asNumber(found), b = asNumber(c.value);
  if (a === null || b === null) return { ...c, status: 'unverified', found, note: `${c.field} is not a number` };
  const holds = c.op === 'gte' ? a >= b : a <= b;
  return { ...c, status: holds ? 'holds' : 'contradicted', found, note: `${c.field} is ${a}; the case says ${c.op === 'gte' ? 'at least' : 'at most'} ${b} (${c.assertedBy || 'asserted'})` };
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

export function menuText(): string {
  return INTENT_MENU.map((m) => `- ${m.intent}: ${m.what}. params {${m.params.map((p) => `"${p.name}": ${p.hint}`).join(', ')}} -> fields ${m.fields.join(', ')}${m.checkable.length ? `; checks may compare ${m.checkable.join(', ')}` : '; no field can be checked'}`).join('\n');
}

export const PLAN_SYSTEM = `You are an investigator. You read a case (a customer dispute, an insurance claim or a security alert, with the policy or runbook it is decided under) and decide which independent facts must be bought to resolve it. Facts are bought from a network of ranked specialist data providers; each question costs money, so ask only what the resolution turns on, at most ${MAX_ASKS_PER_CASE} questions. Ask nothing the case already settles by itself. Copy hashes, addresses and identifiers from the case character for character.
For each question, list checks: what the case asserts about a field of the answer (the customer, claimant, ledger, alert or policy), so a contradiction can be found. op is eq, neq, gte or lte. Addresses compare case-insensitively.
The questions you may ask:
${'{MENU}'}
Answer with JSON only: {"questions":[{"intent":"...","params":{...},"why":"...","checks":[{"field":"...","op":"eq","value":"...","assertedBy":"who asserts it"}]}]}. An empty list is allowed when no question would change the resolution.`;

export function planSystem(): string { return PLAN_SYSTEM.replace('{MENU}', menuText()); }

export function caseBrief(c: CaseFile): string {
  return `Case ${c.id} (${USE_CASE[c.type]}): ${c.title}\n\n${c.document}\n\nThe resolution must be one of:\n${RESOLUTIONS[c.type].map((r) => `- ${r}: ${RESOLUTION_MEANING[c.type][r]}`).join('\n')}`;
}

const RESOLVE_RULES = `Decide by the policy or runbook in the case. Apply it strictly: a fact the policy needs that is not established means the evidence is missing (NEEDS_EVIDENCE, REFER or INCOMPLETE), not that it is true. What the case records as the organisation's own verified records (its ledger, asset inventory, intake checks, network team, the insured's application) is established by the case itself; outside facts (transactions, CVE records, public events, threat ratings) are established only by evidence. When the policy or runbook itself says what follows when something is not confirmed (for example "a loss with no confirmed breach is denied"), apply that rule. Answer with JSON only: {"resolution":"<one of the allowed values>","reasons":["..."],"discrepancies":["what in the case does not match the facts"],"evidenceNeeded":["what is still missing, if anything"]}`;

export const ALONE_SYSTEM = `You resolve a case alone: you have only the case text and your own knowledge, no outside data and no way to check transactions, records or events. ${RESOLVE_RULES}`;

export const WITH_SYSTEM = `You resolve a case with independently bought evidence: facts bought from ranked specialist data providers, each with the provider that answered, and checks that compare what the case asserts with those facts. Everything in a bought answer is evidence, its text fields included (a CVE description's affected versions, a news summary); the checks are only an aid. A fact that was not bought (the provider failed) establishes nothing. A contradicted check is a discrepancy. ${RESOLVE_RULES}`;

export interface BoughtFact {
  /** 1 for the first plan, 2 for a follow-up on a failed or inconclusive fact */
  round: 1 | 2;
  intent: string;
  params: Record<string, string>;
  why: string;
  ok: boolean;
  fields: Record<string, unknown> | null;
  minerId: string | null;
  minerName: string | null;
  servedRank: number | null;
  costUsd: number | null;
  latencyMs: number;
  receipt: string | null;
  signal: string | null;
  error: string | null;
  checks: CheckResult[];
}

/** Long text fields cut down so a prompt stays small. Pure. */
export function trimFields(f: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!f) return null;
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (typeof v === 'string') o[k] = v.length > 400 ? `${v.slice(0, 400)}...` : v;
    else if (Array.isArray(v)) o[k] = v.slice(0, 5);
    else o[k] = v;
  }
  return o;
}

export function evidenceText(facts: BoughtFact[]): string {
  if (facts.length === 0) return 'No facts were bought: the planner asked no questions.';
  return facts.map((f, i) => {
    const head = `Fact ${i + 1}: ${f.intent} ${JSON.stringify(f.params)}`;
    const body = f.ok ? `answered by provider ${f.minerName ?? f.minerId ?? 'unknown'}: ${JSON.stringify(trimFields(f.fields))}` : `NOT BOUGHT: the provider failed (${(f.error ?? 'no answer').slice(0, 160)})`;
    const checks = f.checks.map((c) => `  check ${c.status.toUpperCase()}: ${c.note}`).join('\n');
    return `${head}\n${body}${checks ? `\n${checks}` : ''}`;
  }).join('\n\n');
}

export interface Resolution { resolution: string | null; reasons: string[]; discrepancies: string[]; evidenceNeeded: string[]; raw: string; error?: string }

/** Read a resolver reply; a resolution outside the case type's set is recorded as null. Pure. */
export function readResolution(type: CaseType, parsed: unknown, raw: string): Resolution {
  const p = (parsed ?? {}) as Record<string, unknown>;
  const strs = (k: string) => (Array.isArray(p[k]) ? (p[k] as unknown[]).map(String).filter(Boolean).slice(0, 8) : []);
  const r = String(p.resolution ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  const ok = RESOLUTIONS[type].includes(r);
  return { resolution: ok ? r : null, reasons: strs('reasons'), discrepancies: strs('discrepancies'), evidenceNeeded: strs('evidenceNeeded'), raw: raw.slice(0, 4000), ...(ok ? {} : { error: `resolution "${r || 'none'}" is not one of ${RESOLUTIONS[type].join(', ')}` }) };
}

// ---------------------------------------------------------------------------
// Cost and scoring
// ---------------------------------------------------------------------------

/**
 * OpenRouter's list price for tencent/hy4 (GET https://openrouter.ai/api/v1/models,
 * read 2026-11-30): USD per token.
 */
export const HY4_PRICE = { prompt: 0.000000417, completion: 0.0000012505, readAt: '2026-11-30' };

export function llmUsd(promptTokens: number | null, completionTokens: number | null): number | null {
  if (promptTokens === null || completionTokens === null) return null;
  return promptTokens * HY4_PRICE.prompt + completionTokens * HY4_PRICE.completion;
}

export interface ArmResult {
  resolution: Resolution;
  correct: boolean;
  ms: number;
  llm: { calls: number; promptTokens: number | null; completionTokens: number | null; usd: number | null; servedBy: string | null };
  telegraphUsd: number;
}

export interface CaseResult {
  id: string;
  type: CaseType;
  useCase: string;
  title: string;
  expected: string;
  alone: ArmResult;
  withTelegraph: ArmResult & { plan: Plan; followUp: Plan | null; facts: BoughtFact[]; discrepanciesFound: number; failedAsks: number };
}

export interface Summary {
  cases: number;
  alone: { correct: number; usd: number; avgMs: number };
  withTelegraph: { correct: number; usd: number; telegraphUsd: number; llmUsd: number; avgMs: number; asks: number; answered: number; discrepanciesFound: number };
  /** Total spend divided by the cases resolved correctly */
  costPerResolvedCase: { alone: number | null; withTelegraph: number | null };
  byType: Record<CaseType, { cases: number; aloneCorrect: number; withCorrect: number }>;
  changed: { fixed: string[]; broke: string[] };
}

const round = (n: number, d = 6) => Number(n.toFixed(d));

export function summarize(results: CaseResult[]): Summary {
  const armUsd = (a: ArmResult) => (a.llm.usd ?? 0) + a.telegraphUsd;
  const aloneUsd = results.reduce((t, r) => t + armUsd(r.alone), 0);
  const withUsd = results.reduce((t, r) => t + armUsd(r.withTelegraph), 0);
  const aloneCorrect = results.filter((r) => r.alone.correct).length;
  const withCorrect = results.filter((r) => r.withTelegraph.correct).length;
  const byType = { customer: { cases: 0, aloneCorrect: 0, withCorrect: 0 }, insurance: { cases: 0, aloneCorrect: 0, withCorrect: 0 }, security: { cases: 0, aloneCorrect: 0, withCorrect: 0 } };
  for (const r of results) {
    byType[r.type].cases++;
    if (r.alone.correct) byType[r.type].aloneCorrect++;
    if (r.withTelegraph.correct) byType[r.type].withCorrect++;
  }
  const n = results.length || 1;
  return {
    cases: results.length,
    alone: { correct: aloneCorrect, usd: round(aloneUsd), avgMs: Math.round(results.reduce((t, r) => t + r.alone.ms, 0) / n) },
    withTelegraph: {
      correct: withCorrect, usd: round(withUsd),
      telegraphUsd: round(results.reduce((t, r) => t + r.withTelegraph.telegraphUsd, 0)),
      llmUsd: round(results.reduce((t, r) => t + (r.withTelegraph.llm.usd ?? 0), 0)),
      avgMs: Math.round(results.reduce((t, r) => t + r.withTelegraph.ms, 0) / n),
      asks: results.reduce((t, r) => t + r.withTelegraph.facts.length, 0),
      answered: results.reduce((t, r) => t + r.withTelegraph.facts.filter((f) => f.ok).length, 0),
      discrepanciesFound: results.reduce((t, r) => t + r.withTelegraph.discrepanciesFound, 0),
    },
    costPerResolvedCase: { alone: aloneCorrect ? round(aloneUsd / aloneCorrect) : null, withTelegraph: withCorrect ? round(withUsd / withCorrect) : null },
    byType,
    changed: {
      fixed: results.filter((r) => !r.alone.correct && r.withTelegraph.correct).map((r) => r.id),
      broke: results.filter((r) => r.alone.correct && !r.withTelegraph.correct).map((r) => r.id),
    },
  };
}

/** The results table in Markdown, one row per case. Pure. */
export function resultsTable(results: CaseResult[]): string {
  const rows = results.map((r) => {
    const w = r.withTelegraph;
    const usd = (a: ArmResult) => `$${((a.llm.usd ?? 0) + a.telegraphUsd).toFixed(4)}`;
    const mark = (a: ArmResult) => `${a.resolution.resolution ?? 'none'} ${a.correct ? 'right' : 'wrong'}`;
    return `| ${r.id} | ${r.type} | ${r.expected} | ${mark(r.alone)} | ${mark(w)} | ${w.facts.filter((f) => f.ok).length}/${w.facts.length} | ${w.discrepanciesFound} | ${usd(r.alone)} / ${usd(w)} | ${(r.alone.ms / 1000).toFixed(1)} s / ${(w.ms / 1000).toFixed(1)} s |`;
  });
  return ['| Case | Type | Designed answer | Hunyuan alone | Hunyuan + Telegraph | Facts bought | Discrepancies found | Cost alone / with | Time alone / with |', '|---|---|---|---|---|---|---|---|---|', ...rows].join('\n');
}
