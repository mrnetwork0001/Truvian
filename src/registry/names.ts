/**
 * Name and jurisdiction normalisation for the registry miner.
 *
 * Company names are compared on a key that ignores case, accents,
 * punctuation and the spelling of the legal form ("Aktiengesellschaft" and
 * "AG" are the same key), so "Siemens AG" finds "Siemens Aktiengesellschaft"
 * while "Siemens Energy AG" does not. Jurisdictions accept ISO codes,
 * English country names and common aliases, plus US states and Canadian
 * provinces as GLEIF writes them (US-DE, CA-ON).
 */

/** Legal-form spellings mapped to one short token. Longest phrases first. */
const LEGAL_FORMS: Array<[RegExp, string]> = [
  [/\bgesellschaft mit beschrankter haftung\b/g, 'gmbh'],
  [/\bpublic limited company\b/g, 'plc'],
  // Dotted forms reach here letter by letter: "BP P.L.C." is "bp p l c", "Acme L.L.C." is "acme l l c".
  [/\bp l c\b/g, 'plc'],
  [/\bl l c\b/g, 'llc'],
  [/\bl l p\b/g, 'llp'],
  [/\bn v\b/g, 'nv'],
  [/\bb v\b/g, 'bv'],
  [/\bprivate limited company\b/g, 'ltd'],
  [/\bspolka z ograniczona odpowiedzialnoscia\b/g, 'sp zoo'],
  [/\bsp z o o\b/g, 'sp zoo'],
  [/\bspolka akcyjna\b/g, 'sa'],
  [/\bspolecnost s rucenim omezenym\b/g, 'sro'],
  [/\bs r o\b/g, 'sro'],
  [/\bakciova spolecnost\b/g, 'as'],
  [/\ba s\b/g, 'as'],
  [/\bsociete anonyme\b/g, 'sa'],
  [/\bsociete par actions simplifiee\b/g, 'sas'],
  [/\bsociete a responsabilite limitee\b/g, 'sarl'],
  [/\bsociedad anonima\b/g, 'sa'],
  [/\bsocieta per azioni\b/g, 'spa'],
  [/\bs p a\b/g, 'spa'],
  [/\bnaamloze vennootschap\b/g, 'nv'],
  [/\bbesloten vennootschap\b/g, 'bv'],
  [/\baktiengesellschaft\b/g, 'ag'],
  [/\baktiebolaget\b/g, 'ab'],
  [/\baktiebolag\b/g, 'ab'],
  [/\baksjeselskap\b/g, 'as'],
  [/\bjulkinen osakeyhtio\b/g, 'oyj'],
  [/\bosakeyhtio\b/g, 'oy'],
  [/\bincorporated\b/g, 'inc'],
  [/\bcorporation\b/g, 'corp'],
  [/\bcompany\b/g, 'co'],
  [/\blimited\b/g, 'ltd'],
];

const FORM_TOKENS = new Set([
  'gmbh', 'plc', 'ltd', 'sp', 'zoo', 'sa', 'sro', 'as', 'asa', 'sas', 'sarl', 'spa', 'nv', 'bv', 'ag', 'ab', 'oy', 'oyj',
  'inc', 'corp', 'co', 'llc', 'llp', 'lp', 'se', 'kg', 'gmbh co kg', 'ohg', 'ev', 'aps', 'a/s', 'srl', 'sl', 'kft', 'zrt', 'the',
]);

/** Lower-case, accents removed, punctuation to spaces, legal forms shortened. */
export function nameKey(raw: string): string {
  let s = raw
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ø/g, 'o').replace(/Ø/g, 'O').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    // A company being wound up keeps its name with a suffix: "Ecogrow SA en liquidation" is "Ecogrow SA".
    .replace(/ (en|in|i|w|v) (liquidation|liquidazione|liquidaziun|liquidatie|liquidacion|likvidation|likwidacji|likvidaci)$/, '')
    .replace(/ under avvikling$/, '');
  for (const [re, short] of LEGAL_FORMS) s = s.replace(re, short);
  return s.replace(/\s+/g, ' ').trim();
}

/** The name key without legal-form tokens: "siemens ag" -> "siemens". */
export function coreKey(raw: string): string {
  const words = nameKey(raw).split(' ').filter((w) => w && !FORM_TOKENS.has(w));
  return words.join(' ');
}

export type NameMatch = 'exact' | 'same_name_other_form' | 'different';

export function compareNames(given: string, registered: string): NameMatch {
  if (nameKey(given) === nameKey(registered)) return 'exact';
  const a = coreKey(given);
  if (a && a === coreKey(registered)) return 'same_name_other_form';
  return 'different';
}

// ---- jurisdictions ----

const display = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

const COUNTRY_BY_NAME = new Map<string, string>();
for (let a = 65; a <= 90; a++) {
  for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b);
    const name = display.of(code);
    // UK is reserved, not ISO: it shares "United Kingdom" with GB, and GB is what registers use.
    if (name && name !== code && !/^(EU|EZ|UN|UK|QO|XA|XB|ZZ)$/.test(code) && !COUNTRY_BY_NAME.has(nameKey(name))) COUNTRY_BY_NAME.set(nameKey(name), code);
  }
}
const ALIASES: Record<string, string> = {
  uk: 'GB', 'great britain': 'GB', britain: 'GB', england: 'GB', 'england and wales': 'GB', scotland: 'GB', wales: 'GB',
  'northern ireland': 'GB', usa: 'US', 'united states of america': 'US', america: 'US', us: 'US',
  holland: 'NL', 'the netherlands': 'NL', 'czech republic': 'CZ', czechia: 'CZ', 'south korea': 'KR', korea: 'KR',
  russia: 'RU', turkey: 'TR', turkiye: 'TR', uae: 'AE', 'ivory coast': 'CI', 'hong kong sar': 'HK', el: 'GR',
  deutschland: 'DE', germany: 'DE', france: 'FR', norge: 'NO', suomi: 'FI', polska: 'PL', sverige: 'SE', 'cesko': 'CZ',
};

/** Demonyms: how a jurisdiction is often named in a question ("the Norwegian register"). */
const DEMONYMS: Record<string, string> = {
  norwegian: 'NO', british: 'GB', english: 'GB', scottish: 'GB', welsh: 'GB', 'northern irish': 'GB',
  german: 'DE', french: 'FR', danish: 'DK', swedish: 'SE', finnish: 'FI', dutch: 'NL', belgian: 'BE', irish: 'IE', swiss: 'CH',
  australian: 'AU', austrian: 'AT', italian: 'IT', spanish: 'ES', portuguese: 'PT', polish: 'PL', czech: 'CZ', slovak: 'SK',
  hungarian: 'HU', romanian: 'RO', bulgarian: 'BG', greek: 'GR', croatian: 'HR', slovenian: 'SI', estonian: 'EE', latvian: 'LV',
  lithuanian: 'LT', luxembourgish: 'LU', maltese: 'MT', cypriot: 'CY', icelandic: 'IS', canadian: 'CA', american: 'US',
  japanese: 'JP', chinese: 'CN', indian: 'IN', brazilian: 'BR', mexican: 'MX', singaporean: 'SG', korean: 'KR', 'south korean': 'KR',
  israeli: 'IL', turkish: 'TR', russian: 'RU', ukrainian: 'UA', 'south african': 'ZA', 'new zealander': 'NZ', 'new zealand': 'NZ',
  emirati: 'AE', saudi: 'SA', 'saudi arabian': 'SA', argentine: 'AR', argentinian: 'AR', chilean: 'CL',
  colombian: 'CO', peruvian: 'PE', thai: 'TH', vietnamese: 'VN', indonesian: 'ID', malaysian: 'MY', filipino: 'PH',
  nigerian: 'NG', kenyan: 'KE', egyptian: 'EG', moroccan: 'MA', taiwanese: 'TW',
};

/** Register names a jurisdiction hint can name, mapped to the country whose register it is. */
const REGISTERS: Record<string, string> = {
  'companies house': 'GB', 'company house': 'GB', 'uk companies house': 'GB', 'companies house uk': 'GB', 'companies house no': 'GB',
  bronnoysund: 'NO', 'bronnoysund register centre': 'NO', bronnoysundregistrene: 'NO', foretaksregisteret: 'NO', enhetsregisteret: 'NO',
  bolagsverket: 'SE', handelsregister: 'DE', unternehmensregister: 'DE', sirene: 'FR', insee: 'FR', 'registre du commerce': 'FR',
  'recherche entreprises': 'FR', zefix: 'CH', 'commercial register': 'CH', 'swiss commercial register': 'CH',
  kvk: 'NL', 'kamer van koophandel': 'NL', kbo: 'BE', bce: 'BE', 'kruispuntbank van ondernemingen': 'BE',
  cro: 'IE', 'companies registration office': 'IE', prh: 'FI', ytj: 'FI', 'patentti ja rekisterihallitus': 'FI',
  ares: 'CZ', 'obchodni rejstrik': 'CZ', asic: 'AU', 'companies office': 'NZ', edgar: 'US', 'sec edgar': 'US',
  'securities and exchange commission': 'US', 'registro mercantil': 'ES', 'registro delle imprese': 'IT', firmenbuch: 'AT',
  krs: 'PL', 'krajowy rejestr sadowy': 'PL',
};

const US_STATES: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY',
  louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS',
  missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM',
  'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA',
  'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
  virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'district of columbia': 'DC',
};
const CA_PROVINCES: Record<string, string> = {
  ontario: 'ON', quebec: 'QC', 'british columbia': 'BC', alberta: 'AB', manitoba: 'MB', saskatchewan: 'SK', 'nova scotia': 'NS',
  'new brunswick': 'NB', 'newfoundland and labrador': 'NL', 'prince edward island': 'PE',
};

export interface Jurisdiction {
  /** ISO 3166-1 alpha-2 country. */
  country: string;
  /** GLEIF's sub-national jurisdiction (US-DE, CA-ON), when one was named. */
  sub?: string;
  /** How we print it. */
  label: string;
}

/** Parse a jurisdiction; null when it names no known country. */
export function parseJurisdiction(raw: string): Jurisdiction | null {
  const t = raw.trim();
  if (!t) return null;
  const sub = /^(US|CA)[-\s]?([A-Z]{2})$/i.exec(t);
  if (sub) {
    const country = sub[1]!.toUpperCase();
    const code = `${country}-${sub[2]!.toUpperCase()}`;
    return { country, sub: code, label: code };
  }
  const k = nameKey(t).replace(/\b(state of|province of)\b/g, '').replace(/\b(usa|us|united states|canada)\b/g, '').trim();
  if (US_STATES[k]) return { country: 'US', sub: `US-${US_STATES[k]}`, label: `US-${US_STATES[k]}` };
  if (CA_PROVINCES[k]) return { country: 'CA', sub: `CA-${CA_PROVINCES[k]}`, label: `CA-${CA_PROVINCES[k]}` };
  const full = nameKey(t);
  if (/^[a-z]{2}$/.test(full)) {
    const code = full.toUpperCase() === 'EL' ? 'GR' : full.toUpperCase() === 'UK' ? 'GB' : full.toUpperCase();
    if (display.of(code)) return { country: code, label: code };
  }
  const known = (k: string) => ALIASES[k] ?? DEMONYMS[k] ?? REGISTERS[k] ?? COUNTRY_BY_NAME.get(k);
  const direct = known(full);
  if (direct) return { country: direct, label: direct };
  // A phrase naming the jurisdiction, such as "Norwegian register", "Companies House (UK)" or "German Handelsregister":
  // longest phrase first so "companies house" wins over "house".
  const words = full.split(' ');
  for (let n = Math.min(4, words.length); n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const code = known(words.slice(i, i + n).join(' '));
      if (code) return { country: code, label: code };
    }
  }
  return null;
}

export function countryName(code: string): string {
  return display.of(code) ?? code;
}

/** Long and short spellings of a name's legal form, for registers that match names exactly. */
const FORM_SPELLINGS: Array<[RegExp, string[]]> = [
  [/\bAG$/i, ['Aktiengesellschaft']],
  [/\bAktiengesellschaft$/i, ['AG']],
  [/\bGmbH$/i, ['Gesellschaft mit beschränkter Haftung']],
  [/\bAB$/i, ['Aktiebolag', 'Aktiebolaget']],
  [/\bPLC$/i, ['Public Limited Company', 'P.L.C.']],
  [/\bLtd\.?$/i, ['Limited']],
  [/\bLimited$/i, ['Ltd', 'Ltd.']],
  [/\bInc\.?$/i, ['Incorporated', 'Inc', 'Inc.']],
  [/\bIncorporated$/i, ['Inc.', 'Inc']],
  [/\bCorp\.?$/i, ['Corporation']],
  [/\bCorporation$/i, ['Corp.']],
  [/\bS\.?A\.?$/i, ['Société Anonyme', 'Sociedad Anónima']],
  [/\bS\.?p\.?A\.?$/i, ['Società per Azioni']],
  [/\bN\.?V\.?$/i, ['Naamloze Vennootschap']],
  [/\bB\.?V\.?$/i, ['Besloten Vennootschap']],
];

export function nameVariants(name: string): string[] {
  const t = name.replace(/\s+/g, ' ').trim();
  const out = [t];
  for (const [re, alts] of FORM_SPELLINGS) {
    if (re.test(t)) for (const a of alts) out.push(t.replace(re, a));
  }
  // "Aktiebolaget SKF": Swedish companies often lead with the form.
  if (/\bAB$/i.test(t)) out.push(`Aktiebolaget ${t.replace(/\s*\bAB$/i, '')}`);
  return [...new Set(out)];
}
