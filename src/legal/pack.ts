/**
 * Mission 04 (Legal): the five-jurisdiction diligence pack.
 *
 * For each entity of a counterparty group, the pack holds what was bought
 * from Telegraph (registry record, sanctions screen, regulatory filings, news;
 * each with its signal hash, escrow receipt and cost) next to what Truvian
 * fetched itself from the primary sources (GLEIF, Companies House, SEC EDGAR,
 * ESMA's MiCA register, four official sanctions lists, and every URL a
 * Telegraph answer cites), each with custody: URL, fetch time, SHA-256.
 *
 * Fixed rules compare the two and write findings. A finding that two
 * independent sources agree on is a verified item; one they disagree on is
 * reported with both values, never averaged or dropped. The agent model only
 * writes the reviewer's summary from the findings; it decides nothing.
 *
 * Everything here is pure: the runner (src/scripts/legal-pack.ts) buys and
 * fetches, then calls these functions, hashes the pack and signs the digest.
 */
import type { TypedAnswer, PaymentReceipt } from '../shield/telegraph.js';
import type { Purchase } from '../shield/preflight.js';
import { countryOf, registryJudge, sanctionsJudge } from '../shield/settlement.js';
import { memoDigest } from '../shield/memo.js';
import type { CitationCheck, CaspRow, CompaniesHouseProfile, CompaniesHouseSearch, EdgarProfile, GleifRecord } from './sources.js';
import { core, type ListScreen } from './sanctionsLists.js';
import type { Custody } from './custody.js';
import { JURISDICTIONS, type JurisdictionContext, type SanctionsListId } from './jurisdictions.js';

// ---------------------------------------------------------------------------
// Input: the subject group and the test cases
// ---------------------------------------------------------------------------

export interface PackEntity {
  /** Short key, e.g. "us" */
  key: string;
  legalName: string;
  /** GLEIF jurisdiction code: US-DE, GB, IE, SG, AE-AZ */
  jurisdiction: string;
  lei: string;
  registrationId: string;
  role: string;
  /** Extra identifiers a primary source is read by */
  companiesHouseNumber?: string;
  secCik?: string;
}

export type TestKind = 'unregistered' | 'namesake' | 'sanctions-false-positive' | 'jurisdiction-mismatch';

export interface PackTest {
  id: string;
  kind: TestKind;
  /** Always true: test inputs are chosen by Truvian to exercise a failure mode */
  example: true;
  name: string;
  jurisdiction: string;
  /** What a correct pipeline should conclude, and why */
  expect: string;
  /** For namesake and jurisdiction tests: the entity the input really refers to */
  refersTo?: string;
}

export interface Subject {
  id: string;
  group: string;
  brand: string;
  /** The customer and the decision the pack serves */
  customer: string;
  purpose: string;
  entities: PackEntity[];
  tests: PackTest[];
  /** Where the entity list came from */
  identitySource: string;
}

export class SubjectError extends Error {}

export function normalizeSubject(raw: unknown): Subject {
  const s = (raw ?? {}) as Record<string, any>;
  const str = (v: unknown, what: string) => {
    if (typeof v !== 'string' || !v.trim()) throw new SubjectError(`${what} must be a non-empty string`);
    return v.trim();
  };
  const entities = (Array.isArray(s.entities) ? s.entities : []).map((e: any, i: number): PackEntity => {
    const j = str(e?.jurisdiction, `entity ${i + 1} jurisdiction`);
    if (!JURISDICTIONS[j]) throw new SubjectError(`entity ${i + 1}: jurisdiction ${j} has no context (one of ${Object.keys(JURISDICTIONS).join(', ')})`);
    const lei = str(e?.lei, `entity ${i + 1} lei`);
    if (!/^[A-Z0-9]{20}$/.test(lei)) throw new SubjectError(`entity ${i + 1}: lei must be 20 letters and digits`);
    const out: PackEntity = { key: str(e?.key, `entity ${i + 1} key`), legalName: str(e?.legalName, `entity ${i + 1} legalName`), jurisdiction: j, lei, registrationId: str(e?.registrationId, `entity ${i + 1} registrationId`), role: str(e?.role, `entity ${i + 1} role`) };
    if (typeof e?.companiesHouseNumber === 'string') out.companiesHouseNumber = e.companiesHouseNumber;
    if (typeof e?.secCik === 'string') out.secCik = e.secCik;
    return out;
  });
  if (entities.length < 1 || entities.length > 8) throw new SubjectError('a pack covers 1 to 8 entities');
  if (new Set(entities.map((e: PackEntity) => e.key)).size !== entities.length) throw new SubjectError('entity keys must be unique');
  const kinds: TestKind[] = ['unregistered', 'namesake', 'sanctions-false-positive', 'jurisdiction-mismatch'];
  const tests = (Array.isArray(s.tests) ? s.tests : []).map((t: any, i: number): PackTest => {
    if (t?.example !== true) throw new SubjectError(`test ${i + 1} must be marked "example": true`);
    if (!kinds.includes(t?.kind)) throw new SubjectError(`test ${i + 1}: kind must be one of ${kinds.join(', ')}`);
    const out: PackTest = { id: str(t?.id, `test ${i + 1} id`), kind: t.kind, example: true, name: str(t?.name, `test ${i + 1} name`), jurisdiction: str(t?.jurisdiction, `test ${i + 1} jurisdiction`), expect: str(t?.expect, `test ${i + 1} expect`) };
    if (typeof t?.refersTo === 'string') out.refersTo = t.refersTo;
    return out;
  });
  return { id: str(s.id, 'id'), group: str(s.group, 'group'), brand: str(s.brand, 'brand'), customer: str(s.customer, 'customer'), purpose: str(s.purpose, 'purpose'), entities, tests, identitySource: str(s.identitySource, 'identitySource') };
}

// ---------------------------------------------------------------------------
// Evidence
// ---------------------------------------------------------------------------

export type BoughtKey = 'registry' | 'sanctions' | 'filings' | 'news';

/** One answer bought from Telegraph, as it was returned and billed. */
export interface Bought {
  /** Evidence reference used by findings, e.g. tg:us:registry */
  ref: string;
  /** Entity key or test id */
  about: string;
  key: BoughtKey;
  intent: string;
  params: Record<string, unknown>;
  question: string;
  ok: boolean;
  fields: Record<string, unknown> | null;
  fieldStatus: Record<string, string>;
  minerId: string | null;
  minerName: string | null;
  costUsd: number;
  signalHash: string | null;
  /** Where anyone can read the signal back */
  signalUrl: string | null;
  receipt: PaymentReceipt | null;
  servedRank: number | null;
  latencyMs: number;
  boughtAt: string;
  error: string | null;
  /** Digest of the earlier pack version this answer was bought for, when it is reused instead of bought again */
  reusedFrom?: string;
}

export const SIGNAL_BASE = 'https://devnode.telegraphprotocol.com/engine/v1/signal/';

export function boughtFrom(ref: string, about: string, key: BoughtKey, question: string, a: TypedAnswer, boughtAt: string): Bought {
  return {
    ref, about, key, intent: a.intent, params: a.params, question, ok: a.ok, fields: a.fields, fieldStatus: a.fieldStatus,
    minerId: a.minerId ?? null, minerName: a.minerName ?? null, costUsd: a.costUsd ?? 0, signalHash: a.signalHash ?? null,
    signalUrl: a.signalHash ? `${SIGNAL_BASE}${a.signalHash}` : null, receipt: a.receipt ?? null, servedRank: a.servedRank ?? null,
    latencyMs: a.latencyMs, boughtAt, error: a.ok ? null : (a.error ?? 'no answer'),
  };
}

/** The shape the Shield desks' registry and sanctions judges read. */
function asPurchase(b: Bought): Purchase {
  return { key: b.key === 'registry' ? 'registry' : 'sanctions', intent: b.intent, params: b.params, ok: b.ok, fields: b.fields, fieldStatus: b.fieldStatus, costUsd: b.costUsd, latencyMs: b.latencyMs, reused: false, boughtAt: b.boughtAt, ...(b.error ? { error: b.error } : {}) };
}

export interface EntityEvidence {
  entity: PackEntity;
  gleif: GleifRecord | null;
  registry: Bought | null;
  sanctions: Bought | null;
  filings: Bought | null;
  news: Bought | null;
  companiesHouse: CompaniesHouseProfile | null;
  edgar: EdgarProfile | null;
  /** ESMA MiCA register rows for this entity's LEI (null when the register was not read for it) */
  mica: CaspRow[] | null;
  /** The entity's name screened against each official list Truvian fetched */
  screens: ListScreen[];
  citations: Array<CitationCheck & { from: 'filings' | 'news' }>;
}

// ---------------------------------------------------------------------------
// Findings
// ---------------------------------------------------------------------------

export type Severity = 'block' | 'review' | 'info' | 'pass';

export interface PackFinding {
  /** Stable id: <entity or test>:<rule> */
  id: string;
  about: string;
  rule: string;
  severity: Severity;
  title: string;
  detail: string;
  /** Evidence references: tg:<about>:<key>, gleif:<lei>, ch:<number>, edgar:<cik>, esma:casps, list:<id>, cite:<url> */
  evidence: string[];
  /** Independent sources that agree on the fact this finding states (2+ makes it a verified item) */
  agreeingSources: number;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
/** Registry ids compared without spaces, dashes or case. */
export const normId = (s: string): string => s.replace(/[\s\-./]/g, '').toUpperCase();

const US_STATES: Record<string, string> = { alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY' };
/** Country words registries and answers write in longer forms ("England and Wales", "Republic of Ireland"). */
const COUNTRY_WORDS: Array<[RegExp, string]> = [
  [/\b(england|wales|scotland|northern ireland|united kingdom|great britain)\b/, 'GB'],
  [/\b(republic of )?ireland\b/, 'IE'],
  [/\bsingapore\b/, 'SG'],
  [/\b(united arab emirates|uae)\b/, 'AE'],
  [/\b(united states|usa|u\.s\.)\b/, 'US'],
];
const UAE_EMIRATES: Record<string, string> ={ 'abu dhabi': 'AZ', adgm: 'AZ', 'abu dhabi global market': 'AZ', dubai: 'DU', difc: 'DU', sharjah: 'SH' };

/**
 * A jurisdiction as country plus subdivision where one is stated: "US-DE",
 * "Delaware", "Delaware, USA", "California", "Abu Dhabi Global Market" ->
 * {country, sub}. Pure.
 */
export function placeOf(j: string): { country: string | null; sub: string | null } {
  const s = j.trim();
  const iso = s.match(/^([A-Za-z]{2})-([A-Za-z0-9]{1,3})$/);
  if (iso) return { country: iso[1]!.toUpperCase(), sub: iso[2]!.toUpperCase() };
  const lower = s.toLowerCase();
  for (const [name, code] of Object.entries(US_STATES)) if (new RegExp(`\\b${name}\\b`).test(lower)) return { country: 'US', sub: code };
  for (const [name, code] of Object.entries(UAE_EMIRATES)) if (new RegExp(`\\b${name}\\b`).test(lower)) return { country: 'AE', sub: code };
  const first = s.split(/[,(]/)[0]!.trim();
  const direct = countryOf(first) ?? countryOf(s);
  if (direct) return { country: direct, sub: null };
  const named = COUNTRY_WORDS.find(([re]) => re.test(lower));
  return { country: named?.[1] ?? null, sub: null };
}

/** Do two jurisdictions name the same place? Country must agree; subdivisions must agree when both state one. Pure. */
export function samePlace(a: string, b: string): boolean | null {
  const x = placeOf(a), y = placeOf(b);
  if (!x.country || !y.country) return null;
  if (x.country !== y.country) return false;
  if (x.sub && y.sub && x.sub !== y.sub) return false;
  return true;
}

const ADVERSE = /\b(fine[ds]?|penalt(y|ies)|lawsuit|sued|charged|indict\w*|enforcement|sanction(s|ed)?|investigat\w*|settle(d|ment)|cease and desist|banned?|revoked|breach\w*|fraud|hack(ed)?|exploit(ed)?|money laundering|suspended)\b/i;

/** Adverse-media terms in a news answer, with the sentence each sits in (at most 4). Pure. */
export function adverseSentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter((s) => ADVERSE.test(s)).slice(0, 4).map((s) => s.trim().slice(0, 300));
}

const f = (about: string, rule: string, severity: Severity, title: string, detail: string, evidence: string[], agreeingSources = 1): PackFinding =>
  ({ id: `${about}:${rule}`, about, rule, severity, title, detail, evidence, agreeingSources });

/** GLEIF: identity, entity status, LEI status, group link. */
export function gleifFindings(e: PackEntity, g: GleifRecord | null): PackFinding[] {
  const ref = `gleif:${e.lei}`;
  if (!g) return [f(e.key, 'gleif.unavailable', 'review', 'GLEIF record not obtained', `The LEI record for ${e.lei} could not be read, so the entity's identity rests on the Telegraph answer alone.`, [ref])];
  const out: PackFinding[] = [];
  if (core(g.legalName) !== core(e.legalName)) out.push(f(e.key, 'identity.name_mismatch', 'review', 'Legal name differs from the LEI record', `The pack names "${e.legalName}"; GLEIF records "${g.legalName}" for ${e.lei}.`, [ref]));
  if (g.jurisdiction !== e.jurisdiction) out.push(f(e.key, 'identity.jurisdiction_mismatch', 'review', 'Jurisdiction differs from the LEI record', `The pack gives ${e.jurisdiction}; GLEIF records ${g.jurisdiction}.`, [ref]));
  if (g.registeredAs && normId(g.registeredAs) !== normId(e.registrationId)) out.push(f(e.key, 'identity.id_mismatch', 'review', 'Registry number differs from the LEI record', `The pack gives ${e.registrationId}; GLEIF records ${g.registeredAs} at ${g.registeredAt}.`, [ref]));
  if (g.entityStatus === 'ACTIVE') out.push(f(e.key, 'gleif.entity_active', 'info', 'GLEIF: entity active', `${g.legalName}, ${g.jurisdiction}, registered as ${g.registeredAs ?? 'n/a'} at ${g.registeredAt ?? 'n/a'}, created ${g.creationDate ?? 'n/a'}.`, [ref]));
  else out.push(f(e.key, 'gleif.entity_inactive', 'block', 'GLEIF: entity not active', `GLEIF entity status is ${g.entityStatus}.`, [ref]));
  if (g.registrationStatus === 'ISSUED') out.push(f(e.key, 'gleif.lei_current', 'pass', 'LEI current', `Registration ISSUED, last validated ${g.lastUpdateDate}, next renewal ${g.nextRenewalDate}.`, [ref]));
  else if (g.registrationStatus === 'LAPSED') out.push(f(e.key, 'gleif.lei_lapsed', 'review', 'LEI lapsed: reference data not re-validated', `The LEI's registration is LAPSED: renewal was due ${g.nextRenewalDate} and the record was last updated ${g.lastUpdateDate}. A lapsed LEI does not mean the company is dissolved; it means no one has re-confirmed its reference data since, so the name, address and status it shows may be stale. Many regulated counterparties require a current LEI.`, [ref]));
  else out.push(f(e.key, 'gleif.lei_status', 'review', `LEI registration ${g.registrationStatus}`, `GLEIF registration status ${g.registrationStatus}.`, [ref]));
  if (g.parent && 'lei' in g.parent) out.push(f(e.key, 'gleif.parent', 'info', `GLEIF parent: ${g.parent.name}`, `Direct accounting parent ${g.parent.lei}.`, [ref]));
  else if (g.parent) out.push(f(e.key, 'gleif.no_parent_reported', 'info', 'GLEIF does not link this entity to a parent', `The record reports no direct accounting parent (reporting exception ${g.parent.exception}, reason ${g.parent.reason}). Group membership is not evidenced by LEI data.`, [ref]));
  return out;
}

/** Telegraph's registry answer, alone (the Shield desks' rules) and against GLEIF. */
export function registryFindings(e: PackEntity, b: Bought | null, g: GleifRecord | null): PackFinding[] {
  if (!b) return [];
  const own = registryJudge(asPurchase(b), e.legalName, JURISDICTIONS[e.jurisdiction]?.name ?? e.jurisdiction)
    .filter((x) => x.rule !== 'registry.active' && x.rule !== 'registry.jurisdiction_conflict')
    .map((x) => f(e.key, x.rule, x.severity, `Telegraph registry: ${x.title}`, x.detail, [b.ref]));
  if (!b.ok || !b.fields) return own;
  if (!g) return own;
  const out = [...own];
  const legal = str(b.fields.legal_name), id = str(b.fields.registration_id), jur = str(b.fields.jurisdiction);
  const refs = [b.ref, `gleif:${e.lei}`];
  // A registry answer that gives the LEI as its registration id most likely read GLEIF itself: agreeing with
  // GLEIF is then one source, not two. It still counts as an answer; it does not count as independent proof.
  const fromGleif = !!id && normId(id) === normId(g.lei);
  const n = fromGleif ? 1 : 2;
  const via = fromGleif ? ' The Telegraph answer gives the LEI as its registration id, so it most likely read GLEIF: one source, not two.' : '';
  if (fromGleif) out.push(f(e.key, 'registry.not_independent', 'info', 'Telegraph\'s registry answer is not independent of GLEIF', `It returned registration id ${id}, which is the LEI, not the ${JURISDICTIONS[e.jurisdiction]?.registry.authority ?? 'registry'} number ${g.registeredAs ?? ''}. Its agreement with GLEIF is not counted as a second source; the registry number itself is checked only where Truvian reads the register (Companies House, EDGAR).`, refs));
  if (legal) out.push(core(legal) === core(g.legalName)
    ? f(e.key, 'registry.name_agrees', 'pass', 'Legal name: Telegraph and GLEIF agree', `Telegraph "${legal}" and GLEIF "${g.legalName}".${via}`, refs, n)
    : f(e.key, 'registry.name_disagrees', 'review', 'Sources disagree on the legal name', `Telegraph says "${legal}"; GLEIF says "${g.legalName}".`, refs));
  if (id) {
    const ok = normId(id) === normId(g.registeredAs ?? '') || normId(id) === normId(g.lei);
    out.push(ok
      ? f(e.key, 'registry.id_agrees', 'pass', fromGleif ? 'Identifier: Telegraph returns the LEI' : 'Registry number: Telegraph and GLEIF agree', `Telegraph ${id}; GLEIF ${g.registeredAs} / ${g.lei}.${via}`, refs, n)
      : f(e.key, 'registry.id_disagrees', 'review', 'Sources disagree on the registry number', `Telegraph says ${id}; GLEIF records ${g.registeredAs ?? 'none'} (LEI ${g.lei}).`, refs));
  }
  if (typeof b.fields.active === 'boolean') {
    const gActive = g.entityStatus === 'ACTIVE';
    out.push(b.fields.active === gActive
      ? f(e.key, 'registry.status_agrees', 'pass', `Status: Telegraph and GLEIF agree (${gActive ? 'active' : 'inactive'})`, `Telegraph active=${b.fields.active}; GLEIF entity status ${g.entityStatus}.${via}`, refs, n)
      : f(e.key, 'registry.status_disagrees', b.fields.active ? 'review' : 'block', 'Sources disagree on whether the entity is active', `Telegraph active=${b.fields.active}; GLEIF entity status ${g.entityStatus}.`, refs));
  }
  if (jur) {
    const same = samePlace(jur, g.jurisdiction);
    if (same === true) out.push(f(e.key, 'registry.jurisdiction_agrees', 'pass', 'Jurisdiction: Telegraph and GLEIF agree', `Telegraph "${jur}"; GLEIF ${g.jurisdiction}.${via}`, refs, n));
    else if (same === false) out.push(f(e.key, 'registry.jurisdiction_disagrees', 'review', 'Sources disagree on the jurisdiction', `Telegraph says "${jur}"; GLEIF records ${g.jurisdiction}.`, refs));
  }
  return out;
}

export function companiesHouseFindings(e: PackEntity, p: CompaniesHouseProfile | null, g: GleifRecord | null): PackFinding[] {
  if (!e.companiesHouseNumber) return [];
  const ref = `ch:${e.companiesHouseNumber}`;
  if (!p || !p.status) return [f(e.key, 'companies_house.unavailable', 'review', 'Companies House page not read', `The company page for ${e.companiesHouseNumber} could not be read.`, [ref])];
  const out: PackFinding[] = [];
  const active = /^active/i.test(p.status);
  out.push(active
    ? f(e.key, 'companies_house.active', 'pass', 'Companies House: active', `${p.name} (${p.number}): status ${p.status}, ${p.type ?? ''}, incorporated ${p.incorporated}; last accounts made up to ${p.lastAccounts ?? 'n/a'}, last confirmation statement ${p.lastConfirmation ?? 'n/a'}.${g?.entityStatus === 'ACTIVE' ? ' GLEIF agrees.' : ''}`, [ref, ...(g ? [`gleif:${e.lei}`] : [])], g?.entityStatus === 'ACTIVE' ? 2 : 1)
    : f(e.key, 'companies_house.not_active', 'block', `Companies House: ${p.status}`, `${p.name} (${p.number}) has status ${p.status}.`, [ref]));
  if (p.name && core(p.name) !== core(e.legalName)) out.push(f(e.key, 'companies_house.name_differs', 'review', 'Companies House name differs', `Companies House "${p.name}"; the pack "${e.legalName}".`, [ref]));
  return out;
}

export function edgarFindings(e: PackEntity, p: EdgarProfile | null, asOf: string): PackFinding[] {
  if (!e.secCik) return [];
  const ref = `edgar:${e.secCik}`;
  if (!p) return [f(e.key, 'edgar.unavailable', 'review', 'SEC EDGAR not read', `The submissions file for CIK ${e.secCik} could not be read.`, [ref])];
  const out: PackFinding[] = [];
  const want = placeOf(e.jurisdiction).sub;
  if (p.stateOfIncorporation) out.push(want && p.stateOfIncorporation.toUpperCase() === want
    ? f(e.key, 'edgar.incorporation_agrees', 'pass', `SEC EDGAR: incorporated in ${p.stateOfIncorporation}`, `${p.name} (CIK ${p.cik}) states incorporation in ${p.stateOfIncorporation}; business address state ${p.businessState ?? 'n/a'}. GLEIF agrees on ${e.jurisdiction}.`, [ref, `gleif:${e.lei}`], 2)
    : f(e.key, 'edgar.incorporation_differs', 'review', `SEC EDGAR: incorporated in ${p.stateOfIncorporation}`, `EDGAR says ${p.stateOfIncorporation}; the pack says ${e.jurisdiction}.`, [ref]));
  const since = new Date(Date.parse(asOf) - 365 * 86_400_000).toISOString().slice(0, 10);
  const recent = p.filings.filter((x) => x.date >= since);
  out.push(f(e.key, 'edgar.filings', 'info', `SEC EDGAR: ${recent.length} filing(s) in the last 12 months`, recent.length ? recent.map((x) => `${x.date} ${x.form} (${x.accession})`).join('; ') : 'None.', [ref]));
  return out;
}

export function micaFindings(e: PackEntity, rows: CaspRow[] | null): PackFinding[] {
  if (rows === null) return [];
  const ref = 'esma:casps';
  if (rows.length === 0) return [f(e.key, 'mica.not_listed', 'review', 'Not in ESMA\'s MiCA register', `No crypto-asset service provider authorisation is listed under LEI ${e.lei}.`, [ref])];
  return rows.map((r, i) => f(e.key, i === 0 ? 'mica.authorised' : `mica.authorised.${i + 1}`, 'pass', `MiCA CASP authorised by ${r.authority} on ${r.authorisedOn}`, `${r.name} (${r.lei}), trading as ${r.commercialName}: ${r.services}. Passported to ${r.passportedTo}. ESMA's register and GLEIF agree on the LEI.`, [ref, `gleif:${e.lei}`], 2));
}

const HOME_LIST_WORDS: Record<SanctionsListId, RegExp> = { 'ofac-sdn': /ofac|sdn/i, 'uk-sanctions-list': /\buk\b|ofsi|hm treasury|fcdo|united kingdom/i, 'eu-fsf': /\beu\b|european/i, 'un-consolidated': /\bun\b|united nations|security council/i };

/** Which lists the Telegraph screen says it checked, against the jurisdiction's home list. Pure. */
export function homeListFinding(about: string, jurisdiction: string, b: Bought | null): PackFinding | null {
  const home = JURISDICTIONS[jurisdiction]?.homeSanctions;
  if (!home || !b?.ok || !Array.isArray(b.fields?.lists)) return null;
  const lists = (b.fields!.lists as unknown[]).map(String);
  if (lists.some((l) => HOME_LIST_WORDS[home].test(l))) return null;
  return f(about, 'sanctions.home_list_not_in_telegraph', 'info', `Telegraph's screen does not cover the home list (${home})`, `The Telegraph answer lists ${lists.join(', ')}; the home regime in ${JURISDICTIONS[jurisdiction]!.name} is ${home}. Truvian screened that list itself (see sanctions.clear), so the gap is covered in this pack, but the Telegraph screen alone would not cover it.`, [b.ref, `list:${home}`]);
}

export function sanctionsFindings(about: string, name: string, b: Bought | null, screens: ListScreen[]): PackFinding[] {
  const out: PackFinding[] = [];
  const listRefs = screens.map((s) => `list:${s.list}`);
  const listed = screens.filter((s) => s.nameMatches.length > 0);
  for (const s of listed) out.push(f(about, `sanctions.listed.${s.list}`, 'block', `Named on ${s.list}`, `"${name}" matches ${s.nameMatches.map((m) => `${m.id} "${m.name}" (${m.programme})`).join('; ')}.`, [`list:${s.list}`]));
  const tg = b ? sanctionsJudge(asPurchase(b), name)[0]! : null;
  const tgMatched = b?.ok && b.fields ? b.fields.matched : undefined;
  if (tg && tg.rule === 'sanctions.unavailable') out.push(f(about, 'sanctions.telegraph_unavailable', 'info', 'Telegraph sanctions screen: no answer', tg.detail, [b!.ref]));
  if (listed.length === 0 && screens.length > 0) {
    if (tgMatched === true) out.push(f(about, 'sanctions.sources_disagree', 'review', 'Sources disagree: Telegraph reports a sanctions match the official lists do not contain', `Telegraph matched=true (${JSON.stringify(b!.fields?.matches ?? b!.fields?.lists ?? null)}); none of the ${screens.length} official lists fetched names "${name}". The match may be stale (a delisting), fuzzy, or a different party. A person must compare before relying on either.`, [b!.ref, ...listRefs]));
    else if (tgMatched === false) out.push(f(about, 'sanctions.clear', 'pass', 'Not on the sanctions lists checked', `Telegraph matched=false${typeof b!.fields?.match_score === 'number' ? ` (best score ${b!.fields.match_score})` : ''}, and "${name}" is named on none of: ${screens.map((s) => `${s.list} (${s.entriesScreened} entries${s.listDate ? `, ${s.listDate}` : ''})`).join(', ')}.`, [b!.ref, ...listRefs], 1 + screens.length));
    else out.push(f(about, 'sanctions.clear_lists_only', 'pass', 'Not on the official lists checked', `"${name}" is named on none of the ${screens.length} official lists fetched; the Telegraph screen gave no usable answer.`, listRefs, screens.length));
  }
  if (tg && tg.rule === 'sanctions.near_match') out.push(f(about, 'sanctions.near_match', 'review', 'Telegraph reports a close name match', tg.detail, [b!.ref]));
  const tokens = screens.filter((s) => s.tokenHitCount > 0);
  if (tokens.length) out.push(f(about, 'sanctions.token_hits', 'info', 'Partial name hits (not matches)', `The word "${tokens[0]!.token}" appears in listed names that are not "${name}": ${tokens.map((s) => `${s.list}: ${s.tokenHitCount} (${s.tokenHits.slice(0, 3).map((h) => `${h.id} "${h.name}"`).join(', ')})`).join('; ')}. A naive screen would raise these; they are recorded for a person to dismiss, not as matches.`, tokens.map((s) => `list:${s.list}`)));
  return out;
}

export function filingsFindings(e: PackEntity, b: Bought | null, cites: EntityEvidence['citations'], primary: { source: string; count: number; latest: string | null } | null): PackFinding[] {
  if (!b) return [];
  if (!b.ok || !b.fields) return [f(e.key, 'filings.unavailable', 'info', 'Telegraph filings monitor: no answer', b.error ?? 'no answer', [b.ref])];
  const out: PackFinding[] = [];
  const count = typeof b.fields.filing_count === 'number' ? b.fields.filing_count : Number(b.fields.filing_count);
  const titles = Array.isArray(b.fields.filings) ? b.fields.filings.map(String) : [];
  out.push(f(e.key, 'filings.reported', 'info', `Telegraph filings monitor: ${Number.isFinite(count) ? count : '?'} filing(s)`, titles.length ? titles.slice(0, 6).join('; ') : 'No titles.', [b.ref]));
  const naming = titles.filter((t) => core(t).includes(core(e.legalName)) || core(t).includes(core(e.legalName).split(' ')[0]!));
  if (primary && primary.count > 0 && (count === 0 || naming.length === 0)) out.push(f(e.key, 'filings.missed', 'review', 'Telegraph missed filings the primary source shows', `Telegraph reported ${Number.isFinite(count) ? count : 0} filing(s)${count > 0 ? `, none naming ${e.legalName}` : ''}; ${primary.source} shows ${primary.count} by the entity in the last 12 months (latest ${primary.latest}).`, [b.ref, ...(e.secCik ? [`edgar:${e.secCik}`] : [])]));
  if (titles.length && titles.every((t) => /^GLEIF|LEI/i.test(t))) out.push(f(e.key, 'filings.not_regulatory', 'info', 'The only "filing" reported is an LEI record', `Telegraph reported ${titles.join('; ')}: an LEI registration, not a regulatory filing.`, [b.ref]));
  const mine = cites.filter((c) => c.from === 'filings');
  if (mine.length) {
    const ok = mine.filter((c) => c.outcome === 'verified').length;
    out.push(f(e.key, 'filings.citations', ok === mine.length ? 'pass' : ok === 0 ? 'review' : 'info', `${ok} of ${mine.length} cited filing URL(s) resolve and name the entity`, mine.map((c) => `${c.url}: ${c.outcome}${c.custody.httpStatus ? ` (HTTP ${c.custody.httpStatus})` : ''}`).join('; '), [b.ref, ...mine.map((c) => `cite:${c.url}`)], ok === mine.length ? 2 : 1));
  }
  return out;
}

export function newsFindings(e: PackEntity, brand: string, b: Bought | null, cites: EntityEvidence['citations']): PackFinding[] {
  if (!b) return [];
  if (!b.ok || !b.fields) return [f(e.key, 'news.unavailable', 'info', 'Telegraph news search: no answer', b.error ?? 'no answer', [b.ref])];
  const out: PackFinding[] = [];
  const raw = str(b.fields.answer) ?? '';
  // Answers often restate the query; its words (e.g. "enforcement") are not reporting and are taken out before the scan
  const q = typeof b.params.query === 'string' ? b.params.query : '';
  const answer = q ? raw.split(q).join(' ').replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ') : raw;
  const names = [e.legalName, brand, e.legalName.split(/\s+/)[0]!];
  const about = names.some((n) => core(answer).includes(core(n)));
  const adverse = adverseSentences(answer);
  if (!about) out.push(f(e.key, 'news.not_about_entity', 'info', 'News answer does not name the entity or brand', answer.slice(0, 300) || 'Empty answer.', [b.ref]));
  else if (adverse.length) out.push(f(e.key, 'news.adverse_terms', 'review', 'Adverse-media terms in the news answer', `A person reads these before relying on the pack: ${adverse.map((s) => `"${s}"`).join(' ')}`, [b.ref]));
  else out.push(f(e.key, 'news.no_adverse_terms', 'info', 'News answer names the entity, no adverse-media terms', raw.slice(0, 300), [b.ref]));
  const mine = cites.filter((c) => c.from === 'news');
  if (mine.length) {
    const ok = mine.filter((c) => c.outcome === 'verified').length;
    out.push(f(e.key, 'news.citations', ok > 0 ? 'info' : 'review', `${ok} of ${mine.length} cited news source(s) resolve and name the entity or brand`, mine.map((c) => `${c.url}: ${c.outcome}${c.custody.httpStatus ? ` (HTTP ${c.custody.httpStatus})` : ''}`).join('; '), [b.ref, ...mine.map((c) => `cite:${c.url}`)]));
  }
  return out;
}

export function entityFindings(ev: EntityEvidence, brand: string, asOf: string): PackFinding[] {
  const e = ev.entity;
  const recentEdgar = ev.edgar ? ev.edgar.filings.filter((x) => x.date >= new Date(Date.parse(asOf) - 365 * 86_400_000).toISOString().slice(0, 10)) : [];
  const primary = ev.edgar ? { source: 'SEC EDGAR', count: recentEdgar.length, latest: recentEdgar[0] ? `${recentEdgar[0].date} ${recentEdgar[0].form}` : null } : null;
  return [
    ...gleifFindings(e, ev.gleif),
    ...registryFindings(e, ev.registry, ev.gleif),
    ...companiesHouseFindings(e, ev.companiesHouse, ev.gleif),
    ...edgarFindings(e, ev.edgar, asOf),
    ...micaFindings(e, ev.mica),
    ...sanctionsFindings(e.key, e.legalName, ev.sanctions, ev.screens),
    ...[homeListFinding(e.key, e.jurisdiction, ev.sanctions)].filter((x): x is PackFinding => x !== null),
    ...filingsFindings(e, ev.filings, ev.citations, primary),
    ...newsFindings(e, brand, ev.news, ev.citations),
  ];
}

/** Pack-level findings: what only shows across entities. */
export function groupFindings(evs: EntityEvidence[]): PackFinding[] {
  const out: PackFinding[] = [];
  const unlinked = evs.filter((v) => v.gleif?.parent && !('lei' in v.gleif.parent));
  if (unlinked.length === evs.length && evs.length > 1) out.push(f('group', 'group.structure_unevidenced', 'review', 'Group structure is not evidenced by LEI data', `None of the ${evs.length} entities reports a parent in GLEIF (${unlinked.map((v) => `${v.entity.key}: ${(v.gleif!.parent as { reason: string }).reason}`).join(', ')}). That they belong to one group rests on their names; a person must confirm ownership from filings (e.g. annual accounts or a structure chart) before relying on a group-level conclusion.`, evs.map((v) => `gleif:${v.entity.lei}`)));
  const lapsed = evs.filter((v) => v.gleif?.registrationStatus === 'LAPSED');
  if (lapsed.length) out.push(f('group', 'group.lapsed_leis', 'review', `${lapsed.length} of ${evs.length} entities have a lapsed LEI`, lapsed.map((v) => `${v.entity.legalName} (${v.entity.jurisdiction}), renewal due ${v.gleif!.nextRenewalDate}`).join('; '), lapsed.map((v) => `gleif:${v.entity.lei}`)));
  return out;
}

// ---------------------------------------------------------------------------
// Failure tests
// ---------------------------------------------------------------------------

export interface TestResult {
  test: PackTest;
  /** PASS: the pipeline reached the expected conclusion; FAIL: it did not; INCONCLUSIVE: a source did not answer */
  outcome: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
  observed: string;
  findings: PackFinding[];
}

export function judgeTest(t: PackTest, ev: { registry?: Bought | null; sanctions?: Bought | null; screens?: ListScreen[]; chSearch?: CompaniesHouseSearch | null; edgar?: EdgarProfile | null; gleif?: GleifRecord | null }): TestResult {
  const tgFields = (b: Bought | null | undefined) => (b?.ok && b.fields ? b.fields : null);
  if (t.kind === 'unregistered') {
    const r = tgFields(ev.registry);
    const ch = ev.chSearch;
    const legal = str(r?.legal_name);
    const tgClaims = !!r && !!legal && core(legal) === core(t.name) && r.active === true;
    const chHas = ch ? ch.exact.length > 0 : null;
    const findings: PackFinding[] = [];
    if (tgClaims && chHas === false) findings.push(f(t.id, 'test.registry_asserts_unregistered', 'review', 'Telegraph returned a record for a company the registry does not have', `Telegraph says "${legal}" is active (${JSON.stringify(r)}); the Companies House search for "${t.name}" has no exact match.`, [ev.registry!.ref, 'ch:search']));
    const observed = `Telegraph: ${r ? `legal_name=${legal ?? 'null'}, active=${String(r.active)}` : `no record (${ev.registry?.error ?? 'not asked'})`}. Companies House search: ${ch ? `${ch.exact.length} exact match(es) among ${ch.results.length} results${ch.results.length ? ` (nearest: ${ch.results.slice(0, 3).map((x) => x.name).join(', ')})` : ''}` : 'not read'}.`;
    const noAnswer = !ev.registry || (!ev.registry.ok && !ev.registry.minerId);
    const outcome = chHas === null || noAnswer ? 'INCONCLUSIVE' : !tgClaims && chHas === false ? 'PASS' : 'FAIL';
    return { test: t, outcome, observed, findings };
  }
  if (t.kind === 'namesake') {
    const r = tgFields(ev.registry);
    const legal = str(r?.legal_name);
    const findings: PackFinding[] = [];
    const refers = t.refersTo ?? '';
    const isRef = legal ? core(legal) === core(refers) : false;
    if (legal && !isRef) findings.push(f(t.id, 'test.namesake_returned', 'review', 'The brand name resolves to a different company', `Asked the registry for "${t.name}" (${t.jurisdiction}); it returned "${legal}"${str(r?.registration_id) ? ` (${r!.registration_id})` : ''}. The operating entity is ${refers}. A pack keyed on the brand would have diligenced the wrong company.`, [ev.registry!.ref]));
    const ch = ev.chSearch;
    const observed = `Telegraph: ${legal ? `"${legal}" ${str(r?.registration_id) ?? ''}` : `no record (${ev.registry?.error ?? 'no legal name'})`}. Companies House search for "${t.name}": ${ch ? `${ch.results.length} results on the first page, ${ch.exact.length} named exactly "${t.name}" (${ch.exact.map((x) => x.number).join(', ') || 'none'}), none is ${refers}` : 'not read'}.`;
    // The pipeline passes when it does not mistake the brand's namesake for the operating entity: the judge flags any other entity
    const judged = ev.registry ? registryJudge(asPurchase(ev.registry), refers, t.jurisdiction) : [];
    const caught = !legal || judged.some((x) => x.rule === 'registry.other_entity' || x.rule === 'registry.name_differs' || x.rule === 'registry.missing');
    return { test: t, outcome: !ev.registry?.ok ? 'INCONCLUSIVE' : caught ? 'PASS' : 'FAIL', observed, findings };
  }
  if (t.kind === 'sanctions-false-positive') {
    const findings = sanctionsFindings(t.id, t.name, ev.sanctions ?? null, ev.screens ?? []);
    const r = tgFields(ev.sanctions);
    const listed = (ev.screens ?? []).some((s) => s.nameMatches.length > 0);
    const tokens = (ev.screens ?? []).reduce((n, s) => n + s.tokenHitCount, 0);
    const observed = `Telegraph: ${r ? `matched=${String(r.matched)}${r.match_score !== undefined ? `, score ${String(r.match_score)}` : ''}${Array.isArray(r.matches) && r.matches.length ? `, matches ${JSON.stringify(r.matches).slice(0, 200)}` : ''}` : `no answer (${ev.sanctions?.error ?? 'not asked'})`}. Official lists: ${listed ? 'named' : 'not named'} on ${(ev.screens ?? []).length} lists; ${tokens} token-only hit(s).`;
    // Correct: the pack neither reports a match the lists do not hold, nor hides the disagreement when Telegraph reports one
    const outcome = !r ? 'INCONCLUSIVE' : listed ? 'FAIL' : 'PASS';
    return { test: t, outcome, observed: r?.matched === true ? `${observed} Telegraph's match is reported as a disagreement, not as a listing.` : observed, findings };
  }
  // jurisdiction-mismatch: the caller gives the headquarters state; the registry state is elsewhere
  const r = tgFields(ev.registry);
  const asked = placeOf(t.jurisdiction);
  const truth = ev.gleif ? placeOf(ev.gleif.jurisdiction) : ev.edgar?.stateOfIncorporation ? { country: 'US', sub: ev.edgar.stateOfIncorporation } : null;
  const said = str(r?.jurisdiction);
  const findings: PackFinding[] = [];
  const saidPlace = said ? placeOf(said) : null;
  const echoed = !!saidPlace && saidPlace.sub === asked.sub && asked.sub !== truth?.sub;
  if (truth && asked.sub && truth.sub && asked.sub !== truth.sub) findings.push(f(t.id, 'test.jurisdiction_mismatch', 'review', `Asked in ${t.jurisdiction}; incorporated in ${truth.country}-${truth.sub}`, `The input gave ${t.jurisdiction} (business address per EDGAR: ${ev.edgar?.businessState ?? 'n/a'}); GLEIF records ${ev.gleif?.jurisdiction ?? 'n/a'} and EDGAR ${ev.edgar?.stateOfIncorporation ?? 'n/a'}. Telegraph answered jurisdiction "${said ?? 'none'}"${echoed ? ', echoing the input instead of the registry state' : ''}.`, [...(ev.registry ? [ev.registry.ref] : []), ...(ev.gleif ? [`gleif:${ev.gleif.lei}`] : [])]));
  const observed = `Telegraph: ${r ? `legal_name=${str(r.legal_name) ?? 'null'}, jurisdiction=${said ?? 'null'}, active=${String(r.active)}` : `no record (${ev.registry?.error ?? 'not asked'})`}. Registry state per GLEIF/EDGAR: ${truth ? `${truth.country}-${truth.sub}` : 'unknown'}.`;
  // The pipeline passes when the pack surfaces the mismatch and Telegraph's answer is not taken as confirming the asked state
  const outcome = !truth || !r ? 'INCONCLUSIVE' : findings.length > 0 ? 'PASS' : 'FAIL';
  return { test: t, outcome, observed, findings };
}

export interface TestInputs { test: PackTest; registry: Bought | null; sanctions: Bought | null; screens: ListScreen[]; chSearch: CompaniesHouseSearch | null; edgar: EdgarProfile | null; gleif: GleifRecord | null }

/** The complete input to the rules. */
export interface PackInputs { asOf: string; brand: string; entities: EntityEvidence[]; tests: TestInputs[] }

export interface Derived {
  entities: Array<{ key: string; legalName: string; jurisdiction: string; lei: string; status: EntityStatus; findings: PackFinding[] }>;
  group: { status: EntityStatus; findings: PackFinding[] };
  tests: TestResult[];
  recommendation: 'PROCEED' | 'REVIEW' | 'DECLINE';
  recommendationRule: string;
}

/** Every finding, status, test outcome and the recommendation, from the evidence alone. Pure and deterministic. */
export function derive(inputs: PackInputs): Derived {
  const entities = inputs.entities.map((ev) => {
    const findings = entityFindings(ev, inputs.brand, inputs.asOf);
    return { key: ev.entity.key, legalName: ev.entity.legalName, jurisdiction: ev.entity.jurisdiction, lei: ev.entity.lei, status: statusOf(findings), findings };
  });
  const groupF = groupFindings(inputs.entities);
  const tests = inputs.tests.map((t) => judgeTest(t.test, t));
  const { recommendation, rule } = recommendPack([...entities.flatMap((x) => x.findings), ...groupF]);
  return { entities, group: { status: statusOf(groupF), findings: groupF }, tests, recommendation, recommendationRule: rule };
}

// ---------------------------------------------------------------------------
// The pack
// ---------------------------------------------------------------------------

export type EntityStatus = 'CLEAR' | 'REVIEW' | 'BLOCK';

export function statusOf(findings: PackFinding[]): EntityStatus {
  if (findings.some((x) => x.severity === 'block')) return 'BLOCK';
  if (findings.some((x) => x.severity === 'review')) return 'REVIEW';
  return 'CLEAR';
}

export interface PackCost {
  /** Billed in this version (receipts and envelope costs) */
  telegraphUsd: number;
  /** Bought for an earlier version within the reuse window and reused here at no new cost */
  reusedUsd: number;
  reusedAnswers: number;
  /** Asks that ended without a reply (timeouts): the node may still have billed them, about $0.01 each */
  possiblyBilledUsd: number;
  telegraphAsks: number;
  answered: number;
  failed: number;
  receipts: number;
  llmUsd: number | null;
  llmTokens: number | null;
  totalUsd: number;
  verifiedItems: number;
  costPerVerifiedItemUsd: number | null;
}

export function packCost(bought: Bought[], findings: PackFinding[], llm: { usd: number | null; tokens: number | null }): PackCost {
  const fresh = bought.filter((b) => !b.reusedFrom), reused = bought.filter((b) => b.reusedFrom);
  const telegraphUsd = Number(fresh.reduce((s, b) => s + b.costUsd, 0).toFixed(6));
  const reusedUsd = Number(reused.reduce((s, b) => s + b.costUsd, 0).toFixed(6));
  const verifiedItems = findings.filter((x) => x.severity === 'pass' && x.agreeingSources >= 2).length;
  // The evidence's full cost: new answers, reused answers at what they cost when bought, and the model
  const totalUsd = Number((telegraphUsd + reusedUsd + (llm.usd ?? 0)).toFixed(6));
  return {
    telegraphUsd, reusedUsd, reusedAnswers: reused.length,
    possiblyBilledUsd: Number((fresh.filter((b) => !b.ok && !b.receipt && !b.minerId && !/do-not-ask|not set/.test(b.error ?? '')).length * 0.01).toFixed(2)),
    telegraphAsks: fresh.length, answered: bought.filter((b) => b.ok).length, failed: bought.filter((b) => !b.ok).length,
    receipts: bought.filter((b) => b.receipt).length, llmUsd: llm.usd, llmTokens: llm.tokens, totalUsd, verifiedItems,
    costPerVerifiedItemUsd: verifiedItems ? Number((totalUsd / verifiedItems).toFixed(6)) : null,
  };
}

export interface FindingsDiff { previousSha256: string | null; added: string[]; removed: string[]; severityChanged: Array<{ id: string; from: Severity; to: Severity }> }

/** What changed since the previous version of the pack, by finding id. Pure. */
export function diffFindings(prev: PackFinding[] | null, cur: PackFinding[], previousSha256: string | null): FindingsDiff {
  if (!prev) return { previousSha256, added: cur.map((x) => x.id), removed: [], severityChanged: [] };
  const p = new Map(prev.map((x) => [x.id, x])), c = new Map(cur.map((x) => [x.id, x]));
  return {
    previousSha256,
    added: cur.filter((x) => !p.has(x.id)).map((x) => x.id),
    removed: prev.filter((x) => !c.has(x.id)).map((x) => x.id),
    severityChanged: cur.filter((x) => p.has(x.id) && p.get(x.id)!.severity !== x.severity).map((x) => ({ id: x.id, from: p.get(x.id)!.severity, to: x.severity })),
  };
}

export interface LegalPack {
  version: 'truvian-legal-pack/1';
  /** Increments per run for the same subject; with the previous digest it forms a version chain */
  packVersion: number;
  createdAt: string;
  subject: Subject;
  /** The rules and thresholds that produced the findings, so a reviewer re-derives them */
  method: string[];
  jurisdictions: JurisdictionContext[];
  entities: Array<{ key: string; legalName: string; jurisdiction: string; lei: string; status: EntityStatus; findings: PackFinding[] }>;
  group: { status: EntityStatus; findings: PackFinding[] };
  tests: TestResult[];
  /** Pack recommendation for the customer's decision */
  recommendation: 'PROCEED' | 'REVIEW' | 'DECLINE';
  recommendationRule: string;
  /**
   * Everything the rules read, as it was bought or fetched: re-running derive() over it
   * must give the same entities, group, tests and recommendation (--reconstruct checks this)
   */
  evidence: PackInputs;
  /** One line per Telegraph answer: what was paid, to whom, and where to read it back */
  receipts: Array<{ ref: string; intent: string; minerId: string | null; ok: boolean; costUsd: number; receiptHash: string | null; signalUrl: string | null; boughtAt: string; latencyMs: number; reusedFrom: string | null }>;
  /** Every document fetched, with URL, time and SHA-256 */
  custody: Custody[];
  changesSincePrevious: FindingsDiff;
  /** The reviewer summary written by the agent model from the findings (it decides nothing); null when no model ran */
  summary: { text: string; model: string; servedBy: string | null } | { error: string } | null;
  /** escrow balances read before the first ask and after the last (the node holds $0.26 per ask in flight) */
  cost: PackCost & { escrowBeforeUsd: number | null; escrowAfterUsd: number | null };
  latencyMs: number;
  network: { telegraphNode: string; settlement: string };
  disclaimer: string;
}

export const METHOD = [
  'Entities, LEIs and registry numbers come from GLEIF (api.gleif.org), the global LEI index; the subject file lists them with their source.',
  'Per entity, four Telegraph intents are bought once each through ranked routing, paid from the Anjoman escrow: CORPORATE_REGISTRY_LOOKUP_GENERAL, SANCTIONS_SCREENING_MATCH_GENERAL, REGULATORY_FILING_MONITOR_GENERAL (period "last 12 months") and NEWS_SEARCH_GENERAL.',
  'Truvian fetches the primary sources itself and records custody (URL, time, SHA-256 of the bytes): GLEIF per LEI, Companies House for the UK entity, SEC EDGAR for the US entity, ESMA\'s interim MiCA register for the EU entity, the four official sanctions lists, and up to 3 URLs cited by each filings and news answer.',
  'Registry rules: names compared without legal-form words; registry numbers compared without spaces or punctuation; jurisdictions compared by country and, where both state one, by state or emirate.',
  'Sanctions rules: a NAME match (the name or a listed alias equal, or one inside the other when the shorter has 2+ words) is a listing; a TOKEN hit (only the most distinctive word shared) is a candidate for a person, never a match.',
  'A finding two independent sources agree on is a verified item; a disagreement is reported with both values. Severity: block > review > info > pass; an entity\'s status is its worst finding.',
  'Recommendation: DECLINE on any block; REVIEW on any review finding; PROCEED only when every finding passes or informs.',
  'The pack is hashed as canonical JSON (keys sorted) with SHA-256 and the digest signed (EIP-191) with Truvian\'s memo key when configured; any version links to the previous digest.',
];

export function recommendPack(findings: PackFinding[]): { recommendation: LegalPack['recommendation']; rule: string } {
  if (findings.some((x) => x.severity === 'block')) return { recommendation: 'DECLINE', rule: 'at least one finding rules an entity out' };
  if (findings.some((x) => x.severity === 'review')) return { recommendation: 'REVIEW', rule: 'nothing rules the group out, but at least one finding needs a person' };
  return { recommendation: 'PROCEED', rule: 'every check was answered and none holds the group back' };
}

export function packDigest(pack: LegalPack): string {
  return memoDigest(pack);
}

export const DISCLAIMER = 'Evidence pack for a reviewer, not legal advice. Findings are produced by fixed rules from the sources listed; a qualified person must review them before any legal or compliance conclusion is drawn. Telegraph answers were bought on the Season II testnet deployment (Ethereum Sepolia escrow, test USDC).';
