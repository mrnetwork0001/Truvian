/**
 * The primary sources the diligence pack fetches itself, each with custody
 * (custody.ts), and read into the few fields the rules compare. Network here;
 * the readers below the fetchers are pure and tested offline.
 *
 *   GLEIF        api.gleif.org: the LEI record (legal name, jurisdiction,
 *                registry id, entity and LEI status, renewal date) and the
 *                parent relationship or the reason none is reported
 *   Companies    find-and-update.company-information.service.gov.uk: the
 *   House        company page (status, incorporation) and the name search
 *   SEC EDGAR    data.sec.gov submissions: state of incorporation, filings
 *   ESMA         the interim MiCA register of crypto-asset service providers
 *   Sanctions    OFAC SDN, UK Sanctions List, EU FSF, UN consolidated list
 *   Citations    any URL a Telegraph answer cites, fetched to see whether it
 *                resolves and names the entity
 */
import { fetchWithCustody, htmlLines, type Custody } from './custody.js';
import { SANCTIONS_LISTS, type SanctionsListId } from './jurisdictions.js';
import { core, csvRows, parseList, type ParsedList } from './sanctionsLists.js';

// ---------------------------------------------------------------------------
// GLEIF
// ---------------------------------------------------------------------------

export interface GleifRecord {
  lei: string;
  legalName: string;
  jurisdiction: string;
  entityStatus: string;
  registrationStatus: string;
  registeredAs: string | null;
  registeredAt: string | null;
  legalForm: string | null;
  creationDate: string | null;
  lastUpdateDate: string | null;
  nextRenewalDate: string | null;
  legalAddress: string;
  /** The parent the record reports, or the reason it reports none */
  parent: { lei: string; name: string } | { exception: string; reason: string } | null;
}

/** Read GET /lei-records/<lei> (and the parent or its reporting exception). Pure. */
export function readGleif(record: unknown, parent: unknown, exception: unknown): GleifRecord | null {
  const d = (record as { data?: { id?: string; attributes?: any } })?.data;
  const a = d?.attributes;
  if (!d?.id || !a?.entity) return null;
  const e = a.entity, g = a.registration ?? {};
  const pd = (parent as { data?: { id?: string; attributes?: any } })?.data;
  const xd = (exception as { data?: { attributes?: any } })?.data?.attributes;
  const addr = e.legalAddress ?? {};
  return {
    lei: d.id,
    legalName: String(e.legalName?.name ?? ''),
    jurisdiction: String(e.jurisdiction ?? ''),
    entityStatus: String(e.status ?? ''),
    registrationStatus: String(g.status ?? ''),
    registeredAs: e.registeredAs ?? null,
    registeredAt: e.registeredAt?.id ?? null,
    legalForm: e.legalForm?.id ?? null,
    creationDate: e.creationDate ? String(e.creationDate).slice(0, 10) : null,
    lastUpdateDate: g.lastUpdateDate ? String(g.lastUpdateDate).slice(0, 10) : null,
    nextRenewalDate: g.nextRenewalDate ? String(g.nextRenewalDate).slice(0, 10) : null,
    legalAddress: [...(addr.addressLines ?? []), addr.city, addr.region, addr.postalCode, addr.country].filter(Boolean).join(', '),
    parent: pd?.id ? { lei: pd.id, name: String(pd.attributes?.entity?.legalName?.name ?? '') } : xd ? { exception: String(xd.category ?? ''), reason: String(xd.reason ?? '') } : null,
  };
}

export async function fetchGleif(lei: string): Promise<{ record: GleifRecord | null; custody: Custody[] }> {
  const base = `https://api.gleif.org/api/v1/lei-records/${lei}`;
  const [r, p, x] = await Promise.all([fetchWithCustody(base), fetchWithCustody(`${base}/direct-parent`), fetchWithCustody(`${base}/direct-parent-reporting-exception`)]);
  const j = (t: string | null) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
  return { record: readGleif(j(r.text), j(p.text), j(x.text)), custody: [r.custody, p.custody, x.custody] };
}

// ---------------------------------------------------------------------------
// Companies House (England and Wales)
// ---------------------------------------------------------------------------

export interface CompaniesHouseProfile { number: string; name: string | null; status: string | null; type: string | null; incorporated: string | null; registeredOffice: string | null; lastAccounts: string | null; lastConfirmation: string | null }

const after = (lines: string[], label: string): string | null => {
  const i = lines.findIndex((l) => l === label);
  return i >= 0 ? lines[i + 1] ?? null : null;
};

/** Read the company overview page. Pure. */
export function readCompaniesHouse(number: string, html: string): CompaniesHouseProfile {
  const L = htmlLines(html);
  const i = L.findIndex((l) => l === 'Company number');
  const lastAcc = L.findIndex((l) => l === 'Last accounts made up to');
  const lastConf = L.findIndex((l) => l === 'Last statement dated');
  return {
    number,
    name: i > 0 ? L[i - 1] ?? null : null,
    status: after(L, 'Company status'),
    type: after(L, 'Company type'),
    incorporated: after(L, 'Incorporated on'),
    registeredOffice: after(L, 'Registered office address'),
    lastAccounts: lastAcc >= 0 ? L[lastAcc + 1] ?? null : null,
    lastConfirmation: lastConf >= 0 ? L[lastConf + 1] ?? null : null,
  };
}

export interface CompaniesHouseSearch { query: string; results: Array<{ number: string; name: string }>; exact: Array<{ number: string; name: string }> }

/** Read the company name search page: the results on its first page, and those whose name is the query. Pure. */
export function readCompaniesHouseSearch(query: string, html: string): CompaniesHouseSearch {
  const results = [...html.matchAll(/<a[^>]+href="\/company\/([A-Z0-9]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ number: m[1]!, name: m[2]!.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() }));
  const want = core(query);
  return { query, results: results.slice(0, 20), exact: results.filter((r) => core(r.name) === want) };
}

export async function fetchCompaniesHouse(number: string) {
  const r = await fetchWithCustody(`https://find-and-update.company-information.service.gov.uk/company/${number}`);
  return { profile: r.text ? readCompaniesHouse(number, r.text) : null, custody: r.custody };
}

export async function searchCompaniesHouse(name: string) {
  const r = await fetchWithCustody(`https://find-and-update.company-information.service.gov.uk/search/companies?q=${encodeURIComponent(name)}`);
  return { search: r.text ? readCompaniesHouseSearch(name, r.text) : null, custody: r.custody };
}

// ---------------------------------------------------------------------------
// SEC EDGAR
// ---------------------------------------------------------------------------

export interface EdgarProfile { cik: string; name: string; stateOfIncorporation: string | null; businessState: string | null; filings: Array<{ date: string; form: string; accession: string; url: string }> }

/** Read data.sec.gov/submissions/CIK<10 digits>.json. Pure. */
export function readEdgar(cik: string, json: unknown): EdgarProfile | null {
  const d = json as any;
  if (!d?.name) return null;
  const r = d.filings?.recent ?? {};
  const n = Math.min(20, (r.form ?? []).length);
  const filings: EdgarProfile['filings'] = [];
  for (let i = 0; i < n; i++) {
    const acc = String(r.accessionNumber[i]);
    filings.push({ date: String(r.filingDate[i]), form: String(r.form[i]), accession: acc, url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${acc.replace(/-/g, '')}/${acc}-index.htm` });
  }
  return { cik, name: String(d.name), stateOfIncorporation: d.stateOfIncorporation || null, businessState: d.addresses?.business?.stateOrCountry || null, filings };
}

export async function fetchEdgar(cik: string) {
  const padded = cik.padStart(10, '0');
  const r = await fetchWithCustody(`https://data.sec.gov/submissions/CIK${padded}.json`, { accept: 'application/json' });
  let j: unknown = null;
  try { j = r.text ? JSON.parse(r.text) : null; } catch { j = null; }
  return { profile: readEdgar(cik, j), custody: r.custody };
}

// ---------------------------------------------------------------------------
// ESMA interim MiCA register (CASPs)
// ---------------------------------------------------------------------------

export interface CaspRow { lei: string; name: string; authority: string; homeState: string; commercialName: string; authorisedOn: string; services: string; passportedTo: string }

/** Read ESMA's CASPS.csv. Pure. */
export function readEsmaCasps(text: string): CaspRow[] {
  const rows = csvRows(text);
  const h = (rows[0] ?? []).map((c) => c.replace(/^﻿/, '').trim());
  const c = (n: string) => h.indexOf(n);
  return rows.slice(1).filter((r) => r.length > 5).map((r) => ({
    lei: (r[c('ae_lei')] ?? '').trim(),
    name: (r[c('ae_lei_name')] ?? '').trim(),
    authority: (r[c('ae_competentAuthority')] ?? '').trim(),
    homeState: (r[c('ae_homeMemberState')] ?? '').trim(),
    commercialName: (r[c('ae_commercial_name')] ?? '').replace(/�/g, '"').trim(),
    authorisedOn: (r[c('ac_authorisationNotificationDate')] ?? '').trim(),
    services: (r[c('ac_serviceCode')] ?? '').trim(),
    passportedTo: (r[c('ac_serviceCode_cou')] ?? '').trim(),
  }));
}

export const ESMA_CASPS_URL = 'https://www.esma.europa.eu/sites/default/files/2024-12/CASPS.csv';

export async function fetchEsmaCasps() {
  const r = await fetchWithCustody(ESMA_CASPS_URL);
  return { rows: r.text ? readEsmaCasps(r.text) : [], custody: r.custody };
}

// ---------------------------------------------------------------------------
// Sanctions lists
// ---------------------------------------------------------------------------

export async function fetchSanctionsLists(): Promise<Array<{ list: ParsedList | null; custody: Custody }>> {
  const ids = Object.keys(SANCTIONS_LISTS) as SanctionsListId[];
  return Promise.all(ids.map(async (id) => {
    const r = await fetchWithCustody(SANCTIONS_LISTS[id].url, { timeoutMs: 180_000 });
    return { list: r.text ? parseList(id, r.text) : null, custody: r.custody };
  }));
}

// ---------------------------------------------------------------------------
// Citations a Telegraph answer gives
// ---------------------------------------------------------------------------

export interface CitationCheck {
  url: string;
  custody: Custody;
  /** True when the fetched page names the entity (any of the given names, legal form aside) */
  namesEntity: boolean | null;
  outcome: 'verified' | 'resolves-not-naming' | 'unreachable' | 'not-a-url';
}

/** Whether a cited source reads as a URL we can fetch. Pure. */
export function isUrl(s: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(s.trim());
}

/** Does the page text name the entity? Any name's core words, in order. Pure. */
export function textNames(text: string, names: string[]): boolean {
  const hay = ` ${core(text)} `;
  return names.some((n) => {
    const c = core(n);
    return c.length > 0 && hay.includes(` ${c} `);
  });
}

export async function checkCitation(url: string, names: string[]): Promise<CitationCheck> {
  if (!isUrl(url)) {
    return { url, custody: { url, finalUrl: url, fetchedAt: new Date().toISOString(), httpStatus: null, contentType: null, bytes: 0, sha256: null, error: 'not a URL' }, namesEntity: null, outcome: 'not-a-url' };
  }
  const r = await fetchWithCustody(url.trim(), { timeoutMs: 30_000 });
  if (!r.text) return { url, custody: r.custody, namesEntity: null, outcome: 'unreachable' };
  const named = textNames(r.text.slice(0, 2_000_000), names);
  return { url, custody: r.custody, namesEntity: named, outcome: named ? 'verified' : 'resolves-not-naming' };
}
