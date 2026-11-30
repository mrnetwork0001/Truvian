/**
 * The 37 languages Riva Translate 4B covers, how a request may name them, and
 * the code its system message takes. Codes go in lowercase: on 2026-11-30 the
 * mixed-case codes from NVIDIA's own list ("en-zh-CN", "en-es-US") returned
 * unrelated text, while "en-zh-cn" and "en-es-us" translated correctly.
 * Pure, so it can be tested without the network.
 */

export interface Language {
  /** Riva's code, lowercase, as it goes into the system message */
  code: string;
  name: string;
  aliases: string[];
}

export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', aliases: ['english', 'en', 'eng'] },
  { code: 'de', name: 'German', aliases: ['german', 'deutsch', 'de', 'deu', 'ger'] },
  { code: 'fr', name: 'French', aliases: ['french', 'francais', 'français', 'fr', 'fra', 'fre'] },
  { code: 'es', name: 'Spanish', aliases: ['spanish', 'espanol', 'español', 'castilian', 'es', 'spa'] },
  { code: 'es-us', name: 'Spanish (Latin America)', aliases: ['latin american spanish', 'mexican spanish', 'es-us', 'es-mx', 'es-419'] },
  { code: 'es-es', name: 'Spanish (Spain)', aliases: ['european spanish', 'spanish (spain)', 'es-es'] },
  { code: 'it', name: 'Italian', aliases: ['italian', 'italiano', 'it', 'ita'] },
  { code: 'pt', name: 'Portuguese', aliases: ['portuguese', 'portugues', 'português', 'pt', 'por'] },
  { code: 'pt-br', name: 'Portuguese (Brazil)', aliases: ['brazilian portuguese', 'brazilian', 'portuguese (brazil)', 'pt-br'] },
  { code: 'pt-pt', name: 'Portuguese (Portugal)', aliases: ['european portuguese', 'portuguese (portugal)', 'pt-pt'] },
  { code: 'nl', name: 'Dutch', aliases: ['dutch', 'nederlands', 'flemish', 'nl', 'nld', 'dut'] },
  { code: 'pl', name: 'Polish', aliases: ['polish', 'polski', 'pl', 'pol'] },
  { code: 'cs', name: 'Czech', aliases: ['czech', 'cestina', 'čeština', 'cs', 'ces', 'cze'] },
  { code: 'sk', name: 'Slovak', aliases: ['slovak', 'slovencina', 'sk', 'slk', 'slo'] },
  { code: 'sl', name: 'Slovenian', aliases: ['slovenian', 'slovene', 'sl', 'slv'] },
  { code: 'hr', name: 'Croatian', aliases: ['croatian', 'hrvatski', 'hr', 'hrv'] },
  { code: 'hu', name: 'Hungarian', aliases: ['hungarian', 'magyar', 'hu', 'hun'] },
  { code: 'ro', name: 'Romanian', aliases: ['romanian', 'romana', 'română', 'ro', 'ron', 'rum'] },
  { code: 'bg', name: 'Bulgarian', aliases: ['bulgarian', 'bg', 'bul'] },
  { code: 'el', name: 'Greek', aliases: ['greek', 'el', 'ell', 'gre'] },
  { code: 'da', name: 'Danish', aliases: ['danish', 'dansk', 'da', 'dan'] },
  { code: 'sv', name: 'Swedish', aliases: ['swedish', 'svenska', 'sv', 'swe'] },
  { code: 'no', name: 'Norwegian', aliases: ['norwegian', 'norsk', 'bokmal', 'bokmål', 'no', 'nb', 'nor', 'nob'] },
  { code: 'fi', name: 'Finnish', aliases: ['finnish', 'suomi', 'fi', 'fin'] },
  { code: 'et', name: 'Estonian', aliases: ['estonian', 'eesti', 'et', 'est'] },
  { code: 'lv', name: 'Latvian', aliases: ['latvian', 'lv', 'lav'] },
  { code: 'lt', name: 'Lithuanian', aliases: ['lithuanian', 'lt', 'lit'] },
  { code: 'ru', name: 'Russian', aliases: ['russian', 'русский', 'ru', 'rus'] },
  { code: 'uk', name: 'Ukrainian', aliases: ['ukrainian', 'українська', 'uk', 'ukr'] },
  { code: 'tr', name: 'Turkish', aliases: ['turkish', 'türkçe', 'turkce', 'tr', 'tur'] },
  { code: 'ar', name: 'Arabic', aliases: ['arabic', 'ar', 'ara'] },
  { code: 'hi', name: 'Hindi', aliases: ['hindi', 'hi', 'hin'] },
  { code: 'zh-cn', name: 'Chinese (Simplified)', aliases: ['chinese', 'simplified chinese', 'mandarin', 'chinese (simplified)', 'zh', 'zh-cn', 'zh-hans', 'cmn', 'zho', 'chi'] },
  { code: 'zh-tw', name: 'Chinese (Traditional)', aliases: ['traditional chinese', 'chinese (traditional)', 'taiwanese', 'zh-tw', 'zh-hant', 'zh-hk'] },
  { code: 'ja', name: 'Japanese', aliases: ['japanese', '日本語', 'ja', 'jpn'] },
  { code: 'ko', name: 'Korean', aliases: ['korean', '한국어', 'ko', 'kor'] },
  { code: 'vi', name: 'Vietnamese', aliases: ['vietnamese', 'tiếng việt', 'vi', 'vie'] },
  { code: 'th', name: 'Thai', aliases: ['thai', 'th', 'tha'] },
  { code: 'id', name: 'Indonesian', aliases: ['indonesian', 'bahasa indonesia', 'id', 'ind'] },
];

const BY_ALIAS = new Map<string, Language>();
for (const l of LANGUAGES) for (const a of l.aliases) BY_ALIAS.set(a, l);

/** A language as a request names it ("French", "fr", "zh-CN", "Simplified Chinese"), or null. */
export function findLanguage(raw: unknown): Language | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase().replace(/_/g, '-').replace(/\s+/g, ' ');
  if (!s) return null;
  return BY_ALIAS.get(s) ?? BY_ALIAS.get(s.replace(/^(into|to|in) /, '')) ?? BY_ALIAS.get(s.split(/[ (]/)[0] ?? '') ?? null;
}

/** The base language of a code, for "is either side English" and same-language checks. */
export const base = (code: string) => code.split('-')[0] ?? code;

/**
 * The Riva calls a translation needs. Riva translates reliably only with English on
 * one side (fr-de returned English on 2026-11-30), so two other languages pivot through English.
 */
export function plan(source: Language, target: Language): Array<{ system: string; from: string; to: string }> {
  if (base(source.code) === base(target.code) && source.code === target.code) return [];
  if (base(source.code) === 'en' || base(target.code) === 'en') return [{ system: `${source.code}-${target.code}`, from: source.code, to: target.code }];
  return [
    { system: `${source.code}-en`, from: source.code, to: 'en' },
    { system: `en-${target.code}`, from: 'en', to: target.code },
  ];
}

/** The intent's brief: the translation if at most 80 characters, else its opening cut to 80. */
export function brief(text: string): string {
  const chars = Array.from(text);
  return chars.length <= 80 ? text : chars.slice(0, 80).join('');
}
