/**
 * Builds src/nvidia/language-names.ts: what other languages call the translation miners'
 * languages ("Inggris", "inglés", "英語"), and the names of languages the miners do not
 * translate that contain one of those ("Ottoman Turkish", "Tiếng Hà Lan (Nam Phi)"). From
 *   Unicode CLDR, read from the ICU inside Node (Intl.DisplayNames); the file says which version;
 *   src/nvidia/names/additions.json, common names CLDR leaves out, each checked in review;
 *   src/nvidia/names/review.json, the decisions of the audit across languages.
 * Deterministic: the same Node and inputs give a byte-identical file. Stops without writing
 * when an input is wrong (an unknown language code, a removal that matches nothing).
 *   npm run build:language-names             write the file
 *   npm run build:language-names -- --check  exit 1 if the file is not what the inputs give
 *   npm run build:language-names -- --verbose  list every drop, conflict and clash
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGUAGES, exactKey, fold, keysFor, wordsOf } from '../nvidia/languages.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(ROOT, 'src/nvidia/language-names.ts');
const INPUTS = resolve(ROOT, 'src/nvidia/names');
const CHECK = process.argv.includes('--check');
const VERBOSE = process.argv.includes('--verbose');

type Block = Record<string, string[]>;
const CODES = LANGUAGES.map((l) => l.code);
const known = new Set(CODES);

// --- Unicode CLDR, from Node's ICU

/**
 * Varieties written in the standard language of one the miners translate, which a request may
 * name for that language: Arabic dialects, Swiss German and other German dialects, Cajun French,
 * West Flemish, Jutish, Fiji Hindi. Their names are filed under it, not refused.
 */
const VARIETIES_OF_OURS: Record<string, string[]> = {
  ar: ['ars', 'shu', 'arq', 'arz', 'ary', 'aeb', 'ajt', 'apc', 'ajp', 'acm', 'afb', 'ayl', 'apd', 'acx', 'aec', 'ayh', 'ayn', 'ssh', 'adf', 'auz', 'avl', 'ayp', 'abh', 'acq', 'abv', 'acw'],
  de: ['gsw', 'bar', 'pfl', 'sli', 'wae', 'vmf', 'ksh', 'swg', 'sxu'],
  fr: ['frc'],
  nl: ['vls', 'zea'],
  da: ['jut'],
  it: ['egl', 'pms', 'rgn'],
  es: ['ext'],
  hi: ['hif'],
};

/**
 * Each of the miners' codes, and the CLDR codes whose names mean that language: its regional
 * forms ("American English", "Canadian French", "Flemish") and the varieties above.
 */
const TARGETS: Record<string, string[]> = {
  en: ['en', 'en-US', 'en-GB', 'en-AU', 'en-CA'], de: ['de', 'de-AT', 'de-CH'], fr: ['fr', 'fr-CA', 'fr-CH'], es: ['es'],
  'es-us': ['es-419', 'es-MX'], 'es-es': ['es-ES'], it: ['it'], pt: ['pt'], 'pt-br': ['pt-BR'], 'pt-pt': ['pt-PT'], nl: ['nl', 'nl-BE'],
  pl: ['pl'], cs: ['cs'], sk: ['sk'], sl: ['sl'], hr: ['hr'], hu: ['hu'], ro: ['ro'], bg: ['bg'], el: ['el'], da: ['da'], sv: ['sv'],
  no: ['no', 'nb'], fi: ['fi'], et: ['et'], lv: ['lv'], lt: ['lt'], ru: ['ru'], uk: ['uk'], tr: ['tr'], ar: ['ar', 'ar-001'], hi: ['hi'],
  'zh-cn': ['zh', 'zh-Hans', 'zh-CN', 'zh-SG'], 'zh-tw': ['zh-Hant', 'zh-TW', 'zh-HK'], ja: ['ja'], ko: ['ko'], vi: ['vi'],
  th: ['th'], id: ['id'],
};
for (const [code, varieties] of Object.entries(VARIETIES_OF_OURS)) TARGETS[code]!.push(...varieties);

/**
 * Widely used languages the miners do not translate, whose names stop a request that names one
 * apart from one of the miners' languages ("English and Hebrew", "anglais en hébreu"). Latin's
 * Italian name, "latino", is left out: it also means Latin American ("español latino").
 */
const WIDELY_USED = ['he', 'fa', 'ur', 'bn', 'sw', 'fil', 'tl', 'ca', 'sr', 'bs', 'ms', 'ta', 'te', 'mr', 'gu', 'pa', 'ml', 'kn', 'ne',
  'si', 'my', 'km', 'lo', 'am', 'af', 'sq', 'mk', 'is', 'ga', 'cy', 'eu', 'gl', 'hy', 'ka', 'az', 'kk', 'uz', 'mn', 'be', 'yi', 'ku', 'ps',
  'eo', 'jv', 'su', 'ha', 'yo', 'ig', 'zu', 'xh', 'so', 'mt', 'lb', 'tg', 'ky', 'tk', 'tt', 'ug', 'bo', 'mi', 'haw', 'sm', 'yue',
  'la', 'sa', 'oc', 'br', 'co', 'fy', 'gd', 'qu', 'gn', 'ht', 'fo', 'rm', 'sd', 'rw', 'mg', 'sn', 'st', 'tn', 'wo', 'ln', 'om', 'ti', 'dv',
  'as', 'or', 'ceb', 'hmn', 'fj', 'to', 'kl', 'iu', 'nv', 'chr', 'lad', 'tlh', 'ny', 'ckb', 'ba', 'cv', 'ce', 'os', 'sco'];
/**
 * Their names CLDR does not give (it calls Tagalog "Filipino" and Persian only "Persian"), in English and in the languages
 * requests are written in ("ペルシャ語" beside CLDR's "ペルシア語", Spanish "tagalo", Swedish "somalisk", Thai "ฮีบรู" beside "ฮิบรู"),
 * and the names left out.
 */
const WIDELY_USED_ALSO = ['Tagalog', 'Pilipino', 'Farsi', 'ペルシャ語', 'タガログ語', '타갈로그어', 'tagalo', 'Tagalogca', 'bengaliska', 'somalisk',
  'tiếng Bengal', 'تاغالوغية', 'ฮีบรู'];
const WIDELY_USED_NOT = new Set(['latino', 'latina']);

/**
 * Who writes the names, as [the key the file uses, the CLDR locale read]. The languages the
 * miners translate, and Malay, have checked additions; the others have CLDR's names only.
 */
const CORE: Array<[string, string]> = [
  ['en', 'en'], ['fr', 'fr'], ['fr', 'fr-CA'], ['es', 'es'], ['es', 'es-419'], ['it', 'it'], ['pt', 'pt'], ['pt', 'pt-PT'], ['ro', 'ro'],
  ['de', 'de'], ['nl', 'nl'], ['sv', 'sv'], ['da', 'da'], ['no', 'nb'], ['fi', 'fi'], ['et', 'et'], ['hu', 'hu'], ['lv', 'lv'], ['lt', 'lt'],
  ['el', 'el'], ['ru', 'ru'], ['uk', 'uk'], ['bg', 'bg'], ['pl', 'pl'], ['cs', 'cs'], ['sk', 'sk'], ['sl', 'sl'], ['hr', 'hr'],
  ['zh-Hans', 'zh'], ['zh-Hant', 'zh-Hant'], ['zh-Hant', 'zh-Hant-HK'], ['ja', 'ja'], ['ko', 'ko'],
  ['tr', 'tr'], ['ar', 'ar'], ['hi', 'hi'], ['vi', 'vi'], ['th', 'th'], ['id', 'id'], ['ms', 'ms'],
];
const EXTRA: Array<[string, string]> = [
  ['he', 'he'], ['fa', 'fa'], ['ur', 'ur'], ['bn', 'bn'], ['sw', 'sw'], ['fil', 'fil'], ['ca', 'ca'], ['sr', 'sr'], ['sr-Latn', 'sr-Latn'],
];
/** The additions' writer keys that the file merges into another. */
const MERGE: Record<string, string> = { 'pt-BR': 'pt', 'pt-PT': 'pt' };
/** The order of the writers in the file. */
const ORDER = ['de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'cs', 'sk', 'sl', 'hr', 'hu', 'ro', 'bg', 'el', 'da', 'sv', 'no', 'fi', 'et', 'lv', 'lt',
  'ru', 'uk', 'tr', 'ar', 'hi', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'vi', 'th', 'id', 'ms', 'en', 'he', 'fa', 'ur', 'bn', 'sw', 'fil', 'ca', 'sr', 'sr-Latn'];

/** A locale's two kinds of language names, standard ("Spanish (Mexico)") and dialect ("Mexican Spanish"). */
function displayNames(locale: string): Intl.DisplayNames[] {
  if (!Intl.DisplayNames.supportedLocalesOf([locale]).length) throw new Error(`Node's ICU has no CLDR data for ${locale}`);
  return (['standard', 'dialect'] as const).map((languageDisplay) => new Intl.DisplayNames([locale], { type: 'language', languageDisplay, fallback: 'none' }));
}

/** The names some CLDR codes have in a locale, each once and never the code itself. */
function cldrNames(names: Intl.DisplayNames[], codes: string[]): string[] {
  const out = new Set<string>();
  for (const code of codes) {
    for (const dn of names) {
      const name = dn.of(code);
      if (name && name.toLowerCase() !== code.toLowerCase()) out.add(name.normalize('NFC'));
    }
  }
  return [...out];
}

/** The CLDR codes whose names are the miners' languages, which the list of other languages leaves out. */
const OURS = ['en', 'de', 'fr', 'es', 'es-419', 'es-MX', 'es-ES', 'it', 'pt', 'pt-BR', 'pt-PT', 'nl', 'pl', 'cs', 'sk', 'sl', 'hr', 'hu', 'ro',
  'bg', 'el', 'da', 'sv', 'no', 'nb', 'fi', 'et', 'lv', 'lt', 'ru', 'uk', 'tr', 'ar', 'ar-001', 'hi', 'zh', 'zh-Hans', 'zh-Hant', 'ja', 'ko',
  'vi', 'th', 'id', 'cmn', 'arb', 'lvs', 'ekk'];

/** Every two- and three-letter code CLDR names in English, less the miners' languages. */
function otherCodes(): string[] {
  const en = displayNames('en');
  const ourNames = new Set(OURS.flatMap((c) => en.map((dn) => dn.of(c)).filter((n): n is string => !!n)));
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const out: string[] = [];
  for (const a of letters) {
    for (const b of letters) {
      for (const code of [a + b, ...[...letters].map((c) => a + b + c)]) {
        const name = en[0]!.of(code);
        if (!name || name.toLowerCase() === code || ourNames.has(name) || OURS.includes(code)) continue;
        out.push(code);
      }
    }
  }
  return out;
}

// --- the claims: which language each name names, from where

interface Claim { writer: string; target: string; form: string; tier: number; source: string }
const claims: Claim[] = [];
const problems: string[] = [];
const short: string[] = []; // one-letter names, too short to match safely

function claim(writer: string, target: string, form: unknown, tier: number, source: string): void {
  if (!known.has(target)) { problems.push(`${source}: unknown language ${writer}/${target}`); return; }
  if (typeof form !== 'string' || !form.trim()) { problems.push(`${source}: empty name at ${writer}/${target}`); return; }
  const name = form.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!keysFor(name).exact.length) {
    if ([...name].length === 1) short.push(`${writer}/${target} ${name} [${source}]`);
    else problems.push(`${source}: a name with no usable key at ${writer}/${target}: ${JSON.stringify(form)}`);
    return;
  }
  claims.push({ writer: MERGE[writer] ?? writer, target, form: name, tier, source });
}

const missing = CODES.filter((c) => !TARGETS[c]);
if (missing.length || Object.keys(TARGETS).length !== CODES.length) throw new Error(`TARGETS and the table disagree: ${missing.join(', ')}`);

// tier 0: the table; 1: CLDR, written in the miners' languages and Malay; 2: the checked additions; 3: CLDR, other writers
for (const l of LANGUAGES) for (const a of l.aliases) claims.push({ writer: '(table)', target: l.code, form: a, tier: 0, source: 'table' });
const readers = (list: Array<[string, string]>) => list.map(([writer, locale]) => ({ writer, names: displayNames(locale) }));
for (const { writer, names } of readers(CORE)) for (const target of CODES) for (const n of cldrNames(names, TARGETS[target]!)) claim(writer, target, n, 1, 'cldr');
const additions = JSON.parse(readFileSync(resolve(INPUTS, 'additions.json'), 'utf8')) as { names: Record<string, Block> };
for (const [writer, block] of Object.entries(additions.names)) {
  for (const [target, names] of Object.entries(block)) {
    if (!Array.isArray(names)) { problems.push(`additions.json: ${writer}/${target} is not a list`); continue; }
    for (const n of names) claim(writer, target, n, 2, 'additions');
  }
}
for (const { writer, names } of readers(EXTRA)) for (const target of CODES) for (const n of cldrNames(names, TARGETS[target]!)) claim(writer, target, n, 3, 'cldr');

// --- the audit's decisions
const review = JSON.parse(readFileSync(resolve(INPUTS, 'review.json'), 'utf8')) as {
  remove: Record<string, string>; asWritten: Record<string, string>; notTranslated: Record<string, Record<string, string>>;
};

// remove: a key as written whose every claim goes, wherever it comes from
const removed: string[] = [];
const removesUsed = new Set<string>();
for (let i = claims.length - 1; i >= 0; i--) {
  const c = claims[i]!;
  const hit = keysFor(c.form).exact.find((k) => k in review.remove);
  if (!hit) continue;
  if (c.tier === 0) { problems.push(`review.json removes ${hit}, a name in the table (${c.form})`); continue; }
  removesUsed.add(hit);
  removed.push(`${c.writer}/${c.target} ${c.form} [${c.source}]: ${review.remove[hit]}`);
  claims.splice(i, 1);
}
for (const k of Object.keys(review.remove)) if (!removesUsed.has(k)) problems.push(`review.json removes ${k}, which no name has`);

// A key two languages claim as written goes to the lowest tier if one language holds it there, or to the
// generic language over its own varieties (es over es-us), else to nobody; every losing claim is dropped whole.
const GENERIC: Record<string, string> = { 'es-us': 'es', 'es-es': 'es', 'pt-br': 'pt', 'pt-pt': 'pt', 'zh-tw': 'zh-cn' };
const byKey = new Map<string, Claim[]>();
for (const c of claims) for (const k of keysFor(c.form).exact) (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(c);
const losers = new Set<Claim>();
const conflicts: string[] = [];
for (const [k, cs] of byKey) {
  const targets = [...new Set(cs.map((c) => c.target))];
  if (targets.length < 2) continue;
  const min = Math.min(...cs.map((c) => c.tier));
  const top = [...new Set(cs.filter((c) => c.tier === min).map((c) => c.target))];
  const winner = top.length === 1 ? top[0]! : top.find((x) => top.every((y) => y === x || GENERIC[y] === x)) ?? null;
  for (const c of cs) if (c.target !== winner) losers.add(c);
  conflicts.push(`${k}: ${targets.join(' / ')} -> ${winner ?? 'nobody'} | ${cs.map((c) => `${c.writer}:${c.target}:${c.form}[${c.tier}]`).join(', ')}`);
}

// the names kept, by writer and language, each once, less those the table already has
const tableKeys = new Map<string, string>();
for (const l of LANGUAGES) for (const a of l.aliases) tableKeys.set(exactKey(a), l.code);
const out = new Map<string, Map<string, string[]>>();
const seen = new Set<string>();
const survivors: Claim[] = [];
let kept = 0;
for (const c of claims) {
  if (losers.has(c)) continue;
  if (c.tier === 0) { survivors.push(c); continue; }
  const key = exactKey(c.form);
  if (tableKeys.get(key) === c.target) continue;
  const id = `${c.writer}|${c.target}|${key}`;
  if (seen.has(id)) continue;
  seen.add(id);
  survivors.push(c);
  if (!ORDER.includes(c.writer)) problems.push(`a writer not in ORDER: ${c.writer}`);
  const w = out.get(c.writer) ?? out.set(c.writer, new Map()).get(c.writer)!;
  (w.get(c.target) ?? w.set(c.target, []).get(c.target)!).push(c.form);
  kept++;
}

// folded keys two languages share among the names kept: the matcher lets those match only as written
const byFolded = new Map<string, Set<string>>();
const foldedBy = new Map<string, string[]>();
for (const c of survivors) {
  for (const k of keysFor(c.form).folded) {
    (byFolded.get(k) ?? byFolded.set(k, new Set()).get(k)!).add(c.target);
    (foldedBy.get(k) ?? foldedBy.set(k, []).get(k)!).push(`${c.writer}:${c.target}:${c.form}`);
  }
}
const sharedFolded = [...byFolded].filter(([, ts]) => ts.size > 1).map(([k]) => `${k}: ${foldedBy.get(k)!.join(', ')}`);
for (const k of Object.keys(review.asWritten)) if (!byFolded.has(k)) problems.push(`review.json asWritten ${k} is no folded key of any name kept`);

// --- names of languages the miners do not translate in which one of the names above appears ("Ottoman Turkish",
// "Tiếng Hà Lan (Nam Phi)" for Afrikaans): they resolve to no language. Except the varieties of theirs above.
const accepted = new Set(Object.values(VARIETIES_OF_OURS).flat());
const ourExact = new Set<string>();
const ourFolded = new Set<string>();
for (const c of survivors) { const k = keysFor(c.form); for (const x of k.exact) ourExact.add(x); for (const x of k.folded) ourFolded.add(x); }
// Chinese, Japanese and Thai write a name onto the words around it, and the matcher splits one of theirs off wherever it
// stands ("翻译成英文"); so in those scripts a name holding one of theirs anywhere ("古英语", Old English; "阿法文", Afar) is
// listed, and kept whole.
const unspaced = [...ourExact].filter((k) => /^\p{Script=Han}{2,}$/u.test(k) || /^ภาษา[\u0e00-\u0e7f]+$/u.test(k));
const containsOurs = (name: string) => {
  const words = wordsOf(exactKey(name));
  for (let a = 0; a < words.length; a++) {
    for (let b = a + 1; b <= words.length; b++) {
      const gram = words.slice(a, b).join(' ');
      if (ourExact.has(gram) || ourFolded.has(fold(gram))) return true;
    }
  }
  const whole = name.normalize('NFKC').toLowerCase().normalize('NFC');
  return unspaced.some((k) => whole.includes(k));
};
/**
 * The spellings a request may give a name written without spaces, CLDR's first: a Chinese or Japanese one in Han characters with
 * each of 文, 語 and 语 for its last character ("愛爾蘭文", "愛爾蘭語", "愛爾蘭语"), and a Thai one with the word for "language" before it
 * ("ฮิบรู", "ภาษาฮิบรู"; "อังกฤษโบราณ", "ภาษาอังกฤษโบราณ").
 */
const spellings = (name: string): string[] => {
  const n = name.normalize('NFC');
  if (/^\p{Script=Han}{2,}$/u.test(n) && /[文語语]$/.test(n)) return [n, ...['文', '語', '语'].map((c) => n.slice(0, -1) + c).filter((v) => v !== n)];
  if (/^[\u0e00-\u0e7f]+$/u.test(n) && !n.startsWith('ภาษา')) return [n, `ภาษา${n}`];
  return [n];
};
const others = otherCodes();
const deny = new Map<string, Map<string, string>>(); // writer -> exact key -> name
const denyCodes = new Map<string, number>();
const denyClash: string[] = [];
for (const { writer, names } of readers([...CORE, ...EXTRA])) {
  for (const code of others) {
    if (accepted.has(code)) continue;
    for (const cldrName of cldrNames(names, [code])) {
      for (const name of spellings(cldrName)) {
        if (!containsOurs(name)) continue;
        const clash = keysFor(name, false).exact.find((k) => ourExact.has(k));
        if (clash) { if (name === cldrName) denyClash.push(`${writer}:${code} ${name} (= ${clash})`); continue; }
        const w = deny.get(writer) ?? deny.set(writer, new Map()).get(writer)!;
        if (!w.has(exactKey(name))) { w.set(exactKey(name), name); denyCodes.set(code, (denyCodes.get(code) ?? 0) + 1); }
      }
    }
  }
}
// names CLDR does not have, added on review
for (const [writer, names] of Object.entries(review.notTranslated)) {
  for (const name of Object.keys(names)) {
    const clash = keysFor(name, false).exact.find((k) => ourExact.has(k));
    if (clash) { problems.push(`review.json notTranslated ${writer}:${name} is also one of the miners' (${clash})`); continue; }
    (deny.get(writer) ?? deny.set(writer, new Map()).get(writer)!).set(exactKey(name), name);
    denyCodes.set('(review)', (denyCodes.get('(review)') ?? 0) + 1);
  }
}
for (const w of deny.keys()) if (!ORDER.includes(w)) problems.push(`a not-translated writer not in ORDER: ${w}`);
const denyCount = [...deny.values()].reduce((n, m) => n + m.size, 0);

// --- the names of widely used languages the miners do not translate, folded, less any that is also one of theirs
const otherNames = new Set<string>();
const otherClash: string[] = [];
const addOther = (label: string, given: string) => {
  for (const name of spellings(given)) {
    for (const key of keysFor(name).folded) {
      if (WIDELY_USED_NOT.has(key)) continue;
      if (ourFolded.has(key) || ourExact.has(key)) { if (name === given) otherClash.push(`${label} ${name} (= ${key})`); continue; }
      otherNames.add(key);
    }
  }
};
for (const { writer, names } of readers([...CORE, ...EXTRA])) for (const code of WIDELY_USED) for (const name of cldrNames(names, [code])) addOther(`${writer}:${code}`, name);
for (const name of WIDELY_USED_ALSO) addOther('en:(also)', name);

// --- CLDR's names of places, in any of the languages above, that hold a name of one of the miners' languages or of
// a widely used one: "China", "South Korea", "Inggris Raya", "Tiongkok", "Ireland", "Latin America". Whole and folded.
// A request naming another language with one of them in brackets ("Tibetan (China)", "Ainu (Japan)") is not asking
// for the language it spells; "Brazil (French)" asks for French, and "English in Japan" for English. A code in a
// place's name is a word there ("Asie de l'Ouest"). Not a place that is one of the table's own names: "Suomi" and
// "Eesti" are Finnish and Estonian first.
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const M49 = ['001', '002', '003', '005', '009', '011', '013', '014', '015', '017', '018', '019', '021', '029', '030', '034', '035', '039',
  '053', '054', '057', '061', '142', '143', '145', '150', '151', '154', '155', '202', '419'];
const regionCodes = [...[...letters].flatMap((a) => [...letters].map((b) => a + b)), ...M49];
/**
 * Names English uses for places that CLDR names otherwise, and regions CLDR does not name whose names are also names of languages
 * ("English in Catalonia", "English in Bavaria", Indonesian "Jawa" and "Skotlandia").
 */
const PLACES_ALSO = ['Czech Republic', 'Slovak Republic', 'Republic of Korea', 'Korea', 'Holland', 'Russian Federation', 'Mainland China',
  'England', 'Scotland', 'Wales', 'Northern Ireland', 'Great Britain', 'Britain', 'Catalonia', 'Galicia', 'Galisia', 'Corsica', 'Korsika',
  'Hawaii', 'Havai', 'Havaí', 'Tibet', 'Tiibet', 'Gujarat', 'Assam', 'Bavaria', 'Jawa', 'Java', 'Sunda', 'Occitania', 'Ositania', 'Persia',
  'Kanton', 'Canton', 'Malabar', 'Skotlandia', 'Punjab', 'Bengal', 'Kurdistan', 'Sicily', 'Sardinia', 'Brittany'];
const tableCodes = new Set(LANGUAGES.flatMap((l) => l.aliases).filter((a) => /^[a-z]{2,3}$/.test(a)));
const tableNames = new Set(LANGUAGES.flatMap((l) => l.aliases).map((a) => wordsOf(exactKey(a)).map(fold).join(' ')));
const locales = [...new Set([...CORE, ...EXTRA].map(([, l]) => l))];
const places = new Set<string>();
const addPlace = (name: string) => {
  const words = wordsOf(exactKey(name)).map(fold);
  const holds = (a: number, b: number) => { const k = words.slice(a, b).join(' '); return (ourFolded.has(k) || otherNames.has(k)) && !tableCodes.has(k); };
  let held = false;
  for (let a = 0; a < words.length && !held; a++) for (let b = a + 1; b <= words.length && !held; b++) held = holds(a, b);
  if (held && !tableNames.has(words.join(' '))) places.add(words.join(' '));
};
for (const locale of locales) {
  for (const style of ['long', 'short'] as const) {
    const regions = new Intl.DisplayNames([locale], { type: 'region', style, fallback: 'none' });
    for (const code of regionCodes) {
      const name = regions.of(code);
      if (name && name !== code) addPlace(name);
    }
  }
}
for (const name of PLACES_ALSO) addPlace(name);

/**
 * A place named in Czech, Slovak, Polish, Croatian, Serbian or Slovene after "v", "u", "na" or "w" is in the locative ("angličtina
 * v Japonsku", "engleski u Japanu", "w Polsce"), which may spell a name of one of the miners' languages (Polish "po japońsku",
 * in Japanese). Those forms of the one-word region names, by the usual endings, where they spell one, go in a list of their own:
 * the matcher takes them as places only after those words.
 */
const locatives = (locale: string, name: string): string[] => {
  const n = name.normalize('NFC').toLowerCase();
  const stem = n.slice(0, -1);
  const consonant = !/[aeiouyáéíóúýěůąęłàèìòù]$/.test(n);
  if (locale === 'cs' || locale === 'sk') {
    if (/[sc]ko$/.test(n)) return [`${stem}u`];
    if (n.endsWith('ie') || (locale === 'sk' && n.endsWith('ia'))) return [`${n.slice(0, -2)}ii`];
    if (n.endsWith('a')) return [`${stem}ě`, `${stem}e`];
    // "v Izraeli" after a soft consonant
    return consonant ? [`${n}u`, `${n}e`, ...(/[ljňřžščcďť]$/.test(n) ? [`${n}i`] : [])] : [];
  }
  if (locale === 'pl') {
    if (/[ij]a$/.test(n)) return [`${stem}i`];
    if (n.endsWith('ska')) return [`${n.slice(0, -2)}ce`];
    if (n.endsWith('a')) return [`${stem}ie`];
    if (n.endsWith('y')) return [`${stem}ach`];
    return consonant ? [`${n}ie`, `${n}u`] : [];
  }
  if (locale === 'hr' || locale === 'sr-Latn') {
    if (/(?:sk|čk|šk)a$/.test(n)) return [`${stem}oj`];
    if (n.endsWith('a')) return [`${stem}i`];
    return consonant ? [`${n}u`] : [];
  }
  if (locale === 'sl') {
    // "na Japonskem", "na Češkem"
    if (/(?:sk|šk|čk)a$/.test(n)) return [`${stem}em`];
    if (n.endsWith('a')) return [`${stem}i`];
    return consonant ? [`${n}u`] : [];
  }
  return [];
};
const locativePlaces = new Set<string>();
for (const locale of ['cs', 'sk', 'pl', 'hr', 'sr-Latn', 'sl']) {
  for (const style of ['long', 'short'] as const) {
    const regions = new Intl.DisplayNames([locale], { type: 'region', style, fallback: 'none' });
    for (const code of regionCodes) {
      const name = regions.of(code);
      if (!name || name === code || /\s/.test(name)) continue;
      for (const form of locatives(locale, name)) {
        const key = wordsOf(exactKey(form)).map(fold).join(' ');
        if (!ourFolded.has(key) || tableNames.has(key) || places.has(key)) continue;
        locativePlaces.add(key);
      }
    }
  }
}

// --- the names of the regions and scripts that pick a variety of the miners' Spanish, Portuguese and Chinese
// ("México", "Estados Unidos", "Hong Kong", "Traditional"), in the languages above, as written. Not China, whose
// names are in Hong Kong's ("Hong Kong SAR China"), and not names of three Latin letters or fewer ("US", "VS",
// "EUA"), which are words in other languages.
const VARIETY_REGIONS: Record<string, string[]> = {
  'es-us': ['US', '419', '003', '005', '013', '019', '021', '029', 'MX', 'AR', 'CO', 'CL', 'PE', 'VE', 'EC', 'GT', 'CU', 'BO', 'DO', 'HN',
    'PY', 'SV', 'NI', 'CR', 'PA', 'PR', 'UY'],
  'es-es': ['ES', '150'], 'pt-br': ['BR'], 'pt-pt': ['PT', '150'], 'zh-tw': ['TW', 'HK', 'MO', 'Hant'], 'zh-cn': ['SG', 'Hans'],
};
/** Names CLDR does not give: Vietnamese "Mỹ", America ("Tiếng Tây Ban Nha (Mỹ)"). */
const VARIETY_ALSO: Record<string, string[]> = { 'es-us': ['Mỹ'] };
const varietyPlaces = new Map<string, Set<string>>();
for (const [to, codes] of Object.entries(VARIETY_REGIONS)) {
  const set = new Set<string>((VARIETY_ALSO[to] ?? []).map((name) => wordsOf(exactKey(name)).join(' ')));
  for (const locale of locales) {
    for (const style of ['long', 'short'] as const) {
      const regions = new Intl.DisplayNames([locale], { type: 'region', style, fallback: 'none' });
      const scripts = new Intl.DisplayNames([locale], { type: 'script', style, fallback: 'none' });
      for (const code of codes) {
        const name = (code.length === 4 ? scripts : regions).of(code);
        if (!name || name === code) continue;
        const key = wordsOf(exactKey(name)).join(' ');
        if (/^[\p{Script=Latin}\s]+$/u.test(key) && key.replace(/\s/g, '').length <= 3) continue;
        set.add(key);
      }
    }
  }
  varietyPlaces.set(to, set);
}

// --- the region and script codes a language tag may carry ("en-GB", "zh-Hant", "es-419"), so a word made of a code
// and something else ("no-show", "de-facto") is not read as one
const regionNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const tagRegions = regionCodes.filter((c) => regionNames.of(c) && regionNames.of(c) !== c).map((c) => c.toLowerCase());
const scriptNames = new Intl.DisplayNames(['en'], { type: 'script', fallback: 'none' });
const lower = letters.toLowerCase();
const tagScripts: string[] = [];
for (const a of letters) for (const b of lower) for (const c of lower) for (const d of lower) if (scriptNames.of(a + b + c + d)) tagScripts.push((a + b + c + d).toLowerCase());

// --- who else writes the table's own names ("Nederlands" is Dutch, "Croatian" English), for the words like "en"
// that may mean "and": "Nederlands en Engels" is Dutch for "Dutch and English"
const tableWriters = new Map<string, Set<string>>();
for (const c of claims) {
  if (c.tier === 0 || losers.has(c)) continue;
  const key = exactKey(c.form);
  if (tableKeys.get(key) === c.target) (tableWriters.get(key) ?? tableWriters.set(key, new Set()).get(key)!).add(c.writer);
}

// --- the file
const cldr = process.versions.cldr ?? '?';
const icu = process.versions.icu ?? '?';
const node = process.versions.node.split('.')[0];
const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const prop = (s: string) => (/^[a-z]+$/i.test(s) ? s : q(s));
const lines: string[] = [];
lines.push('// Generated by src/scripts/build-language-names.ts (npm run build:language-names) from Unicode');
lines.push('// CLDR and src/nvidia/names/: change those and run it again rather than editing this file.');
lines.push('');
lines.push('/**');
lines.push(' * What other languages call the languages in languages.ts, so that a request may');
lines.push(' * name its target as "Inggris", "inglés", "英語" or "по-английски". Keyed by the');
lines.push(' * language the names are written in, then by the miner\'s language code.');
lines.push(' *');
lines.push(` * The first names on a line are Unicode CLDR ${cldr}'s (as in Node ${node}, ICU ${icu}). For the`);
lines.push(' * languages the miners translate, and Malay, the rest are common forms CLDR leaves');
lines.push(' * out: other names, the form used with the word for "language", and one-word');
lines.push(' * "in"/"into" forms, each drafted and then checked in a separate review pass. Hebrew,');
lines.push(' * Persian, Urdu, Bengali, Swahili, Filipino, Catalan and Serbian have CLDR names only.');
lines.push(' * A name that could mean two of these languages is left out, and so are the names of');
lines.push(' * languages the miners do not translate (Cantonese, Malay, Serbian, Catalan...).');
lines.push(' * npm run test:nvidia checks that every name here finds its own language.');
lines.push(' */');
lines.push('export const NAMES_ELSEWHERE: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {');
for (const w of ORDER) {
  const block = out.get(w);
  if (!block) continue;
  lines.push(`  ${prop(w)}: {`);
  for (const t of CODES) {
    const list = block.get(t);
    if (list?.length) lines.push(`    ${prop(t)}: [${list.map(q).join(', ')}],`);
  }
  lines.push('  },');
}
lines.push('};');
lines.push('');
lines.push('/**');
lines.push(` * Unicode CLDR ${cldr}'s names of languages the miners do not translate in which one of the`);
lines.push(' * names above appears ("Ottoman Turkish", "Middle Dutch", "ノルウェー語(ニーノシュク)",');
lines.push(' * "Tiếng Hà Lan (Nam Phi)" for Afrikaans), keyed by the language they are written in, and the');
lines.push(' * spellings Chinese and Thai also give them: 語 or 语 for 文 ("愛爾蘭語" beside CLDR\'s "愛爾蘭文"),');
lines.push(' * and the word for "language" before a Thai one ("ภาษาอังกฤษโบราณ").');
lines.push(' * A request naming one of them is refused, not answered in the language its name');
lines.push(' * contains. Varieties written in a standard language the miners translate are left out,');
lines.push(' * so a request may name them for that language: Arabic dialects, Swiss German and other');
lines.push(' * German dialects, Cajun French, West Flemish, Jutish, Fiji Hindi.');
lines.push(' */');
lines.push('export const NOT_TRANSLATED: Readonly<Record<string, readonly string[]>> = {');
for (const w of ORDER) {
  const m = deny.get(w);
  if (m?.size) lines.push(`  ${prop(w)}: [${[...m.values()].map(q).join(', ')}],`);
}
lines.push('};');
lines.push('');
lines.push('/**');
lines.push(' * Names above that, once their accents are dropped, spell a word another language uses');
lines.push(' * for a different language, so they match only as written: "Tiếng Hàn" is Korean,');
lines.push(' * "tiếng Hán" is Chinese, and "tieng han" could be either. Folded keys.');
lines.push(' */');
lines.push('export const ONLY_AS_WRITTEN: readonly string[] = [');
for (const [k, why] of Object.entries(review.asWritten)) lines.push(`  ${q(k)}, // ${why}`);
lines.push('];');
const wrap = (keys: string[]) => {
  const out: string[] = [];
  let line = ' ';
  for (const k of keys) {
    const item = ` ${q(k)},`;
    if (line.length + item.length > 140) { out.push(line); line = ' '; }
    line += item;
  }
  if (line.trim()) out.push(line);
  return out;
};
lines.push('');
lines.push('/**');
lines.push(` * Unicode CLDR ${cldr}'s names of ${WIDELY_USED.length} widely used languages the miners do not translate`);
lines.push(' * (Hebrew, Persian, Malay, Catalan, Serbian, Latin...), in the languages above, with the same');
lines.push(' * Chinese and Thai spellings, and "Tagalog", "Pilipino", "Farsi" and Thai "ฮีบรู", folded, less any');
lines.push(' * that is also a name of one of theirs. A request');
lines.push(' * that names one apart from one of the miners\' languages ("English and Hebrew", "anglais en');
lines.push(' * hébreu") is refused; beside one ("Irish English") it is not. Italian "latino" is left out:');
lines.push(' * it also means Latin American.');
lines.push(' */');
lines.push('export const OTHER_NAMES: readonly string[] = [');
lines.push(...wrap([...otherNames].sort()));
lines.push('];');
lines.push('');
lines.push('/**');
lines.push(` * Unicode CLDR ${cldr}'s names of places, in the languages above, that hold a name of one of the`);
lines.push(' * miners\' languages or of a widely used one: "China", "South Korea", "Inggris Raya", "Tiongkok",');
lines.push(' * "Ireland", "Latin America", and a few English names CLDR does not give ("Czech Republic", "Wales",');
lines.push(' * "Catalonia", "Bavaria"); not "Suomi" or "Eesti", which are the table\'s own names of Finnish and');
lines.push(' * Estonian. Whole and folded. Another language with one in brackets ("Tibetan (China)", "Ainu (Japan)") is');
lines.push(' * not the language its place spells; "Brazil (French)" is French, "English in Japan" English.');
lines.push(' */');
lines.push('export const PLACE_NAMES: readonly string[] = [');
lines.push(...wrap([...places].sort()));
lines.push('];');
lines.push('');
lines.push('/**');
lines.push(` * The Czech, Slovak, Polish, Croatian, Serbian and Slovene locatives of CLDR ${cldr}\'s one-word region names,`);
lines.push(' * by the usual endings, that spell a name of one of the miners\' languages: "angličtina v Japonsku",');
lines.push(' * "engleski u Japanu", "angleščina na Japonskem". Folded. Places only after "v", "w" or "u", or "na" before');
lines.push(' * the Slovene ones in -skem and "Slovensku"; elsewhere the language, as in Polish "po japońsku" (in Japanese).');
lines.push(' */');
lines.push('export const LOCATIVE_PLACE_NAMES: readonly string[] = [');
lines.push(...wrap([...locativePlaces].sort()));
lines.push('];');
lines.push('');
lines.push('/**');
lines.push(` * Unicode CLDR ${cldr}'s names of the regions and scripts that pick a variety of Spanish, Portuguese`);
lines.push(' * or Chinese, in the languages above, as written: "Spanish (Mexico)", "испанский (Соединенные Штаты)",');
lines.push(' * "Tiếng Tây Ban Nha (Mỹ)", "Chinese (Hong Kong)", with Vietnamese "Mỹ", which CLDR does not give. Not China,');
lines.push(' * and not names of three Latin letters or fewer.');
lines.push(' */');
lines.push('export const VARIETY_PLACES: Readonly<Record<string, readonly string[]>> = {');
for (const [to, set] of varietyPlaces) {
  lines.push(`  ${q(to)}: [`);
  lines.push(...wrap([...set].sort()).map((l) => `  ${l}`));
  lines.push('  ],');
}
lines.push('};');
lines.push('');
lines.push('/**');
lines.push(` * The region and script codes Unicode CLDR ${cldr} names, lower case, which a language tag may carry`);
lines.push(' * ("en-GB", "zh-Hant", "es-419"): "no-show" and "de-facto" are words, not tags.');
lines.push(' */');
lines.push('export const REGION_CODES: readonly string[] = [');
lines.push(...wrap(tagRegions));
lines.push('];');
lines.push('export const SCRIPT_CODES: readonly string[] = [');
lines.push(...wrap(tagScripts));
lines.push('];');
lines.push('');
lines.push('/**');
lines.push(' * The languages that also write each of the table\'s own names in languages.ts: "Nederlands"');
lines.push(' * is Dutch, "Croatian" English. For the words like "en" that may mean "and".');
lines.push(' */');
lines.push('export const TABLE_WRITERS: Readonly<Record<string, readonly string[]>> = {');
for (const [k, ws] of [...tableWriters].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) lines.push(`  ${prop(k)}: [${[...ws].sort().map(q).join(', ')}],`);
lines.push('};');
const text = `${lines.join('\n')}\n`;

// --- the report
const list = (label: string, items: string[]) => {
  console.log(`${label}: ${items.length}`);
  if (VERBOSE) for (const x of items) console.log(`  ${x}`);
};
const tiers = [1, 2, 3].map((t) => claims.filter((c) => c.tier === t).length);
console.log(`Unicode CLDR ${cldr} (ICU ${icu}, Node ${process.versions.node})`);
console.log(`names claimed: CLDR ${tiers[0]}, additions ${tiers[1]}, CLDR of other writers ${tiers[2]}`);
list('one-letter names skipped', short);
list('removed on review', removed);
list(`keys two languages claim as written (claims dropped: ${[...losers].filter((c) => c.tier > 0).length})`, conflicts);
list('folded keys two languages share (they match only as written)', sharedFolded);
console.log(`only as written on review: ${Object.keys(review.asWritten).length}`);
console.log(`not translated: ${denyCount} names of ${denyCodes.size} languages`);
list('names of languages not translated left out as also the miners\'', denyClash);
console.log(`names of widely used languages not translated: ${otherNames.size}`);
list('of those left out as also the miners\'', otherClash);
list('places that hold the miners\' names', [...places].sort());
list('Slavic locatives of region names that spell the miners\' names (places after "v", "w", "u")', [...locativePlaces].sort());
for (const [to, set] of varietyPlaces) console.log(`names of the places and scripts that pick ${to}: ${set.size}`);
console.log(`region codes: ${tagRegions.length}, script codes: ${tagScripts.length}`);
console.log(`the table's names other languages also write: ${tableWriters.size}`);
const denyFolded = new Map<string, string>();
for (const m of deny.values()) for (const n of m.values()) for (const k of keysFor(n, false).folded) denyFolded.set(k, n);
list('folded keys the miners\' names share with names of languages not translated', [...byFolded.keys()].filter((k) => denyFolded.has(k)).map((k) => `${k} | ${foldedBy.get(k)!.join(', ')} | ${denyFolded.get(k)}`));
console.log(`names in other languages: ${kept} (${text.split('\n').length} lines, ${Buffer.byteLength(text)} bytes)`);
if (problems.length) {
  console.log(`problems: ${problems.length}`);
  for (const p of problems) console.log(`  ${p}`);
  console.log('not written');
  process.exit(1);
}
const current = readFileSync(OUT, 'utf8');
if (CHECK) {
  console.log(current === text ? `${OUT} is current` : `${OUT} differs from what its inputs give: run npm run build:language-names`);
  process.exit(current === text ? 0 : 1);
}
if (current === text) console.log('unchanged');
else { writeFileSync(OUT, text); console.log(`written ${OUT}`); }
