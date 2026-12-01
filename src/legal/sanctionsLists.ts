/**
 * Screening a name against the four official sanctions lists Truvian fetches
 * itself (OFAC SDN, UK Sanctions List, EU FSF, UN Security Council), as an
 * independent check on the Telegraph sanctions answer. Pure: the runner
 * fetches the files with custody and passes the text in.
 *
 * Two kinds of hit are kept apart, because confusing them is the classic
 * screening error:
 *   - a NAME match: the screened name equals a listed name or alias (or
 *     contains it, or is contained in it, when the shorter has two or more
 *     words);
 *   - a TOKEN hit: only the screened name's most distinctive word appears in
 *     a listed name or alias. A token hit is a candidate a person compares;
 *     it is never reported as a match (the false-positive case).
 */
import type { SanctionsListId } from './jurisdictions.js';

export interface ListEntry {
  id: string;
  /** Primary name and aliases, as listed */
  names: string[];
  /** Programme or regime, as listed */
  programme: string;
}

export interface ParsedList {
  id: SanctionsListId;
  entries: ListEntry[];
  /** The list's own date when the file states one */
  listDate: string | null;
}

export interface ScreenHit { id: string; name: string; programme: string }

export interface ListScreen {
  list: SanctionsListId;
  listDate: string | null;
  entriesScreened: number;
  nameMatches: ScreenHit[];
  /** Entries sharing only the distinctive word (at most 5 kept; the count is complete) */
  tokenHits: ScreenHit[];
  tokenHitCount: number;
  /** The word used for token hits, or null when the name has none of 4+ letters */
  token: string | null;
}

const LEGAL_FORMS = /\b(incorporated|inc|corporation|corp|company|co|limited|ltd|llc|plc|gmbh|ag|sa|bv|nv|pte|pty|lp|llp|ou|oy|ab|as|holdings?|group|the|joint stock|public|open|closed|jsc|pjsc|ojsc|cjsc|ooo|oao|zao)\b/g;

/** Lowercase, accents stripped, punctuation to spaces. Pure. */
export function norm(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** A name without its legal form words: "Payward Europe Solutions Limited" -> "payward europe solutions". Pure. */
export function core(s: string): string {
  return norm(s).replace(LEGAL_FORMS, ' ').replace(/\s+/g, ' ').trim();
}

const phraseIn = (hay: string, needle: string): boolean => needle.length > 0 && ` ${hay} `.includes(` ${needle} `);

/** True when the two names are the same name for screening purposes. Pure. */
export function namesMatch(screened: string, listed: string): boolean {
  const a = core(screened), b = core(listed);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b, longer = shorter === a ? b : a;
  return shorter.split(' ').length >= 2 && phraseIn(longer, shorter);
}

/** The screened name's most distinctive word: its longest word of 4+ letters. Pure. */
export function distinctiveToken(screened: string): string | null {
  const words = core(screened).split(' ').filter((w) => w.length >= 4).sort((x, y) => y.length - x.length || (x < y ? -1 : 1));
  return words[0] ?? null;
}

export function screen(list: ParsedList, name: string): ListScreen {
  const token = distinctiveToken(name);
  const nameMatches: ScreenHit[] = [];
  const tokenAll: ScreenHit[] = [];
  for (const e of list.entries) {
    const hit = e.names.find((n) => namesMatch(name, n));
    if (hit) { nameMatches.push({ id: e.id, name: hit, programme: e.programme }); continue; }
    if (token) {
      const t = e.names.find((n) => phraseIn(norm(n), token));
      if (t) tokenAll.push({ id: e.id, name: t, programme: e.programme });
    }
  }
  return { list: list.id, listDate: list.listDate, entriesScreened: list.entries.length, nameMatches, tokenHits: tokenAll.slice(0, 5), tokenHitCount: tokenAll.length, token };
}

// ---------------------------------------------------------------------------
// Parsers, one per published format (read 2026-12-01)
// ---------------------------------------------------------------------------

/** RFC 4180 CSV rows with a given delimiter (quoted fields may hold delimiters, quotes and newlines). Pure. */
export function csvRows(text: string, delim = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const clean = (s: string | undefined): string => (s ?? '').replace(/^﻿/, '').trim();

/**
 * OFAC SDN.CSV: ent_num, SDN_Name, SDN_Type, Program, ..., Remarks (no header).
 * Aliases are written in the remarks as a.k.a. 'NAME'.
 */
export function parseOfacSdn(text: string): ParsedList {
  const entries: ListEntry[] = [];
  for (const r of csvRows(text)) {
    const id = clean(r[0]);
    if (!/^\d+$/.test(id)) continue;
    const remarks = clean(r[11]);
    const akas = [...remarks.matchAll(/(?:a\.k\.a\.|f\.k\.a\.|n\.k\.a\.)\s*'([^']+)'/gi)].map((m) => m[1]!.trim());
    entries.push({ id: `SDN ${id}`, names: [clean(r[1]), ...akas].filter(Boolean), programme: clean(r[3]).replace(/^-0-$/, '') });
  }
  return { id: 'ofac-sdn', entries, listDate: null };
}

/** UK Sanctions List CSV: a "Report Date: dd-Mon-yyyy" line, then a header; one row per name, grouped by Unique ID. */
export function parseUkList(text: string): ParsedList {
  const rows = csvRows(text);
  const dateLine = clean(rows[0]?.[0]);
  const listDate = dateLine.match(/Report Date:\s*(.+)$/i)?.[1]?.trim() ?? null;
  const header = rows.findIndex((r) => r.some((c) => clean(c) === 'Unique ID'));
  if (header < 0) return { id: 'uk-sanctions-list', entries: [], listDate };
  const h = rows[header]!.map(clean);
  const col = (n: string) => h.indexOf(n);
  const iId = col('Unique ID'), iRegime = col('Regime Name');
  const nameCols = ['Name 6', 'Name 1', 'Name 2', 'Name 3', 'Name 4', 'Name 5'].map(col).filter((i) => i >= 0);
  const byId = new Map<string, ListEntry>();
  for (const r of rows.slice(header + 1)) {
    const id = clean(r[iId]);
    if (!id) continue;
    // Name 6 is the surname or the entity name; Name 1-5 the given names
    const [last, ...given] = nameCols.map((i) => clean(r[i]));
    const full = [...given, last].filter(Boolean).join(' ');
    const e = byId.get(id) ?? { id: `UK ${id}`, names: [], programme: clean(r[iRegime]) };
    if (full && !e.names.includes(full)) e.names.push(full);
    if (last && last !== full && !e.names.includes(last)) e.names.push(last);
    byId.set(id, e);
  }
  return { id: 'uk-sanctions-list', entries: [...byId.values()], listDate };
}

/** EU FSF full CSV (semicolon separated): one row per name alias, grouped by Entity_LogicalId. */
export function parseEuFsf(text: string): ParsedList {
  const rows = csvRows(text, ';');
  const h = (rows[0] ?? []).map(clean);
  const iId = h.indexOf('Entity_LogicalId'), iName = h.indexOf('NameAlias_WholeName'), iProg = h.indexOf('Entity_Regulation_Programme'), iDate = h.indexOf('fileGenerationDate');
  const byId = new Map<string, ListEntry>();
  let listDate: string | null = null;
  for (const r of rows.slice(1)) {
    const id = clean(r[iId]);
    if (!id) continue;
    if (!listDate && iDate >= 0) listDate = clean(r[iDate]) || null;
    const e = byId.get(id) ?? { id: `EU ${id}`, names: [], programme: clean(r[iProg]) };
    const n = clean(r[iName]);
    if (n && !e.names.includes(n)) e.names.push(n);
    byId.set(id, e);
  }
  return { id: 'eu-fsf', entries: [...byId.values()], listDate };
}

/** UN consolidated XML: INDIVIDUAL and ENTITY blocks with DATAID, name parts and aliases. */
export function parseUnXml(text: string): ParsedList {
  const listDate = text.match(/dateGenerated="([^"]+)"/)?.[1] ?? null;
  const entries: ListEntry[] = [];
  const tag = (block: string, t: string) => [...block.matchAll(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`, 'g'))].map((m) => m[1]!.replace(/<[^>]+>/g, '').trim()).filter(Boolean);
  for (const m of text.matchAll(/<(INDIVIDUAL|ENTITY)>([\s\S]*?)<\/\1>/g)) {
    const b = m[2]!;
    const id = tag(b, 'DATAID')[0] ?? tag(b, 'REFERENCE_NUMBER')[0] ?? '';
    const full = ['FIRST_NAME', 'SECOND_NAME', 'THIRD_NAME', 'FOURTH_NAME'].map((t) => tag(b, t)[0] ?? '').filter(Boolean).join(' ');
    const aliases = tag(b, 'ALIAS_NAME');
    entries.push({ id: `UN ${tag(b, 'REFERENCE_NUMBER')[0] ?? id}`, names: [full, ...aliases].filter(Boolean), programme: tag(b, 'UN_LIST_TYPE')[0] ?? '' });
  }
  return { id: 'un-consolidated', entries, listDate };
}

export function parseList(id: SanctionsListId, text: string): ParsedList {
  if (id === 'ofac-sdn') return parseOfacSdn(text);
  if (id === 'uk-sanctions-list') return parseUkList(text);
  if (id === 'eu-fsf') return parseEuFsf(text);
  return parseUnXml(text);
}
