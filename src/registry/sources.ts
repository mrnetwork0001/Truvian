/**
 * Official company registers, read live. Each adapter returns the register's
 * own records in one shape; the caller picks the matching one.
 *
 *   NO  Brønnøysund Register Centre, Enhetsregisteret (data.brreg.no, NLOD)
 *   FR  INSEE Sirene via recherche-entreprises.api.gouv.fr (Etalab, open licence)
 *   CZ  ARES, Ministry of Finance of the Czech Republic (ares.gov.cz)
 *   FI  PRH / YTJ open data, Finnish Patent and Registration Office (avoindata.prh.fi, CC BY 4.0)
 *   *   GLEIF, the Global LEI Index (api.gleif.org, CC0): every other jurisdiction,
 *       for entities that hold a Legal Entity Identifier
 *
 * "Active" means what each register says: in Norway not deleted, bankrupt or
 * being wound up; in France état administratif A; in Czechia no date of
 * dissolution and an active commercial or business register entry; in
 * Finland no end date, not deregistered from the trade register, not
 * bankrupt or in liquidation; in GLEIF entity status ACTIVE (the legal
 * entity is operating, whatever the state of its LEI renewal).
 */

import { compareNames, nameVariants } from './names.js';

export class UpstreamError extends Error {}

export interface RegistryRecord {
  legal_name: string;
  registration_id: string;
  /** Kind of identifier: "organisasjonsnummer", "SIREN", "IČO", "Business ID", "LEI". */
  id_kind: string;
  active: boolean;
  /** The register's own status words, verbatim where it has them. */
  status: string;
  jurisdiction: string;
  registered_address: string | null;
  incorporated: string | null;
  /**
   * What `incorporated` holds: the date the company was founded or incorporated (the default),
   * or only the date it entered the register, where the register gives no founding date.
   */
  incorporated_kind?: 'incorporated' | 'registered';
  /** Also registered as, e.g. a national number behind an LEI. */
  registered_as?: string | null;
  source: string;
  source_url: string;
}

const UA = 'truvian-registry-miner/1.0 (+https://truvian.xyz)';

async function getJson(url: string, init: RequestInit = {}, okStatuses: number[] = []): Promise<{ status: number; body: any }> {
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok || okStatuses.includes(res.status)) {
        const text = await res.text();
        return { status: res.status, body: text ? JSON.parse(text) : null };
      }
      lastErr = `HTTP ${res.status}`;
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new UpstreamError(`${new URL(url).host} did not answer (${lastErr})`);
}

const clean = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

// ---------------------------------------------------------------- Norway

const BRREG = 'https://data.brreg.no/enhetsregisteret/api/enheter';

export function brregRecord(e: any): RegistryRecord {
  const deleted = Boolean(e.slettedato);
  const flags: string[] = [];
  if (deleted) flags.push(`deleted ${e.slettedato}`);
  if (e.konkurs) flags.push(`bankrupt${e.konkursdato ? ` ${e.konkursdato}` : ''}`);
  if (e.underAvvikling) flags.push(`being wound up${e.underAvviklingDato ? ` ${e.underAvviklingDato}` : ''}`);
  if (e.underTvangsavviklingEllerTvangsopplosning) flags.push('compulsory dissolution');
  const a = e.forretningsadresse ?? e.postadresse;
  const address = a ? [...(a.adresse ?? []), [a.postnummer, a.poststed].filter(Boolean).join(' '), a.land].map(clean).filter(Boolean).join(', ') : null;
  return {
    legal_name: clean(e.navn),
    registration_id: String(e.organisasjonsnummer),
    id_kind: 'organisasjonsnummer',
    active: flags.length === 0,
    status: flags.length ? flags.join('; ') : `registered${e.registrertIForetaksregisteret ? ' in the Register of Business Enterprises' : ''}`,
    jurisdiction: 'NO',
    registered_address: address,
    incorporated: e.stiftelsesdato ?? e.registreringsdatoEnhetsregisteret ?? null,
    incorporated_kind: e.stiftelsesdato ? 'incorporated' : 'registered',
    source: 'Brønnøysund Register Centre (Enhetsregisteret)',
    source_url: `https://data.brreg.no/enhetsregisteret/oppslag/enheter/${e.organisasjonsnummer}`,
  };
}

export async function brregById(orgnr: string): Promise<RegistryRecord | null> {
  const { status, body } = await getJson(`${BRREG}/${orgnr}`, {}, [404, 410]);
  if (status === 404) return null;
  if (status === 410) {
    return {
      ...brregRecord({ ...body, organisasjonsnummer: orgnr, navn: body?.navn ?? '' }),
      active: false,
      status: `deleted${body?.slettedato ? ` ${body.slettedato}` : ''}`,
    };
  }
  return brregRecord(body);
}

export async function brregByName(name: string): Promise<RegistryRecord[]> {
  const { body } = await getJson(`${BRREG}?${new URLSearchParams({ navn: name, size: '20' })}`);
  return (body?._embedded?.enheter ?? []).map(brregRecord);
}

/** Norway's VAT register: is this organisation number registered for MVA? */
export async function brregVat(orgnr: string): Promise<{ found: boolean; vat: boolean; record: RegistryRecord | null }> {
  const { status, body } = await getJson(`${BRREG}/${orgnr}`, {}, [404, 410]);
  if (status !== 200) return { found: false, vat: false, record: null };
  return { found: true, vat: Boolean(body.registrertIMvaregisteret) && !body.slettedato, record: brregRecord(body) };
}

// ---------------------------------------------------------------- France

const SIRENE = 'https://recherche-entreprises.api.gouv.fr/search';

export function sireneRecord(r: any): RegistryRecord {
  const active = r.etat_administratif === 'A';
  return {
    legal_name: clean(r.nom_raison_sociale) || clean(r.nom_complet),
    registration_id: String(r.siren),
    id_kind: 'SIREN',
    active,
    status: active ? 'active (état administratif A)' : `ceased (état administratif ${r.etat_administratif}${r.date_fermeture ? `, closed ${r.date_fermeture}` : ''})`,
    jurisdiction: 'FR',
    registered_address: clean(r.siege?.adresse) || null,
    incorporated: r.date_creation ?? null,
    source: 'INSEE Sirene register (recherche-entreprises.api.gouv.fr)',
    source_url: `https://annuaire-entreprises.data.gouv.fr/entreprise/${r.siren}`,
  };
}

export async function sirene(query: string): Promise<RegistryRecord[]> {
  const { body } = await getJson(`${SIRENE}?${new URLSearchParams({ q: query, per_page: '20' })}`);
  return (body?.results ?? []).map(sireneRecord);
}

// ---------------------------------------------------------------- Czechia

const ARES = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty';

function aresRecord(e: any): RegistryRecord {
  const reg = e.seznamRegistraci ?? {};
  const dissolved = e.datumZaniku ?? null;
  const live = reg.stavZdrojeVr === 'AKTIVNI' || reg.stavZdrojeRes === 'AKTIVNI' || reg.stavZdrojeRzp === 'AKTIVNI';
  const active = !dissolved && live;
  return {
    legal_name: clean(e.obchodniJmeno),
    registration_id: String(e.ico),
    id_kind: 'IČO',
    active,
    status: dissolved ? `dissolved ${dissolved}` : active ? `active (commercial register ${reg.stavZdrojeVr ?? 'n/a'}, statistical register ${reg.stavZdrojeRes ?? 'n/a'})` : `no active register entry (commercial register ${reg.stavZdrojeVr ?? 'n/a'})`,
    jurisdiction: 'CZ',
    registered_address: clean(e.sidlo?.textovaAdresa) || null,
    incorporated: e.datumVzniku ?? null,
    source: 'ARES, Ministry of Finance of the Czech Republic',
    source_url: `https://ares.gov.cz/ekonomicke-subjekty?ico=${e.ico}`,
  };
}

export async function aresById(ico: string): Promise<RegistryRecord | null> {
  const { status, body } = await getJson(`${ARES}/${ico.padStart(8, '0')}`, {}, [404]);
  return status === 404 ? null : aresRecord(body);
}

export async function aresByName(name: string): Promise<RegistryRecord[]> {
  const { body } = await getJson(`${ARES}/vyhledat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ obchodniJmeno: name, pocet: 20 }),
  }, [400]);
  return (body?.ekonomickeSubjekty ?? []).map(aresRecord);
}

// ---------------------------------------------------------------- Finland

const PRH = 'https://avoindata.prh.fi/opendata-ytj-api/v3/companies';

function prhRecord(c: any): RegistryRecord {
  const names: any[] = c.names ?? [];
  const current = names.find((n) => n.type === '1' && !n.endDate) ?? names[0];
  const situations: string[] = (c.companySituations ?? []).map((s: any) => String(s.type));
  const closing = situations.filter((t) => t === 'KONK' || t === 'SELTILA');
  const deregistered = c.tradeRegisterStatus === '4' || Boolean(c.endDate);
  const active = !deregistered && closing.length === 0;
  const addr = (c.addresses ?? []).find((a: any) => a.type === 1) ?? (c.addresses ?? [])[0];
  const post = addr?.postOffices?.find((p: any) => p.languageCode === '3') ?? addr?.postOffices?.[0];
  const address = addr ? [[addr.street, addr.buildingNumber].filter(Boolean).join(' '), [addr.postCode, post?.city].filter(Boolean).join(' ')].map(clean).filter(Boolean).join(', ') : '';
  return {
    legal_name: clean(current?.name),
    registration_id: String(c.businessId?.value),
    id_kind: 'Business ID',
    active,
    status: deregistered ? `deregistered${c.endDate ? ` ${c.endDate}` : ''}` : closing.length ? closing.map((t) => (t === 'KONK' ? 'bankrupt' : 'in liquidation')).join('; ') : 'registered',
    jurisdiction: 'FI',
    registered_address: address || null,
    incorporated: c.businessId?.registrationDate ?? c.registrationDate ?? null,
    incorporated_kind: 'registered',
    source: 'Finnish Patent and Registration Office (PRH/YTJ open data)',
    source_url: `https://tietopalvelu.ytj.fi/yritys/${c.businessId?.value}`,
  };
}

export async function prh(params: { businessId?: string; name?: string }): Promise<RegistryRecord[]> {
  const q = params.businessId ? { businessId: params.businessId } : { name: params.name ?? '' };
  const { status, body } = await getJson(`${PRH}?${new URLSearchParams(q)}`, {}, [404]);
  if (status === 404) return [];
  return (body?.companies ?? []).map(prhRecord);
}

// ---------------------------------------------------------------- GLEIF

const GLEIF = 'https://api.gleif.org/api/v1/lei-records';

/** GLEIF stamps local midnight as UTC (1996-08-27T22:00:00Z for 28 August in Munich). */
function gleifDate(s: unknown): string | null {
  if (typeof s !== 'string' || !s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  if (d.getUTCHours() >= 12) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function gleifRecord(x: any): RegistryRecord {
  const e = x.attributes.entity;
  const a = e.legalAddress ?? {};
  const address = [...(a.addressLines ?? []), [a.postalCode, a.city].filter(Boolean).join(' '), a.country].map(clean).filter(Boolean).join(', ');
  const active = e.status === 'ACTIVE';
  const lei = String(x.attributes.lei);
  return {
    legal_name: clean(e.legalName?.name),
    registration_id: lei,
    id_kind: 'LEI',
    active,
    status: `entity status ${e.status}${e.expiration?.reason ? ` (${e.expiration.reason})` : ''}; LEI registration ${x.attributes.registration?.status ?? 'unknown'}`,
    jurisdiction: e.jurisdiction ?? a.country ?? '',
    registered_address: address || null,
    incorporated: gleifDate(e.creationDate),
    registered_as: e.registeredAs ?? null,
    source: 'GLEIF Global LEI Index',
    source_url: `https://search.gleif.org/#/record/${lei}`,
  };
}

export async function gleifByLei(lei: string): Promise<RegistryRecord | null> {
  const { status, body } = await getJson(`${GLEIF}/${lei}`, {}, [404]);
  return status === 404 || !body?.data ? null : gleifRecord(body.data);
}

/** Search GLEIF by exact legal name, then by full text, then by local registration number. */
export async function gleifSearch(opts: { name?: string; registeredAs?: string; country: string; sub?: string }): Promise<RegistryRecord[]> {
  const where: Record<string, string> = opts.sub ? { 'filter[entity.jurisdiction]': opts.sub } : { 'filter[entity.legalAddress.country]': opts.country };
  const out: RegistryRecord[] = [];
  const seen = new Set<string>();
  const add = (rows: any[]) => { for (const r of rows) { const rec = gleifRecord(r); if (!seen.has(rec.registration_id)) { seen.add(rec.registration_id); out.push(rec); } } };
  const run = async (filter: Record<string, string>) => {
    const { body } = await getJson(`${GLEIF}?${new URLSearchParams({ ...where, ...filter, 'page[size]': '20' })}`);
    add(body?.data ?? []);
  };
  if (opts.registeredAs) await run({ 'filter[entity.registeredAs]': opts.registeredAs });
  if (opts.name) {
    // GLEIF matches legal names exactly (case aside), so try the legal form's other spellings
    // ("Siemens AG" is registered as "Siemens Aktiengesellschaft") before full-text search.
    for (const variant of nameVariants(opts.name)) await run({ 'filter[entity.legalName]': variant });
    await run({ 'filter[fulltext]': opts.name });
  }
  return out;
}

// ---------------------------------------------------------------- United Kingdom

/**
 * Companies House, read from its public service (find-and-update.company-information.service.gov.uk):
 * the company page carries the register's status, dissolution date, incorporation date and
 * registered office. The REST API needs a key; the public pages do not.
 */
const CH = 'https://find-and-update.company-information.service.gov.uk';
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function ukDate(s: string | undefined): string | null {
  const m = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(s ?? '');
  const mi = m ? MONTHS.indexOf(m[2]!.toLowerCase()) : -1;
  return m && mi >= 0 ? `${m[3]}-${String(mi + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : null;
}

const decodeHtml = (s: string) => s
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

async function getText(url: string, okStatuses: number[] = []): Promise<{ status: number; text: string }> {
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(20_000) });
      if (res.ok || okStatuses.includes(res.status)) return { status: res.status, text: await res.text() };
      lastErr = `HTTP ${res.status}`;
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new UpstreamError(`${new URL(url).host} did not answer (${lastErr})`);
}

/** Normalises a Companies House number: 8 characters, digits left-padded ("3877937" -> "03877937"). */
export function ukCompanyNumber(raw: string): string | null {
  const s = raw.replace(/[\s.\-/]/g, '').toUpperCase();
  if (/^\d{1,8}$/.test(s)) return s.padStart(8, '0');
  if (/^[A-Z]{2}\d{1,6}$/.test(s)) return s.slice(0, 2) + s.slice(2).padStart(6, '0');
  return null;
}

export async function companiesHouseById(number: string): Promise<RegistryRecord | null> {
  const url = `${CH}/company/${encodeURIComponent(number)}`;
  const { status, text } = await getText(url, [404]);
  if (status === 404) return null;
  const pick = (re: RegExp) => { const m = re.exec(text); return m ? decodeHtml(m[1]!) : ''; };
  const name = pick(/<h1 class="heading-xlarge"[^>]*>([\s\S]*?)<\/h1>/);
  if (!name) throw new UpstreamError(`Companies House page for ${number} could not be read`);
  const statusWords = pick(/id="company-status"[^>]*>([\s\S]*?)<\/dd>/);
  const endLabel = pick(/id="cessation-date-label"[^>]*>([\s\S]*?)<\/dt>/);
  const endDate = ukDate(pick(/id="cessation-date"[^>]*>([\s\S]*?)<\/dd>/));
  const type = pick(/id="company-type-value"[^>]*>([\s\S]*?)<\/span>/);
  const active = /^active\b/i.test(statusWords);
  return {
    legal_name: name,
    registration_id: number,
    id_kind: 'Companies House company number',
    active,
    status: [statusWords || 'unknown', endLabel && endDate ? `${endLabel.toLowerCase()} ${endDate}` : '', type].filter(Boolean).join('; '),
    jurisdiction: 'GB',
    registered_address: pick(/id="roa-address"[^>]*>([\s\S]*?)<\/span>/) || null,
    incorporated: ukDate(pick(/id="company-creation-date"[^>]*>([\s\S]*?)<\/dd>/)),
    source: 'Companies House (UK register of companies)',
    source_url: url,
  };
}

export async function companiesHouseByName(name: string): Promise<RegistryRecord[]> {
  const { text } = await getText(`${CH}/search/companies?${new URLSearchParams({ q: name })}`);
  const found: { number: string; title: string }[] = [];
  for (const m of text.matchAll(/<li class="type-company">[\s\S]*?href="\/company\/([A-Z0-9]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    found.push({ number: m[1]!, title: decodeHtml(m[2]!) });
  }
  // Read the register entry of every candidate with the same name (at most 5); the rest only feed the "closest" hint.
  const same = found.filter((f) => compareNames(name, f.title) !== 'different').slice(0, 5);
  const records = (await Promise.all(same.map((f) => companiesHouseById(f.number)))).filter((r): r is RegistryRecord => r !== null);
  const rest = found.filter((f) => !same.includes(f)).slice(0, 5).map((f) => ({
    legal_name: f.title, registration_id: f.number, id_kind: 'Companies House company number', active: false, status: 'not read',
    jurisdiction: 'GB', registered_address: null, incorporated: null, source: 'Companies House (UK register of companies)', source_url: `${CH}/company/${f.number}`,
  }));
  return [...records, ...rest];
}

// ---------------------------------------------------------------- Switzerland

/**
 * Zefix, the Swiss Federal Commercial Registry index (www.zefix.ch), deleted companies included.
 * Status words: EXISTIEREND (registered), AUFGELOEST (dissolved, being wound up), GELOESCHT (deleted).
 */
const ZEFIX = 'https://www.zefix.ch/ZefixREST/api/v1/firm';
const ZEFIX_STATUS: Record<string, string> = { EXISTIEREND: 'registered', AUFGELOEST: 'dissolved (being wound up)', GELOESCHT: 'deleted from the register' };
const LIQUIDATION = /\b(en liquidation|in liquidation|in liquidazione|in liquidaziun)\b/i;

export function zefixRecord(f: any): RegistryRecord {
  const liquidation = LIQUIDATION.test(f.name ?? '');
  const words = ZEFIX_STATUS[f.status] ?? String(f.status ?? 'unknown').toLowerCase();
  const a = f.address;
  const address = a ? [[a.street, a.houseNumber].filter(Boolean).join(' '), a.addon, a.poBox, [a.swissZipCode, a.town].filter(Boolean).join(' '), a.country].map(clean).filter(Boolean).join(', ') : null;
  return {
    legal_name: clean(f.name),
    registration_id: f.uidFormatted ?? f.uid,
    id_kind: 'UID',
    active: f.status === 'EXISTIEREND' && !liquidation,
    status: `${words}${f.deleteDate ? ` ${f.deleteDate}` : ''}${liquidation && f.status === 'EXISTIEREND' ? '; in liquidation' : ''} (Zefix status ${f.status})`,
    jurisdiction: 'CH',
    registered_address: address || (f.legalSeat ? `${clean(f.legalSeat)}, CH` : null),
    incorporated: null,
    registered_as: f.chidFormatted ?? null,
    source: 'Zefix, Swiss Federal Commercial Registry index',
    source_url: f.cantonalExcerptWeb ?? `https://www.zefix.ch/en/search/entity/list/firm/${f.ehraid}`,
  };
}

export async function zefixSearch(query: string): Promise<RegistryRecord[]> {
  const { status, body } = await getJson(`${ZEFIX}/search.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: query, languageKey: 'en', maxEntries: 20, deletedFirms: true }),
  }, [404]);
  if (status === 404) return [];
  const list: any[] = body?.list ?? [];
  const isUid = /^CHE/i.test(query.trim());
  const same = list.filter((f) => isUid || compareNames(query, f.name ?? '') !== 'different').slice(0, 5);
  const detailed = await Promise.all(same.map(async (f) => {
    const d = await getJson(`${ZEFIX}/${f.ehraid}.json`, {}, [404]);
    return zefixRecord(d.status === 200 && d.body ? { ...f, ...d.body } : f);
  }));
  return [...detailed, ...list.filter((f) => !same.includes(f)).slice(0, 5).map(zefixRecord)];
}
