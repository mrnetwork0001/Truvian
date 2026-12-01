/**
 * Tariff measures and rules of origin from HMRC's Online Trade Tariff API
 * (https://www.trade-tariff.service.gov.uk/api, JSON:API, no key):
 *   /api/v2/commodities/<code>      the UK Global Tariff and UK trade remedies (Great Britain)
 *   /xi/api/v2/commodities/<code>   the EU's Common External Tariff and EU trade remedies, as
 *                                   applied in Northern Ireland (HMRC republishes the EU's TARIC
 *                                   measures for the XI service); used here as the EU tariff
 *   /api/v2/rules_of_origin_schemes/<code>/<country>   product-specific rules and proofs
 *
 * Read and checked by hand on 1 Dec 2026: GB 8712003090 (bicycles) carries 14% third-country
 * duty and a 48.50% anti-dumping duty on China for exporters not named; 8712003020 (consigned
 * from Cambodia, Pakistan or the Philippines) 48.50% erga omnes; XI 8711601000 (e-bikes) 6% plus
 * 62.10% anti-dumping and 17.20% countervailing duty on China (residual code C999).
 *
 * The readers never throw; the pure functions below them do the arithmetic.
 */
import { createHash } from 'node:crypto';

export type Service = 'uk' | 'xi';
const BASE = 'https://www.trade-tariff.service.gov.uk';

export const commodityUrl = (service: Service, code: string) => `${BASE}${service === 'xi' ? '/xi' : ''}/api/v2/commodities/${code}`;
export const commodityPage = (service: Service, code: string) => `${BASE}${service === 'xi' ? '/xi' : ''}/commodities/${code}`;
export const originUrl = (service: Service, code: string, country: string) => `${BASE}${service === 'xi' ? '/xi' : ''}/api/v2/rules_of_origin_schemes/${code}/${country}`;

export interface Measure {
  id: string;
  type: string;
  area: string;
  areaName: string;
  /** Countries in the area, when it is a group */
  members: string[];
  /** The duty as the tariff prints it, e.g. "48.50 %" or "2.00 EUR" ('' when the measure has no duty component) */
  duty: string;
  /** The ad valorem rate in percent, when the duty is a plain percentage */
  pct: number | null;
  additionalCode: string | null;
  additionalCodeDescription: string | null;
  start: string | null;
  end: string | null;
  isImport: boolean;
}

export interface Commodity {
  service: Service;
  code: string;
  description: string;
  url: string;
  page: string;
  fetchedAt: string;
  sha256: string;
  measures: Measure[];
}

type Json = Record<string, any>;

async function getJson(url: string): Promise<{ body: Json; sha256: string }> {
  const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'truvian-trade-desk/1.0' }, signal: AbortSignal.timeout(40_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 120)}`);
  return { body: JSON.parse(text) as Json, sha256: createHash('sha256').update(text).digest('hex') };
}

/** The pct in "48.50 %", else null. Pure. */
export function pctOf(duty: string): number | null {
  const m = duty.trim().match(/^(\d+(?:\.\d+)?)\s*%$/);
  return m ? Number(m[1]) : null;
}

/** Measures out of a JSON:API commodity document. Pure. */
export function parseCommodity(service: Service, code: string, body: Json, sha256: string, fetchedAt: string): Commodity {
  const inc = new Map<string, Json>();
  for (const x of body.included ?? []) inc.set(`${x.type}:${x.id}`, x);
  const measures: Measure[] = [];
  for (const x of body.included ?? []) {
    if (x.type !== 'measure') continue;
    const r = x.relationships ?? {};
    const mt = inc.get(`measure_type:${r.measure_type?.data?.id}`);
    const gid = r.geographical_area?.data?.id ?? '';
    const g = inc.get(`geographical_area:${gid}`);
    const members = (g?.relationships?.children_geographical_areas?.data ?? []).map((m: Json) => String(m.id));
    const de = r.duty_expression?.data ? inc.get(`duty_expression:${r.duty_expression.data.id}`) : undefined;
    const ac = r.additional_code?.data ? inc.get(`additional_code:${r.additional_code.data.id}`) : undefined;
    const duty = String(de?.attributes?.base ?? '').trim();
    measures.push({
      id: String(x.id),
      type: String(mt?.attributes?.description ?? 'unknown'),
      area: String(gid),
      areaName: String(g?.attributes?.description ?? ''),
      members,
      duty,
      pct: pctOf(duty),
      additionalCode: ac ? String(ac.attributes?.code ?? '') : null,
      additionalCodeDescription: ac ? String(ac.attributes?.description ?? '') : null,
      start: x.attributes?.effective_start_date ? String(x.attributes.effective_start_date).slice(0, 10) : null,
      end: x.attributes?.effective_end_date ? String(x.attributes.effective_end_date).slice(0, 10) : null,
      isImport: x.attributes?.import !== false,
    });
  }
  return {
    service, code, description: String(body.data?.attributes?.description ?? '').replace(/\|/g, ' '),
    url: commodityUrl(service, code), page: commodityPage(service, code), fetchedAt, sha256, measures,
  };
}

export async function readCommodity(service: Service, code: string): Promise<Commodity | { error: string; url: string }> {
  try {
    const { body, sha256 } = await getJson(commodityUrl(service, code));
    return parseCommodity(service, code, body, sha256, new Date().toISOString());
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err), url: commodityUrl(service, code) };
  }
}

// ---------------------------------------------------------------------------
// Duty for one origin
// ---------------------------------------------------------------------------

export interface DutyLine {
  kind: 'third-country' | 'preference' | 'anti-dumping' | 'countervailing' | 'additional';
  pct: number;
  measureId: string;
  area: string;
  areaName: string;
  label: string;
  end: string | null;
}

export interface DutyView {
  origin: string;
  thirdCountry: DutyLine | null;
  /** The best tariff preference open to this origin (lowest rate), if any */
  preference: DutyLine | null;
  /** Every tariff preference open to this origin, lowest first */
  preferences: DutyLine[];
  /** Trade remedies that apply to an exporter not named in the tariff (the residual rate) */
  remedies: DutyLine[];
  /** Exporters the tariff names under their own additional codes for this origin, with their duty as printed */
  namedExporters: Array<{ code: string; name: string; type: string; duty: string }>;
  /** Import prohibitions, restrictions and controls that name this origin or every origin */
  controls: Array<{ type: string; area: string; start: string | null }>;
  /** Other import measures with a duty that are not ad valorem (e.g. a per-item fee) */
  otherCharges: Array<{ type: string; duty: string; start: string | null }>;
  vatPct: number | null;
}

const appliesTo = (m: Measure, origin: string) => m.area === origin || m.members.includes(origin);
const isResidual = (m: Measure) => !m.additionalCode || /999$/.test(m.additionalCode) || /^(other|all other)/i.test(m.additionalCodeDescription ?? '');

/** What the tariff charges goods of `origin` from an exporter it does not name. Pure. */
export function dutyFor(c: Commodity, origin: string): DutyView {
  const imp = c.measures.filter((m) => m.isImport);
  const line = (kind: DutyLine['kind'], m: Measure): DutyLine => ({ kind, pct: m.pct ?? 0, measureId: m.id, area: m.area, areaName: m.areaName, label: `${m.type} (${m.areaName || m.area})${m.additionalCode ? `, additional code ${m.additionalCode} ${m.additionalCodeDescription ?? ''}`.trimEnd() : ''}`, end: m.end });
  const tc = imp.find((m) => m.type === 'Third country duty' && m.area === '1011' && m.pct !== null && !m.additionalCode) ?? null;
  const prefs = imp.filter((m) => m.type === 'Tariff preference' && appliesTo(m, origin) && m.pct !== null).sort((a, b) => a.pct! - b.pct!);
  const remedyType = (t: string): DutyLine['kind'] | null => (/anti-dumping/i.test(t) && !/statistic/i.test(t) ? 'anti-dumping' : /countervailing/i.test(t) && !/statistic/i.test(t) ? 'countervailing' : /^Additional duties/i.test(t) ? 'additional' : null);
  const remedies: DutyLine[] = [];
  const named: DutyView['namedExporters'] = [];
  for (const m of imp) {
    const kind = remedyType(m.type);
    if (!kind || !(appliesTo(m, origin) || m.area === '1011')) continue;
    if (m.additionalCode && !isResidual(m)) {
      if (m.area === origin) named.push({ code: m.additionalCode, name: m.additionalCodeDescription ?? '', type: m.type, duty: m.duty || 'no duty component' });
      continue;
    }
    if (m.pct !== null) remedies.push(line(kind, m));
  }
  // One remedy of each kind: the origin's own residual measure when there is one, else the erga omnes measure
  // (8712003020 carries both a 48.50% erga omnes anti-dumping duty and Cambodia's 48.50% residual: one duty, not two).
  const byKind = new Map<DutyLine['kind'], DutyLine>();
  for (const l of remedies) {
    const had = byKind.get(l.kind);
    if (!had || (had.area === '1011' && l.area !== '1011')) byKind.set(l.kind, l);
  }
  remedies.splice(0, remedies.length, ...byKind.values());
  const controls = imp
    .filter((m) => /prohibition|restriction|control|licen[cs]e/i.test(m.type) && (appliesTo(m, origin) || m.area === '1011'))
    .map((m) => ({ type: m.type, area: m.areaName || m.area, start: m.start }));
  const otherCharges = imp
    .filter((m) => m.duty && m.pct === null && !/supplementary unit/i.test(m.type) && (appliesTo(m, origin) || m.area === '1011'))
    .map((m) => ({ type: m.type, duty: m.duty, start: m.start }));
  const vat = imp.find((m) => m.type === 'Value added tax' && !m.additionalCode && m.pct !== null);
  return {
    origin,
    thirdCountry: tc ? line('third-country', tc) : null,
    preference: prefs[0] ? line('preference', prefs[0]) : null,
    preferences: prefs.map((m) => line('preference', m)),
    remedies, namedExporters: named, controls, otherCharges,
    vatPct: vat?.pct ?? null,
  };
}

/** Customs duty in percent of the customs value, given whether the preference is secured. Pure. */
export function dutyPct(v: DutyView, preferenceSecured: boolean): { pct: number; lines: DutyLine[] } {
  const base = preferenceSecured && v.preference ? v.preference : v.thirdCountry;
  const lines = [...(base ? [base] : []), ...v.remedies];
  return { pct: Number(lines.reduce((s, l) => s + l.pct, 0).toFixed(4)), lines };
}

// ---------------------------------------------------------------------------
// Rules of origin
// ---------------------------------------------------------------------------

export interface OriginRuleSet {
  heading: string;
  subdivision: string | null;
  /** Alternatives: meeting any one satisfies the rule set */
  rules: string[];
}

export interface OriginScheme {
  code: string;
  title: string;
  countries: string[];
  unilateral: boolean;
  ruleSets: OriginRuleSet[];
  proofs: string[];
}

const strip = (s: string) => s.replace(/<[^>]+>/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/&nbsp;/g, ' ').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();

/** Schemes, rule sets and proofs out of a rules_of_origin_schemes document. Pure. */
export function parseOrigin(body: Json): OriginScheme[] {
  const inc = new Map<string, Json>();
  for (const x of body.included ?? []) inc.set(`${x.type}:${x.id}`, x);
  return (body.data ?? []).map((s: Json) => ({
    code: String(s.id),
    title: String(s.attributes?.title ?? ''),
    countries: (s.attributes?.countries ?? []).map(String),
    unilateral: !!s.attributes?.unilateral,
    ruleSets: (s.relationships?.rule_sets?.data ?? []).map((rs: Json) => {
      const r = inc.get(`${rs.type}:${rs.id}`);
      return {
        heading: strip(String(r?.attributes?.heading ?? '')),
        subdivision: r?.attributes?.subdivision ? strip(String(r.attributes.subdivision)) : null,
        rules: (r?.relationships?.rules?.data ?? []).map((x: Json) => strip(String(inc.get(`${x.type}:${x.id}`)?.attributes?.rule ?? ''))).filter(Boolean),
      };
    }),
    proofs: (s.relationships?.proofs?.data ?? []).map((p: Json) => strip(String(inc.get(`${p.type}:${p.id}`)?.attributes?.summary ?? ''))).filter(Boolean),
  }));
}

export async function readOrigin(service: Service, code: string, country: string): Promise<{ url: string; schemes: OriginScheme[]; fetchedAt: string } | { error: string; url: string }> {
  const url = originUrl(service, code, country);
  try {
    const { body } = await getJson(url);
    return { url, schemes: parseOrigin(body), fetchedAt: new Date().toISOString() };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err), url };
  }
}

/** What the order declares about how the goods are made (example input). */
export interface Making {
  /** e.g. 'cut-and-sewn' (made up from fabric) or 'knitted-to-shape' or 'assembled' */
  construction: string;
  /** Four-digit headings of the materials that do not originate in the exporting country */
  nonOriginatingHeadings: string[];
  /** Value of non-originating materials, % of the ex-works price */
  nonOriginatingPct: number;
  /** Value of all materials, % of the ex-works price */
  allMaterialsPct: number;
}

export interface RuleCheck {
  rule: string;
  /** true met, false not met, null: the desk cannot read this rule (treated as not met) */
  met: boolean | null;
  why: string;
}

const headingRanges = (text: string): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  const t = text.replace(/heading /gi, '').replace(/subheading /gi, '');
  for (const m of t.matchAll(/(\d{4})(?:\s*(?:to|through)\s*(\d{4}))?/g)) {
    const a = Number(m[1]), b = Number(m[2] ?? m[1]);
    if (a >= 100 && b >= a) out.push([a, b]);
  }
  return out;
};

/** One product-specific rule against how the goods are made. Pure; unknown wording gives met: null. */
export function checkRule(rule: string, productHeading: string, mk: Making): RuleCheck {
  const r = rule.toLowerCase();
  const nonOrig = mk.nonOriginatingHeadings;
  const fabricImported = nonOrig.some((h) => /^(50|51|52|53|54|55|58|59|60)/.test(h));
  if (/^knitting and making-up/.test(r)) {
    return { rule, met: !fabricImported, why: fabricImported ? `the fabric (heading ${nonOrig.filter((h) => /^60/.test(h)).join(', ') || nonOrig.join(', ')}) is not knitted in the exporting country` : 'fabric knitted and made up in the exporting country' };
  }
  if (/^manufacture from fabric/.test(r)) {
    const ok = /cut-and-sewn/.test(mk.construction);
    return { rule, met: ok, why: ok ? 'made up (cut and sewn) from fabric in the exporting country; imported fabric is allowed' : `construction "${mk.construction}" is not making up from fabric` };
  }
  const maxNom = r.match(/maxnom\)? cannot exceed (\d+(?:\.\d+)?)%/);
  if (maxNom) {
    const cap = Number(maxNom[1]);
    return { rule, met: mk.nonOriginatingPct <= cap, why: `non-originating materials ${mk.nonOriginatingPct}% of ex-works against a ${cap}% cap` };
  }
  const allMat = r.match(/value of all the materials used does not exceed (\d+(?:\.\d+)?)%/);
  if (allMat) {
    const cap = Number(allMat[1]);
    return { rule, met: mk.allMaterialsPct <= cap, why: `all materials ${mk.allMaterialsPct}% of ex-works against a ${cap}% cap` };
  }
  const buildDown = r.match(/(\d+(?:\.\d+)?)% under the build-down method/);
  if (buildDown) {
    const floor = Number(buildDown[1]);
    const rvc = 100 - mk.nonOriginatingPct;
    return { rule, met: rvc >= floor, why: `regional value content by build-down ${rvc}% (100% less ${mk.nonOriginatingPct}% non-originating) against ${floor}%` };
  }
  if (/^cth:/.test(r)) {
    const bad = nonOrig.filter((h) => h === productHeading);
    return { rule, met: bad.length === 0, why: bad.length ? `non-originating material of the same heading ${productHeading}` : `every non-originating material (${nonOrig.join(', ') || 'none'}) is of another heading than ${productHeading}` };
  }
  if (/^cc:/.test(r)) {
    const bad = nonOrig.filter((h) => h.slice(0, 2) === productHeading.slice(0, 2));
    return { rule, met: bad.length === 0, why: bad.length ? `non-originating material of the same chapter ${productHeading.slice(0, 2)}` : `every non-originating material (${nonOrig.join(', ') || 'none'}) is of another chapter` };
  }
  const change = r.match(/^a change to a good of .*? from any other (chapter|heading)(?:, except from (.*))?$/);
  if (change) {
    const level = change[1]!;
    const sameLevel = nonOrig.filter((h) => (level === 'chapter' ? h.slice(0, 2) === productHeading.slice(0, 2) : h === productHeading));
    const excluded = change[2] ? headingRanges(change[2].split(/, provided|\. provided/)[0]!) : [];
    const hitExcluded = nonOrig.filter((h) => excluded.some(([a, b]) => Number(h) >= a && Number(h) <= b));
    const met = sameLevel.length === 0 && hitExcluded.length === 0;
    return { rule, met, why: met ? `the non-originating materials change ${level} and none is from an excluded heading` : `non-originating material${hitExcluded.length ? ` from excluded heading ${hitExcluded.join(', ')}` : ` of the same ${level}`}` };
  }
  if (/^spinning|^dyeing of yarn|^extrusion/.test(r)) {
    return { rule, met: /knitted-to-shape/.test(mk.construction) && !nonOrig.some((h) => /^(50|51|52|53|54|55)/.test(h)) ? true : false, why: /knitted-to-shape/.test(mk.construction) ? 'knitted to shape' : 'applies to goods knitted to shape; these are not' };
  }
  return { rule, met: null, why: 'wording not read by the desk: a customs specialist must check it' };
}

export interface OriginVerdict {
  scheme: string;
  title: string;
  /** true: a rule set that fits is met; false: every fitting rule set fails; null: not decidable */
  qualifies: boolean | null;
  checks: Array<{ heading: string; subdivision: string | null; checks: RuleCheck[] }>;
  proofs: string[];
}

/** Does `mk` meet a scheme's product-specific rule? Rule sets for knitted-to-shape goods are skipped for cut-and-sewn goods and back. Pure. */
export function originVerdict(s: OriginScheme, productHeading: string, mk: Making): OriginVerdict {
  const fits = (rs: OriginRuleSet) => {
    const sub = (rs.subdivision ?? '').toLowerCase();
    if (!sub) return true;
    const assembled = /sewing together|together or otherwise assembling|obtained by together/.test(sub);
    if (/cut-and-sewn/.test(mk.construction)) return assembled || !/▸ other$|^other$/.test(sub);
    if (/knitted-to-shape/.test(mk.construction)) return !assembled;
    return true;
  };
  const sets = s.ruleSets.filter(fits);
  const checks = sets.map((rs) => ({ heading: rs.heading, subdivision: rs.subdivision, checks: rs.rules.map((r) => checkRule(r, productHeading, mk)) }));
  let qualifies: boolean | null;
  if (checks.length === 0) qualifies = null;
  else if (checks.some((c) => c.checks.some((x) => x.met === true))) qualifies = true;
  else if (checks.every((c) => c.checks.length > 0 && c.checks.every((x) => x.met === false))) qualifies = false;
  else qualifies = null;
  return { scheme: s.code, title: s.title, qualifies, checks, proofs: s.proofs };
}

/**
 * Which origin scheme a tariff preference measure belongs to: a one-country measure to that
 * country's bilateral agreement, a group measure to the scheme of the same name (CPTPP, DCTS
 * comprehensive, DCTS standard/enhanced, GSP). Pure; null when no scheme matches.
 */
export function schemeForPreference(p: DutyLine, origin: string, schemes: OriginVerdict[] , all: OriginScheme[] = []): OriginVerdict | null {
  const byCode = (test: (code: string, title: string) => boolean) => schemes.find((v) => test(v.scheme, v.title)) ?? null;
  if (p.area === origin) {
    return byCode((code, title) => {
      const s = all.find((x) => x.code === code);
      return !/cptpp|dcts|gsp/i.test(code) && (!s || (!s.unilateral && s.countries.length === 1)) && !/Developing|Generalised|Trans-Pacific/i.test(title);
    });
  }
  const n = p.areaName;
  if (/CPTPP|Trans-Pacific/i.test(n)) return byCode((c) => /cptpp/i.test(c));
  if (/Developing Countries Trading Scheme/i.test(n) && /Comprehensive/i.test(n)) return byCode((c, t) => /dcts/i.test(c) && /Comprehensive/i.test(t));
  if (/Developing Countries Trading Scheme/i.test(n)) return byCode((c, t) => /dcts/i.test(c) && /Standard|Enhanced/i.test(t));
  if (/GSP|Generalised/i.test(n)) return byCode((c) => /gsp/i.test(c));
  return null;
}
