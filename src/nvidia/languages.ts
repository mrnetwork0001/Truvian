/**
 * The 37 languages Riva Translate 4B covers, how a request may name them, and
 * the code its system message takes. Codes go in lowercase: on 2026-11-30 the
 * mixed-case codes from NVIDIA's own list ("en-zh-CN", "en-es-US") returned
 * unrelated text, while "en-zh-cn" and "en-es-us" translated correctly.
 * A request may name a language in English, in that language, by code, or as
 * another language names it ("Inggris", "inglés", "英語": language-names.ts).
 * Pure, so it can be tested without the network.
 */

import {
  LOCATIVE_PLACE_NAMES, NAMES_ELSEWHERE, NOT_TRANSLATED, ONLY_AS_WRITTEN, OTHER_NAMES, PLACE_NAMES, REGION_CODES, SCRIPT_CODES, TABLE_WRITERS,
  VARIETY_PLACES,
} from './language-names.js';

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
  { code: 'es-us', name: 'Spanish (Latin America)', aliases: ['latin american spanish', 'mexican spanish', 'es-us', 'es-mx', 'es-419',
    'es-ar', 'es-bo', 'es-cl', 'es-co', 'es-cr', 'es-cu', 'es-do', 'es-ec', 'es-gt', 'es-hn', 'es-ni', 'es-pa', 'es-pe', 'es-pr', 'es-py', 'es-sv', 'es-uy', 'es-ve'] },
  { code: 'es-es', name: 'Spanish (Spain)', aliases: ['european spanish', 'peninsular spanish', 'spanish (spain)', 'es-es'] },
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
  { code: 'no', name: 'Norwegian', aliases: ['norwegian', 'norsk', 'bokmal', 'bokmål', 'no', 'nb', 'nor', 'nob', 'no-bok'] },
  { code: 'fi', name: 'Finnish', aliases: ['finnish', 'suomi', 'fi', 'fin'] },
  { code: 'et', name: 'Estonian', aliases: ['estonian', 'eesti', 'et', 'est'] },
  { code: 'lv', name: 'Latvian', aliases: ['latvian', 'lv', 'lav'] },
  { code: 'lt', name: 'Lithuanian', aliases: ['lithuanian', 'lt', 'lit'] },
  { code: 'ru', name: 'Russian', aliases: ['russian', 'русский', 'ru', 'rus'] },
  { code: 'uk', name: 'Ukrainian', aliases: ['ukrainian', 'українська', 'uk', 'ukr'] },
  { code: 'tr', name: 'Turkish', aliases: ['turkish', 'türkçe', 'turkce', 'tr', 'tur'] },
  { code: 'ar', name: 'Arabic', aliases: ['arabic', 'ar', 'ara'] },
  { code: 'hi', name: 'Hindi', aliases: ['hindi', 'hi', 'hin'] },
  { code: 'zh-cn', name: 'Chinese (Simplified)', aliases: ['chinese', 'simplified chinese', 'mandarin', 'chinese (simplified)', 'zh', 'zh-cn', 'zh-hans', 'zh-sg', 'cmn', 'zho', 'chi'] },
  { code: 'zh-tw', name: 'Chinese (Traditional)', aliases: ['traditional chinese', 'chinese (traditional)', 'taiwanese', 'zh-tw', 'zh-hant', 'zh-hk', 'zh-mo'] },
  { code: 'ja', name: 'Japanese', aliases: ['japanese', '日本語', 'ja', 'jpn'] },
  { code: 'ko', name: 'Korean', aliases: ['korean', '한국어', 'ko', 'kor'] },
  { code: 'vi', name: 'Vietnamese', aliases: ['vietnamese', 'tiếng việt', 'vi', 'vie'] },
  { code: 'th', name: 'Thai', aliases: ['thai', 'th', 'tha'] },
  { code: 'id', name: 'Indonesian', aliases: ['indonesian', 'bahasa indonesia', 'id', 'ind'] },
];

const FOLD: Record<string, string> = { ı: 'i', ł: 'l', ø: 'o', đ: 'd', ß: 'ss', æ: 'ae', œ: 'oe' };

/** Chinese names of Chinese languages the miners do not translate, which OTHER_LANGUAGE also lists. */
const HAN_OTHER = ['粤语', '粵語', '广东话', '廣東話', '広東語', '闽南语', '閩南語', '客家话', '客家話', '吴语', '吳語', '文言', '文言文'];

/** Korean particles and words a name is written onto: "번체로", "영어나", "영어만", "영어번역". */
const KO_AFTER = '(?:에서부터|에서|으로|로|를|을|와|과|하고|이랑|랑|이나|나|는|은|의|도|만|번역)';

/**
 * Names written without spaces around them, made words of their own: Chinese and Japanese names in Han
 * characters ("翻译以下内容为英文", "阿根廷西班牙语", "英訳してください"), Korean names before a particle or "번역"
 * ("번체로", "번체자로", "영어나"), and Thai names before what follows them ("ภาษาสเปนเม็กซิโก"). Longest first, so "简体中文"
 * is not "简体" and "中文", and "번체자로" is "번체자 로".
 */
const allNames = [
  ...LANGUAGES.flatMap((l) => l.aliases), ...Object.values(NAMES_ELSEWHERE).flatMap((byCode) => Object.values(byCode).flat()),
  ...Object.values(NOT_TRANSLATED).flat(), ...OTHER_NAMES, ...HAN_OTHER,
].map((n) => n.normalize('NFKC').toLowerCase().normalize('NFC'));
const splitter = (re: RegExp, around: boolean, after: string) => {
  const names = [...new Set(allNames.filter((n) => re.test(n)))].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  return names.length ? { re: new RegExp(`(${names.join('|')})${around ? '' : `(?=${after})`}`, 'g'), around } : null;
};
const NAME_SPLITS = [
  splitter(/^\p{Script=Han}{2,}$/u, true, ''),
  splitter(/^[\uac00-\ud7a3]{2,}$/u, false, KO_AFTER),
  splitter(/^ภาษา[\u0e00-\u0e7f]+$/u, true, ''),
].filter((s): s is { re: RegExp; around: boolean } => !!s);

/** Thai particles and words that end a request or a phrase ("ครับ", "หน่อยค่า", "เลย", "เท่านั้น"), longest first. */
const THAI_PARTICLES = ['ได้ไหม', 'ได้มั้ย', 'ได้ป่าว', 'ได้ปะ', 'ครับ', 'คับ', 'ค่ะ', 'คะ', 'ค่า', 'งับ', 'หน่อย', 'ด้วย', 'นะ', 'น้า', 'ให้', 'ที',
  'จ้า', 'จ๊ะ', 'เลย', 'เท่านั้น', 'อย่างเดียว', 'ป่ะ', 'ป่าว', 'มั้ย', 'ไหม', 'เถอะ', 'สิ', 'ซิ', 'ก่อน', 'ก็ได้', 'ละกัน']
  .sort((a, b) => b.length - a.length);
/** Those particles written onto the word before them, at the end of the request or before a space ("อังกฤษครับ ช่วยแปลหน่อย"). */
const THAI_PARTS = new RegExp(`(?:${THAI_PARTICLES.join('|')})+(?=[\\s?!.…,]|$)`, 'g');
const THAI_PARTICLE = new RegExp(`(${THAI_PARTICLES.join('|')})`, 'g');

/**
 * "Please" and "thanks" in more than one word, made one ("fr thank you" is "fr thankyou", "ro te rog" "ro terog"), so that they
 * may stand beside a code as the one-word ones do. Written with and without accents; longest first.
 */
const COURTESY_PHRASES = ['thank you very much', 'thank you so much', 'thanks a lot', 'thanks so much', 'thank you', 'thank u', 'many thanks',
  'merci beaucoup', 'merci bien', 'vielen dank', 'danke schön', 'danke schon', 'danke sehr', 'muchas gracias', 'muito obrigado',
  'muito obrigada', 'grazie mille', 'dank je wel', 'dank u wel', 'dank je', 'dank u', 'tack så mycket', 'tack sa mycket', 'ole hyvä',
  'ole hyva', 'te rog', 'vă rog', 'va rog', 'будь ласка', 'teşekkür ederim', 'tesekkur ederim', 'terima kasih', 'làm ơn', 'lam on',
  'vui lòng', 'vui long', 'cảm ơn', 'cam on', 'من فضلك', 'لو سمحت'].sort((a, b) => b.length - a.length);
const COURTESY_JOIN = new RegExp(`(^|\\s)(${COURTESY_PHRASES.map((p) => p.replace(/ /g, '\\s+')).join('|')})(?![\\p{L}\\p{N}])`, 'gu');

/** Elided Italian articles that say which way a translation goes: all' is "to the", dall' "from the". The rest go. */
const ELIDED: Record<string, string> = { all: 'a ', dall: 'dal ' };

/** Quotes, brackets and marks trimmed from the ends of a name, in Latin, CJK, Arabic and Devanagari writing. */
const ENDS = /^[\s"“”„«»\[\]{}¿¡?!.…*#~|<「」『』【】〔〕〈〉《》。؟،؛।]+|[\s"“”„«»\[\]{}¿¡?!.…*#~|<「」『』【】〔〕〈〉《》。؟،؛।]+$/g;

/**
 * A name as written, made comparable: compatibility forms (full-width letters)
 * unified, lower case, apostrophes dropped together with an elided French or Italian
 * article ("l'anglais" is "anglais", "all'inglese" "a inglese"), dotted initialisms
 * closed up ("U.S." is "us"), the particles and small words that Japanese, Korean, Chinese,
 * Thai and Arabic write onto a language name made words of their own ("英語に" is "英語 に",
 * "英語の文章を" "英語 の 文章 を", "英語またはフランス語" "英語 または フランス語", "영어로번역" "영어 로 번역",
 * "从英语翻译成法语" "从 英语 翻译成 法语", "翻译成中文吧" "翻译成 中文 吧", "香港繁體中文" "香港 繁體中文", "อังกฤษครับ"
 * "อังกฤษ ครับ", "والفرنسية" "و الفرنسية"), and so are the names themselves ("翻译以下内容为英文" is "翻译以下内容为 英文",
 * "번체로" "번체 로", "แปลเปนภาษาอังกฤษหน่อยค่า" "แปล เปน ภาษาอังกฤษ หน่อย ค่า", "enに翻訳" "en に 翻訳"), "a partir
 * de" and the like read as "from", "por favor", "thank you", "te rog" and Vietnamese "ngôn ngữ" one word, and
 * "idioma de destino" without its "de", square brackets after a word as round ones,
 * quotes, brackets and ?! trimmed from the ends, arrows and ">" read as "to", underscores as hyphens, a POSIX
 * locale's codeset ("en_US.UTF-8") and an Accept-Language weight ("fr;q=0.8") dropped, and runs of spaces as
 * one. Accents stay.
 */
export function exactKey(raw: string): string {
  let key = raw
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFC')
    // soft hyphens, zero-width characters and direction marks
    .replace(/[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, '')
    // square brackets after a word are round ones ("English [Hebrew]")
    .replace(/(\S)\s*\[([^[\]]*)\]/g, '$1 ($2)')
    .replace(/;\s*q\s*=\s*[\d.]+/g, '')
    .replace(/\s*(?:→|⟶|➔|➜|➡|⇒|⇨|->|=>|>)\s*/g, ' to ')
    .replace(/[’‘ʼ`׳ʹ]/g, "'")
    .replace(/(^|[\s"“”„«»\[\](){}¿¡])(l|d|all|dall|dell|nell|sull|coll)'/g, (_m, before: string, article: string) => `${before}${ELIDED[article] ?? ''}`)
    .replace(/'/g, '')
    // French, Spanish, Portuguese and Italian "starting from": "à partir de l'anglais", "a partir del inglés", "a partire dall'inglese"
    .replace(/(^|\s)(?:à|a) partir(?:e)?(?: (?:de|do|da|dos|das|del|dal|dalla|dallo|dai|dagli|dalle))?(?=\s|$)/g, '$1from')
    // "please" in two words, one of them a code ("fr por favor"), and "language of destination" without its "of" ("idioma de destino: en")
    .replace(/(^|\s)(por|per) (favor|favore)(?![\p{L}\p{N}])/gu, '$1$2$3')
    .replace(COURTESY_JOIN, (_m, before: string, phrase: string) => `${before}${phrase.replace(/\s+/g, '')}`)
    .replace(/(^|\s)(idioma|língua|lingua|lengua|langue) (?:de|di|da) (destino|destinazione|destination|chegada|llegada|arrivo|arrivée)(?![\p{L}\p{N}])/gu, '$1$2 $3')
    // Vietnamese "language" ("ngôn ngữ đích: fr") as one word
    .replace(/(^|\s)(ngôn|ngon) (ngữ|ngu)(?![\p{L}\p{N}])/gu, '$1$2$3')
    .replace(/_/g, '-')
    .replace(/^([a-z]{2,3}(?:-[a-z0-9]{2,8})*)(?:\.[a-z0-9-]+)?(?:@[a-z0-9]+)?$/, '$1')
    .replace(/(^|[^\p{L}\p{N}.])((?:\p{L}\.)+\p{L})\.?(?=$|[^\p{L}\p{N}])/gu, (_m, before: string, letters: string) => `${before}${letters.replace(/\./g, '')}`)
    // Japanese particles after a name ("英語に", "中文に", "繁体字で"), words like "or" and "not" ("英語またはフランス語", "英語ではなく"),
    // and を after anything ("英語の文章を")
    .replace(/([語文字])(ではなくて|じゃなくて|ではなく|じゃなく|から|より|への|へ|に|で|は|の|と|翻訳|訳|または|あるいは|もしくは|ないし|および|及び|か|や|以外|抜きで|なしで)/g, '$1 $2 ')
    .replace(/を/g, ' を ')
    // Korean particles after a name ("영어로", "한국어로번역", "영어를일본어로"); the ones that end words, only there
    .replace(/([어말])(에서부터|에서|으로|로|를|을|와|과|하고|이랑|랑)/g, '$1 $2 ')
    .replace(/([어말])(는|은|의|도)(?=$|[^\p{L}\p{N}])/gu, '$1 $2')
    .replace(/(从|從|把|将|將|翻译成|翻譯成|翻译为|翻譯為|翻译到|翻譯到|翻成|译成|譯成|译为|譯為|转换成|轉換成|转换为|轉換為|转换|轉換|转成|轉成|转为|轉為|转|轉|改成|改为|改為|换成|換成|变成|變成|翻译|翻譯|到)/g, ' $1 ')
    // Chinese particles at the end ("翻译成中文吧", "可以翻译成中文吗"), and a place before the name of its writing ("香港繁體中文")
    .replace(/(?:好不好|可以吗|可以嗎|好吗|好嗎|行吗|行嗎|谢谢|謝謝|一下|吧|吗|嗎|呢|啊|呀)+(?=[\s?!.…]*$)/, (m) => ` ${m.replace(/(好不好|可以吗|可以嗎|好吗|好嗎|行吗|行嗎|谢谢|謝謝|一下|吧|吗|嗎|呢|啊|呀)/g, ' $1 ')} `)
    .replace(/(香港|澳门|澳門|台湾|台灣|臺灣|新加坡|马来西亚|馬來西亞|大陆|大陸|内地|內地)(?=[繁简簡正中华華国國普])/g, '$1 ')
    // Thai "translate", "into" (also written "เปน", but not in "สเปน", Spanish), "from" and "target" ("ภาษาเป้าหมาย"), and the particles
    // that end a request or a phrase
    .replace(/(แปล|เป็น|(?<!ส)เปน|จาก|เป้าหมาย)/g, ' $1 ')
    .replace(THAI_PARTS, (m) => m.replace(THAI_PARTICLE, ' $1 '))
    .replace(/(^|[^\p{L}\p{N}])و(?=ال)/gu, '$1و ');
  for (const { re, around } of NAME_SPLITS) key = key.replace(re, around ? ' $1 ' : '$1 ');
  return key
    // Thai "and" and "or" written onto the name after a name split off ("ภาษาอังกฤษและฮิบรู")
    .replace(/(^|\s)(และ|หรือ|กับ)(?=[\u0e00-\u0e7f])/g, '$1$2 ')
    // a code against CJK or Korean ("enに翻訳", "en로"), and a Japanese particle split off from its word, after a name or such a
    // code ("繁体に翻訳" is "繁体 に 翻訳", "enでお願いします" "en で お願いします")
    .replace(/([a-z0-9])(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/gu, '$1 ')
    .replace(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])(?=[a-z])/gu, '$1 ')
    .replace(/(^|\s)(?!ではなく)(から|より|への|へ|に|で|は|の|と|を)(?=\S)/g, '$1$2 ')
    .replace(/\s+/g, ' ')
    .replace(ENDS, '');
}

/**
 * A key with accents and letter variants folded, for names typed without them:
 * "İngilizce", "inglés", "الإنجليزية" and "अँग्रेज़ी" fold to "ingilizce", "ingles",
 * "الانجلیزیه" and "अंग्रेजी".
 */
export function fold(key: string): string {
  return key
    .normalize('NFD')
    // accents on Latin, Greek and Cyrillic letters; Arabic short vowels, hamza and madda marks and tatweel; the Devanagari nukta
    .replace(/[\u0300-\u036f\u0640\u064b-\u065f\u0670\u093c]/g, '')
    // the Devanagari chandrabindu, often written for the anusvara ("अँग्रेज़ी", "अंग्रेज़ी"), and a nasal with a virama before
    // a consonant, the anusvara's other spelling ("हिन्दी", "हिंदी"; "पारम्परिक", "पारंपरिक")
    .replace(/\u0901/g, '\u0902')
    .replace(/[\u0919\u091e\u0923\u0928\u092e]\u094d(?=[\u0915-\u0939])/g, '\u0902')
    .normalize('NFC')
    .replace(/[ıłøđßæœ]/g, (c) => FOLD[c] ?? c)
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه');
}

/** A name folded: the key an input typed without accents is compared with. */
export const nameKey = (raw: string): string => fold(exactKey(raw));

/**
 * Small words compared only as written: folded, Lithuanian "į" (into) and "iš" (from), Vietnamese
 * "từ" (from) and Latvian "valodā" (in the language) would be the Polish, Croatian and Italian "i"
 * (and, the), the English "is", the French "tu" and Latvian "valoda" (the language); Vietnamese "đừng"
 * (don't) and "trừ" (except) and Finnish "älä" (don't) would be "dung", "tru" and Spanish "ala".
 */
const WRITTEN_ONLY = new Set(['į', 'iš', 'từ', 'valodā', 'đừng', 'trừ', 'älä'].map((w) => exactKey(w)));

/** The words for "language", in the languages requests are written in: "Lets taal", "tai keel", "language: de". */
const LANGUAGE_WORDS = ['language', 'lang', 'idioma', 'lengua', 'língua', 'langue', 'lingua', 'limba', 'sprache', 'taal', 'språk', 'språket',
  'sprog', 'sproget', 'kieli', 'keel', 'nyelv', 'valoda', 'kalba', 'język', 'jazyk', 'jezik', 'dil', 'dili', 'язык', 'мова', 'език', 'γλώσσα', 'لغة',
  'اللغة', 'زبان', 'भाषा', 'ภาษา', 'bahasa', 'ngônngữ', '言語', '语言', '語言', '언어'];

/** The same words in their other cases: "tai keeles", "Lets keelt", "tai nyelven", "in die englische Sprache". */
const LANGUAGE_FORMS = ['keeles', 'keelt', 'keelde', 'keeleks', 'keelele', 'kielellä', 'kielelle', 'kieleksi', 'kielen', 'nyelven', 'nyelvre',
  'dilinde', 'diline', 'valodā', 'valodu', 'valodas', 'kalbos', 'kalbą', 'jazyce', 'jazyka', 'języku', 'języka', 'языке', 'языка', 'мову', 'мові',
  'мовою', 'езика', 'γλώσσας', 'jeziku', 'jezika'];

/** Labels of the target: "locale", "target language" ("Zielsprache: de", "langue cible: fr", "bahasa tujuan: en", "대상 언어: en"). */
const TARGET_WORDS = ['locale', 'zielsprache', 'cible', 'destino', 'destinazione', 'destination', 'alvo', 'doeltaal', 'målspråk', 'målspråket',
  'målsprog', 'docelowy', 'cílový', 'cieľový', 'ciljni', 'célnyelv', 'kohdekieli', 'sihtkeel', 'целевой', 'цільова', 'целеви', 'στόχος', 'hedef',
  'tujuan', 'sasaran', 'kode', 'الهدف', 'المستهدفة', 'كود', 'เป้าหมาย', 'लक्ष्य', '대상', '목표', '目标', '目標', '目标语言', '目標語言', '対象言語',
  '目的言語', '翻訳先', 'đích'];

/**
 * "Please" and "thanks", and the particles that end a polite request, in the languages requests are written in: "fr svp", "de bitte",
 * "fr s'il vous plaît", "fr thank you", "ro te rog", "th ครับ", "zh 谢谢", "ja お願いします", "ko 주세요", "English in Japan thanks".
 */
const COURTESY_WORDS = ['please', 'pls', 'plz', 'thanks', 'thank', 'thx', ...COURTESY_PHRASES.map((p) => p.replace(/ /g, '')),
  'svp', 'stp', 'sil', 'vous', 'plaît', 'merci', 'bitte', 'danke', 'dankeschön', 'porfavor', 'perfavore', 'gracias', 'grazie', 'obrigado',
  'obrigada', 'alstublieft', 'aub', 'alsjeblieft', 'ajb', 'bedankt', 'tack', 'snälla', 'tak', 'takk', 'venligst', 'vennligst', 'kiitos', 'palun',
  'aitäh', 'kérem', 'kérlek', 'köszönöm', 'lūdzu', 'paldies', 'prašau', 'ačiū', 'proszę', 'dziękuję', 'dzięki', 'prosím', 'prosim', 'děkuji',
  'díky', 'ďakujem', 'vďaka', 'molim', 'hvala', 'vă', 'rog', 'mulțumesc', 'mulţumesc', 'mersi', 'моля', 'благодаря', 'пожалуйста', 'спасибо',
  'дякую', 'прошу', 'παρακαλώ', 'ευχαριστώ', 'lütfen', 'teşekkürler', 'sağol', 'sağolun', 'شكرا', 'رجاء', 'لطفا', 'ممنون', 'مرسی', 'בבקשה',
  'תודה', 'कृपया', 'धन्यवाद', 'शुक्रिया', 'tolong', 'mohon', 'makasih', 'terimakasih', 'silakan', 'ขอบคุณ', 'กรุณา', 'ช่วย', ...THAI_PARTICLES,
  '请', '請', '谢谢', '謝謝', '可以', '一下', '吧', '吗', '嗎', '呢', '啊', '呀', '好不好', '可以吗', '可以嗎', '好吗', '好嗎', '行吗', '行嗎', '麻烦',
  '麻煩', '拜托', '拜託', 'お願いします', 'お願い', 'ください', '下さい', 'ありがとう', 'ありがとうございます', 'どうぞ', '주세요', '해주세요', '해',
  '부탁합니다', '부탁해요', '부탁드립니다', '감사합니다', '고맙습니다'];

/**
 * Words around a language name that say nothing about which language it is: "into",
 * "the", "language" and their counterparts in the languages requests are written in.
 * Ignored only next to other words, so "en" alone is English and "en français" is French.
 */
const FILLER_WORDS = [
  'into', 'to', 'in', 'the', 'translate', 'translation', 'target', 'text', 'version', 'output', 'code',
  'a', 'al', 'el', 'la', 'en', 'hacia', 'para',
  'o', 'ao', 'pro', 'em', 'no', 'na',
  'vers', 'le', 'les', 'au',
  'nel', 'nella',
  'în',
  'auf', 'ins', 'nach', 'die', 'das', 'der', 'zu',
  'naar', 'het', 'de',
  'på', 'till', 'til',
  'uz',
  'į',
  'στα', 'στην', 'στη', 'στο', 'σε', 'η', 'την',
  'на', 'в', 'у',
  'w', 'po',
  'do', 'v',
  'u',
  'إلى', 'باللغة',
  'में', 'की',
  'sang', 'bằng',
  'เป็น',
  'ke', 'dalam',
  // "from", "to the" and "translate"
  'from', 'von', 'aus', 'desde', 'depuis', 'dal', 'dalla', 'dallo', 'från', 'fra', 'z', 'ze', 'zo', 'od', 'iz', 'из', 'от', 'від', 'з', 'із',
  'зі', 'с', 'со', 'van', 'din', 'iš', 'daripada', 'από', 'τα', 'προς', 'keelest', 'من', 'از', 'dari', 'từ', 'thành', 'qua',
  'menjadi', 'kepada', 'से', 'から', 'より', 'aux', 'alla', 'allo', 'verso', 'به', 'に', 'へ', 'への', 'で', 'を', 'は', 'و',
  '从', '從', '把', '将', '將', '到', '翻译成', '翻譯成', '翻译为', '翻譯為', '翻译到', '翻譯到', '翻成', '译成', '譯成', '译为', '譯為', '转成', '轉成',
  '에서부터', '에서', '으로', '로', '를', '을', '는', '은', '의', '와', '과', '하고', '이랑', '랑', '도',
  'จาก',
  'の', 'と', '訳', '翻訳', 'dịch', 'traduci', 'traduce', 'traducir', 'traduzir', 'traduire', 'traduis', 'übersetze', 'übersetzen',
  'übersetzung', 'vertaal', 'vertalen', 'vertaling', 'przetłumacz', 'přelož', 'prelož', 'prevedi', 'fordítsd', 'перевести', 'переведи',
  'перевод', 'перекласти', 'переклади', 'переклад', 'преведи', 'превод', 'μετάφραση', 'μετάφρασε', 'çevir', 'çeviri', 'terjemahkan',
  'terjemahan', 'แปล', 'अनुवाद', 'ترجم', 'ترجمة', 'ترجمه', '번역', '翻译', '翻譯', 'oversæt', 'översätt', 'oversett', 'käännä', 'tõlgi',
  // Vietnamese "ra" (into), Finnish and Hungarian "from the language", Hindi "को" and "का", Chinese "convert into"
  'ra', 'kielestä', 'kieleltä', 'kieleen', 'nyelvről', 'nyelvből', 'nyelvtől', 'को', 'का',
  '转换成', '轉換成', '转换为', '轉換為', '转换', '轉換', '转为', '轉為', '转', '轉',
  // Thai "into" as often typed; Chinese "change into"; Dutch "from"
  'เปน', '改成', '改为', '改為', '换成', '換成', '变成', '變成', 'uit', 'vanuit',
  // the words for "language", labels of the target, and "please" and "thanks"
  ...LANGUAGE_WORDS, ...LANGUAGE_FORMS, ...TARGET_WORDS, ...COURTESY_WORDS,
];
const FILLER = new Set(FILLER_WORDS.filter((w) => !WRITTEN_ONLY.has(exactKey(w))).map(nameKey));
const FILLER_WRITTEN = new Set(FILLER_WORDS.map((w) => exactKey(w)).filter((w) => WRITTEN_ONLY.has(w)));
/** Whether a word, as written or folded, is filler. */
const isFiller = (word: string) => FILLER.has(fold(word)) || FILLER_WRITTEN.has(word);

/**
 * Words that may stand beside a code without making it a word of a sentence: "fr please", "language: de",
 * "target language: en", "preferred language: fr", "fr version", "use fr". Beside other words a code is one only
 * after a word like "to" ("translate this to en"): "de la", "the spa" and "est vers" are not German, Spanish and Estonian.
 */
const LABEL = new Set(['code', 'locale', 'target', 'output', 'translate', 'translation', 'text', 'version', 'preferred', 'desired', 'selected',
  'requested', 'chosen', 'default', 'user', 'content', 'document', 'name', 'tag', 'use', 'using', 'set', 'response', 'reply', 'answer',
  'respond', ...LANGUAGE_WORDS, ...TARGET_WORDS, ...COURTESY_WORDS].map(nameKey));
/** The words for "language", in any of their cases: "Lets taal", "tai keel", "tai keeles". */
const LANGUAGE_WORD = new Set([...LANGUAGE_WORDS, ...LANGUAGE_FORMS].map(nameKey));

/** English verbs after which "it" is the pronoun, not Italian's code: "translate it from English", "use it". */
const IT_VERBS = new Set(['translate', 'convert', 'put', 'make', 'say', 'write', 'render', 'do', 'get', 'turn', 'change', 'rewrite',
  'keep', 'have', 'give', 'read', 'send', 'want', 'need', 'use', 'using', 'set', 'answer', 'reply', 'respond', 'speak']);

/**
 * Small words that say which way a translation goes, compared as written, or folded when
 * a request types them without accents ("الى" for "إلى", "tu" for "từ"). A word with accents
 * the small word does not have is another word: Vietnamese "Âu" (Europe) is not French "au".
 */
interface SmallWords { written: Set<string>; folded: Set<string> }
const smallWords = (list: string[]): SmallWords => ({
  written: new Set(list.map(exactKey)),
  folded: new Set(list.filter((w) => !WRITTEN_ONLY.has(exactKey(w))).map(nameKey)),
});
const accented = (word: string) => /[\u0300-\u036f]/.test(word.normalize('NFD'));
const isWord = (words: SmallWords, exact: string, folded: string) => words.written.has(exact) || (!accented(exact) && words.folded.has(folded));

/** The filler words that point at a target: "English to French", "français en anglais", "bahasa Inggris ke bahasa Indonesia". */
const DIRECTION = smallWords(['to', 'into', 'in', 'a', 'à', 'al', 'ao', 'au', 'aux', 'para', 'pro', 'en', 'em', 'vers', 'naar', 'nach',
  'ins', 'zu', 'auf', 'hacia', 'alla', 'allo', 'verso', 'ke', 'dalam', 'menjadi', 'kepada', 'sang', 'thành', 'qua', 'ra', 'na', 'v', 'u',
  'w', 'в', 'на', 'у', 'till', 'til', 'în', 'uz', 'į', 'σε', 'στα', 'στο', 'στην', 'στη', 'προς', 'إلى', 'به', 'เป็น', 'เปน', '到', '翻译成',
  '翻譯成', '翻译为', '翻譯為', '翻译到', '翻譯到', '翻成', '译成', '譯成', '译为', '譯為', '转换成', '轉換成', '转换为', '轉換為', '转换', '轉換',
  '转成', '轉成', '转为', '轉為', '转', '轉', '改成', '改为', '改為', '换成', '換成', '变成', '變成']);

/**
 * Of those, the ones that only mean "to", so that what follows them is the target even
 * when it names no language of the miners ("English to Hebrew" is refused). After the
 * others ("in", "en", "na", French "au": "anglais au Japon") it may be the variety, script
 * or region of the language before ("Chinese in traditional characters", "English in Japan").
 */
const ONLY_TO = smallWords(['to', 'into', 'a', 'à', 'al', 'ao', 'para', 'vers', 'naar', 'nach', 'ins', 'zu', 'auf', 'hacia',
  'alla', 'allo', 'verso', 'ke', 'menjadi', 'kepada', 'sang', 'thành', 'ra', 'till', 'til', 'uz', 'į', 'προς', 'إلى', 'به', 'เป็น', 'เปน', '到',
  '翻译成', '翻譯成', '翻译为', '翻譯為', '翻译到', '翻譯到', '翻成', '译成', '譯成', '译为', '譯為', '转换成', '轉換成', '转换为', '轉換為', '转换',
  '轉換', '转成', '轉成', '转为', '轉為', '转', '轉', '改成', '改为', '改為', '换成', '換成', '变成', '變成']);

/**
 * "a" also begins a phrase as an article ("Traduzir para o português a frase", "Fordítsd le magyarra
 * a szöveget"): after it, what names no language is the rest of the sentence, not a target refused.
 */
const WEAK_TO = new Set(['a']);

/**
 * Words like "to" only before a name written in some languages: "do" is Czech, Slovak, Polish,
 * Croatian and Slovene "into" ("z angličtiny do němčiny"), Portuguese "of the" ("inglês do Reino
 * Unido") and English "do" ("do it now").
 */
const TO_IN: Record<string, readonly string[]> = { do: ['cs', 'sk', 'pl', 'hr', 'sl', 'sr-Latn'] };

/** Words before the language translated from: "translate to French from English", "von Englisch". */
const FROM = smallWords(['from', 'von', 'aus', 'desde', 'depuis', 'dal', 'dalla', 'dallo', 'från', 'fra', 'van', 'uit', 'vanuit', 'z', 'ze', 'zo', 'od',
  'iz', 'из', 'от', 'від', 'з', 'із', 'зі', 'с', 'со', 'din', 'iš', 'από', 'من', 'از', 'dari', 'daripada', 'từ', 'จาก', '从', '從']);

/**
 * Words like "from" only before a name written in some languages: Portuguese "do inglês", Italian
 * "da inglese", French "de l'anglais", "du français", Spanish "del inglés", Latvian "no angļu valodas".
 */
const FROM_IN: Record<string, readonly string[]> = {
  do: ['pt'], da: ['pt', 'it'], dos: ['pt'], das: ['pt'], de: ['fr', 'es', 'pt'], du: ['fr'], des: ['fr'], del: ['es'], no: ['lv'],
};

/** Particles after the language translated from: Japanese "英語から日本語へ", Korean "영어에서", Hindi "अंग्रेज़ी से हिंदी में", Finnish "englannin kielestä". */
const FROM_AFTER = smallWords(['から', 'より', 'से', '에서', '에서부터', 'keelest', 'kielestä', 'kieleltä', 'nyelvről', 'nyelvből', 'nyelvtől']);

/**
 * Markers of the thing translated, which names the language translated from only when the
 * request names another one too: "英語を日本語に翻訳", "영어를 터키어로", "把英文翻译成中文",
 * "अंग्रेज़ी को हिंदी में"; "フランス語をお願いします" asks for French.
 */
const OBJECT_BEFORE = smallWords(['把', '将', '將']);
const OBJECT_AFTER = smallWords(['を', '를', '을', 'को', 'का']);

/**
 * Particles and words after the language translated into, and the "into" forms of names that
 * have no such particle: Japanese "日本語に", Korean "한국어로", Hindi "हिंदी में", Estonian "eesti
 * keelde"; Turkish "Türkçeye", Hungarian "magyarra", Finnish "suomeksi".
 */
const TO_AFTER = smallWords(['に', 'へ', 'への', '로', '으로', 'में', 'keelde', 'keeleks', 'kielelle', 'kieleksi', 'nyelvre', 'valodā', 'diline']);

/**
 * Words like "to" or "of" that mean "and" or "or" in some languages, with those languages: Dutch
 * "Engels en Duits" and "Engels of Frans", Czech "angličtina a němčina" and Slovene "angleščina in
 * francoščina" name two languages, not a target, when the names on both sides are written in one of them.
 */
const AND_IN: Record<string, readonly string[]> = { en: ['nl'], of: ['nl'], a: ['cs', 'sk', 'pl', 'hr', 'sl', 'sr-Latn'], in: ['sl'] };

/**
 * Words that join two names into a list: "English and French", "into English or French", "英语或者法语", "英語またはフランス語",
 * "영어 또는 프랑스어", "tiếng Anh hay tiếng Pháp", "अंग्रेज़ी अथवा हिंदी".
 */
const AND = smallWords(['and', 'or', 'et', 'ou', 'y', 'e', 'o', 'und', 'oder', 'i', 'и', 'или', 'і', 'й', 'або', 'و', 'أو', 've',
  'veya', 'és', 'vagy', 'ja', 'tai', 'och', 'eller', 'og', 'dan', 'atau', 'và', 'hoặc', 'hay', 'และ', 'หรือ', 'กับ', '和', '与', '與', '或',
  '或者', '或是', '还是', '還是', '跟', '及', '以及', '亦或', '抑或', 'と', 'や', 'か', 'または', 'あるいは', 'もしくは', 'ないし', 'および',
  '及び', '와', '과', '하고', '및', '또는', '혹은', '아니면', 'और', 'या', 'अथवा', 'तथा', 'एवं', 'व', 'και', 'ή', 'ir', 'arba', 'un', 'vai',
  'ili', 'sau', 'oraz', 'albo', 'lub', 'nebo', 'alebo', 'või', 'ali', 'ter', 'czy', 'či', 'либо', 'чи', 'și', 'şi', 'ori', 'fie', '나', '이나']);

/** Two words that join two names: Turkish "İngilizce ya da Almanca", Vietnamese "tiếng Anh hay là tiếng Pháp", "ou bien". */
const AND_PAIRS = new Set(['ya da', 'hay là', 'hoặc là', 'ou bien', 'o bien', 'ou alors', 'oder auch', 'or else'].map(nameKey));

/**
 * Whether the words from a up to b join two names into a list: a word like "and", one that means "and" between names
 * written in its languages ("Engels en Duits"), "ya da", or "and/or", with the word for "language" before it, and articles,
 * the word for "language" and a word like "to" after it ("englische Sprache oder", "para o inglês ou o francês", "al inglés
 * o al francés", "atau ke bahasa Prancis").
 */
function joinsAt(ew: string[], fw: string[], a: number, b: number): boolean {
  while (a < b - 1 && LANGUAGE_WORD.has(fw[a]!)) a++;
  // articles, and a word like "to" of the second name's own ("into English or to French", "inglés o al francés")
  while (b > a + 1 && (ARTICLES.has(fw[b - 1]!) || LANGUAGE_WORD.has(fw[b - 1]!) || directionAt(ew, fw, b - 1))) b--;
  if (b === a + 2) return AND_PAIRS.has(`${fw[a]} ${fw[a + 1]}`) || (isWord(AND, ew[a]!, fw[a]!) && isWord(AND, ew[a + 1]!, fw[a + 1]!));
  if (b !== a + 1) return false;
  const and = AND_IN[ew[a]!];
  return isWord(AND, ew[a]!, fw[a]!) || (!!and && writtenIn(ew, fw, a, -1, and) && writtenIn(ew, fw, a, 1, and));
}

/** Articles skipped before a place or a name: "English in the UK", "inglés en el Perú", "till engelska eller det franska". */
const ARTICLES = new Set(['the', 'la', 'le', 'les', 'el', 'los', 'las', 'o', 'os', 'as', 'il', 'lo', 'gli', 'het', 'die', 'der', 'das', 'dem', 'den',
  'det']);

/** Words before a place a language is spoken in: "português de Portugal", "English of the UK", "English for Serbia". */
const OF = new Set(['of', 'de', 'do', 'da', 'dos', 'das', 'del', 'du', 'des', 'di', 'della', 'dello', 'delle', 'dei', 'degli', 'von', 'van',
  'for', 'für', 'fur', 'pour', 'voor']);

/**
 * Words that make "<word> <language>" or "<language> (<word>)" a language the miners
 * do not translate ("Ancient Greek", "grec ancien", "Greek (Ancient)", "Norwegian
 * Nynorsk", "Cantonese Chinese", "Chinese Sign Language"), so the language alone must
 * not answer for it. Compared as written and folded, so "cổ" (Vietnamese "old") does
 * not stop "es CO".
 */
const OTHER_LANGUAGE = new Set([
  'ancient', 'old', 'middle', 'classical', 'archaic', 'biblical', 'koine', 'medieval', 'low',
  'ancien', 'ancienne', 'vieil', 'vieux', 'moyen', 'classique', 'médiéval', 'médiévale', 'archaïque', 'biblique',
  'antiguo', 'antigua', 'medio', 'clásico', 'clásica', 'arcaico', 'bíblico',
  'antico', 'antica', 'classico', 'classica', 'medievale', 'biblico',
  'antigo', 'antiga', 'médio', 'clássico', 'clássica',
  'oud', 'kuno', 'klasik', 'purba', 'pertengahan', 'antik', 'eski', 'cổ', 'veche', 'clasică',
  'древний', 'древняя', 'αρχαία', 'αρχαίων', '고대', '중세', '고전', 'القديمة', 'الكلاسيكية',
  'प्राचीन', 'पुरानी', 'शास्त्रीय', 'עתיקה', 'קלאסית', 'باستان', 'کلاسیک', 'kale',
  'cantonese', 'cantonés', 'cantonais', 'cantonês', 'kantonesisch', 'kantonees', 'kanton', 'kantoński', 'кантонский', 'кантонська', 'quảng',
  'hakka', 'hokkien', 'teochew', 'shanghainese', 'taishanese', 'yue',
  'creole', 'créole', 'criollo', 'criolla', 'crioulo', 'creolo', 'kreol', 'kreolisch', 'creools', 'pidgin', 'patois',
  'nynorsk', 'landsmål',
  'sign', 'signs', 'signed', 'signos', 'señas', 'signes', 'segni', 'sinais', 'gestual', 'isyarat', 'işaret', 'жестовый', 'migowy', 'braille',
  // more periods and literary standards ("Classic Chinese", "Chinese (Literary)", "Chinesisch (klassisch)", "османский турецкий")
  'classic', 'literary', 'littéraire', 'literario', 'literaria', 'letterario', 'letteraria', 'literário', 'literária', 'klassisch',
  'klassisches', 'klassische', 'klassiek', 'klassieke', 'klasyczny', 'klasyczna', 'klasická', 'klasický', 'klasična', 'klasični',
  'klasszikus', 'классический', 'классическая', 'литературный', 'литературная', 'класична', 'класичний', 'класически', 'κλασικά',
  'κλασική', 'stará', 'starý', 'stara', 'stari', 'старый', 'старая', 'stredná', 'srednja', 'medie', 'średniowieczny', 'średniowieczna',
  'středověká', 'středověký', 'средневековый', 'средневековая', 'средновековен', 'середньовічна', 'παλαιά', 'senoji', 'antic',
  'मध्यकालीन', 'पुरातन', 'תיכונה', 'rendah', 'нижний',
  'ottoman', 'ottomane', 'otomano', 'otomana', 'ottomano', 'ottomana', 'osmanisch', 'osmanisches', 'osmanische', 'osmaans', 'osmaanse',
  'osmański', 'osmańska', 'osmanská', 'osmanský', 'otomanska', 'otomanski', 'otomană', 'oszmán', 'osmanlı', 'osmani', 'османский',
  'оттоманский', 'османская', 'османська', 'османський', 'османски', 'οθωμανικά', 'العثمانية', 'عثمانی', 'עות׳מאנית', 'オスマン', '오스만',
  // more Chinese varieties, also in Chinese characters ("中文（粤语）")
  'minnan', '광둥어', ...HAN_OTHER,
  // and others ("Pennsylvania Dutch" is Pennsylvania German)
  'pennsylvania', 'pensilvania', 'pennsylvanie', 'pensilvânia', 'pensylvánská', 'пенсильванский', 'tornedalen', 'tornédalien',
  'tornedalská', 'нюнорск', 'нюношк',
  // more periods, in more of the languages requests are written in ("klassisk grekiska", "altes Griechisch", "střední angličtina")
  'klassisk', 'klassiske', 'gammel', 'gammelt', 'gammal', 'starověká', 'starověký', 'starověké', 'staroveká', 'staroveký', 'staroveké',
  'střední', 'srednji', 'srednjovjekovni', 'srednjeveška', 'srednjeveški', 'alt', 'alte', 'altes', 'alter', 'alten', 'középkori', 'közép',
  'μεσαιωνικά', 'μεσαιωνική', 'μεσαιωνικό', 'средний', 'средняя', 'літературна', 'літературний', 'orta', 'ortaçağ', 'homeric', 'homerisch',
  'attic', 'attisch', 'byzantine', 'byzantinisch', 'testament', 'antique', 'antiikin', 'antiikki', 'antikes', 'antike', 'antiek', 'antieke',
  'antikk', 'antická', 'antický', 'antički', 'античен', 'античный', 'quranic', 'koranic', 'nynorska', 'койне', '뉘노르스크', 'क्लासिक',
  'क्लासिकल', 'ओटोमन', 'उस्मानी', 'usmani', 'utsmani', 'utsmaniyah', 'османско', 'कैंटोनीज', 'कैंटोनी', 'हक्का', 'मिन्नान', 'पेंसिल्वेनिया',
  'пенсильванско',
  // other languages a name of one of theirs may be part of ("Serbo-Croatian", "Judeo-Spanish", "Yahudi Almancası" for Yiddish,
  // "Azerbaijani Turkish", "Jeju Korean")
  'serbo', 'judeo', 'judaeo', 'judéo', 'giudeo', 'yahudi', 'azerbaijani', 'azeri', 'azerbaycan', 'türkmen', 'gagavuz', 'gagauz', 'özbek',
  'kazak', 'kırgız', 'uygur', 'jeju', 'jejueo',
  // sign languages
  'gebärdensprache', 'gebarentaal', 'teckenspråk', 'tegnspråk', 'tegnsprog', 'viittomakieli', 'znakový', 'jelnyelv', 'νοηματική',
  'жестов', 'жестова', 'gestų', 'zīmju', 'viipekeel',
  // periods in the cases a request names them in ("starou řečtinu", "srednjeveško angleščino", "на древнегреческом"), and more periods
  // ("Early Modern English", "Mycenaean Greek", "ókori görög")
  'starou', 'staré', 'starého', 'starém', 'starým', 'starověkou', 'starověkého', 'starověkém', 'starověkým', 'středověkou', 'středověké',
  'středověkého', 'středověkém', 'středověkým', 'klasickou', 'klasické', 'klasického', 'klasickém', 'klasickým',
  'starú', 'starej', 'starom', 'starovekú', 'starovekej', 'starovekého', 'starovekom', 'starovekým', 'stredoveký', 'stredoveká', 'stredoveké',
  'stredovekú', 'stredovekej', 'stredovekého', 'stredovekom', 'stredovekým', 'klasickú', 'klasickej', 'klasickom',
  'staro', 'stare', 'starega', 'starem', 'starim', 'srednjeveško', 'srednjeveške', 'srednjeveškega', 'srednjeveškem', 'srednjeveškim',
  'klasično', 'klasične', 'klasičnega', 'klasičnem', 'starog', 'srednjovjekovna', 'srednjovjekovno', 'srednjovjekovnog', 'srednjovjekovnom',
  'srednjovjekovnim', 'stary', 'starą', 'starego', 'staremu', 'starożytny', 'starożytna', 'starożytnej', 'starożytną', 'starożytnego',
  'starożytnym', 'średniowiecznej', 'średniowieczną', 'średniowiecznego', 'średniowiecznym', 'klasycznej', 'klasyczną', 'klasycznego',
  'klasycznym', 'древнего', 'древнем', 'древней', 'древнюю', 'древнему', 'древним', 'древнее', 'старого', 'старом', 'старой', 'старую',
  'старому', 'старым', 'старое', 'средневекового', 'средневековом', 'средневековой', 'средневековую', 'средневековым', 'классического',
  'классическом', 'классической', 'классическую', 'классическим', 'давня', 'давньої', 'давній', 'давню', 'давнього', 'давньому', 'стара',
  'старої', 'старій', 'стару', 'середньовічної', 'середньовічній', 'середньовічну', 'середньовічного', 'середньовічний', 'класичної',
  'класичній', 'класичну', 'класичного', 'древен', 'древна', 'стар', 'старата', 'стария', 'средновековна', 'средновековния',
  'vanha', 'vanhaa', 'vanhan', 'vanhaksi', 'keskiaikainen', 'keskiaikaista', 'keskiaikaisen', 'keskiaikaiseksi', 'muinainen', 'muinaista',
  'muinaisen', 'muinaiseksi', 'klassinen', 'klassista', 'klassisen', 'klassiseksi', 'senovės', 'viduramžių', 'senąją', 'senosios',
  'senovinė', 'klasikinė', 'klasikinę', 'klasikinės', 'senā', 'seno', 'senās', 'viduslaiku', 'klasiskā', 'klasisko', 'vana', 'keskaegne',
  'klassikaline', 'antică', 'medievală', 'arhaică', 'ókori', 'régi', 'αρχαίας', 'αρχαίο', 'αρχαίου', 'παλαιάς', 'altem', 'antiken',
  'mittelalterlich', 'mittelalterliches', 'mittelalterliche', 'mittelalterlichen', 'klassischen', 'klassischem', 'klassischer', 'vieille',
  'médiévaux', 'oude', 'middeleeuws', 'middeleeuwse', 'gamla', 'gamle', 'medeltida', 'early', 'mycenaean', 'mykenisch', 'proto', 'doric',
  'ionic', 'aeolic', 'elizabethan', 'shakespearean', 'chaucerian',
  // and the early modern and late antique periods by other names ("Renaissance French", "Hellenistic Greek", "Tudor English"), and
  // Turkic languages of their own ("Chagatai Turkish", "Karamanli Turkish")
  'renaissance', 'renacentista', 'rinascimentale', 'baroque', 'barroco', 'barocco', 'barock', 'hellenistic', 'hellenistisch', 'hellénistique',
  'helenístico', 'ellenistico', 'patristic', 'tudor', 'jacobean', 'chagatai', 'chagatay', 'çağatay', 'karamanli', 'karamanlı',
  // periods written onto a Chinese, Japanese or Thai name, which the names split off ("中世英語", "古典中国語", "ภาษาอังกฤษโบราณ")
  '古', '古代', '古典', '中世', '古期', '上古', '中古', 'โบราณ', 'ยุคกลาง', 'คลาสสิก', 'คลาสสิค',
  // folded too, unless that leaves a short code-like word ("cổ" would become "co", Colombia's code)
].flatMap((w) => [exactKey(w), nameKey(w)].filter((k, i) => i === 0 || !/^[a-z]{1,3}$/.test(k))));
const otherLanguage = (exact: string, folded: string) => OTHER_LANGUAGE.has(exact) || OTHER_LANGUAGE.has(folded);

/** "Middle" and its counterparts name a region, not a period, next to "east": "Arabic (Middle East)", "árabe (Medio Oriente)", "Orta Doğu". */
const MIDDLE = new Set(['middle', 'moyen', 'medio', 'médio', 'střední', 'srednji', 'средний', 'orta', 'közép'].map(nameKey));
const EAST = new Set(['east', 'eastern', 'orient', 'oriente', 'východ', 'východní', 'východu', 'istok', 'vzhod', 'восток', 'востока',
  'doğu', 'kelet', 'keleti'].map(nameKey));

/**
 * Chinese languages whose names are words elsewhere (Indonesian "gan" and "min" address someone in a chat): another
 * language only where Chinese is named too ("Gan Chinese", "Chinese (Min)"), not in "bahasa Jepang gan".
 */
const CHINESE_ONLY = new Set(['gan', 'min', 'wu', 'xiang', 'ву']);

/** Whether the word at i makes the name one of a language the miners do not translate. */
const otherLanguageAt = (exact: string[], folded: string[], i: number) =>
  (otherLanguage(exact[i]!, folded[i]!) && !(MIDDLE.has(folded[i]!) && (EAST.has(folded[i - 1] ?? '') || EAST.has(folded[i + 1] ?? ''))))
  || (CHINESE_ONLY.has(folded[i]!) && namesChinese(exact, folded));

/**
 * Regions and scripts that pick a variety when a request names one with the
 * language: "Chinese (Hong Kong)", "Spanish (Mexico)", "Argentinian Spanish",
 * "Portuguese (Brazil)". Folded stems; those in Latin, Cyrillic or Greek letters
 * match at the start of a word, the rest anywhere ("中国香港", "البرازيل"). With
 * them, CLDR's names of those places in the languages requests are written in
 * (VARIETY_PLACES): whole words, the rest anywhere, as written when folding would
 * leave a short word ("Mỹ" is the United States, "my" is not).
 */
const VARIETIES: Array<{ of: string; to: string; stems: string[] }> = [
  { of: 'zh-cn', to: 'zh-tw', stems: [
    'hong kong', 'hongkong', 'honkong', 'macau', 'macao', 'makao', 'makau', 'ma cao', 'taiwan', 'tajvan', 'tayvan', 'taivan', 'dai loan',
    'tradition', 'tradicion', 'tradizional', 'tradycyjn', 'tradicn', 'tradicin', 'tradisional', 'traditsioon', 'truyen thong', 'phon the',
    'hagyomanyos', 'perinteinen', 'geleneksel', 'гонконг', 'хонконг', 'макао', 'тайван', 'традицион', 'традиціин', 'χονγκ κονγκ', 'ταιβαν',
    'μακαο', 'παραδοσιακ', 'هونغ كونغ', 'هنگ کنگ', 'تایوان', 'ماکائو', 'ماكاو', 'تقلیدی', 'سنتی', 'הונג קונג', 'טייוואן', 'מסורתית',
    'हांगकांग', 'ताइवान', 'पारंपरिक', 'पारंपारिक', 'ฮ่องกง', 'ไต้หวัน', 'มาเก๊า', 'ดั้งเดิม', '香港', '澳門', '澳门', '台灣', '臺灣', '台湾', '繁', '正體',
    '正体', 'ホンコン', 'タイワン', 'マカオ', '홍콩', '대만', '타이완', '마카오', '번체', '전통', 'tchaj', 'tajwan', 'roc', 'ตัวเต็ม', '伝統', '传统',
    '傳統'] },
  // simplified characters, named so that "Chinese (Simplified and Traditional)" names both and stays Chinese
  { of: 'zh-cn', to: 'zh-cn', stems: [
    'simplif', 'semplific', 'vereinfacht', 'vereenvoudigd', 'uproszcz', 'zjednodus', 'poenostavljen', 'pojednostavljen', 'egyszerusitett',
    'forenkl', 'yksinkertaistettu', 'lihtsustatud', 'vienkarsot', 'supaprastint', 'basitlestirilmis', 'gian the', 'disederhanakan',
    'упрощ', 'спрощ', 'опростен', 'απλοποιημ', 'المبسطة', 'ساده', 'מפושטת', 'सरलीकृत', 'ตัวย่อ', '简', '簡', '간체', 'mainland', '大陆', '大陸',
    '内地', '內地'] },
  { of: 'es', to: 'es-us', stems: [
    'latin', 'latein', 'latijn', 'latam', 'hispanoameric', 'amerika latin', 'america', 'amerika', 'amerique', 'my latinh', 'united states',
    'estados unidos', 'etats unis', 'eeuu', 'ee uu', 'usa', 'eua', 'amerika serikat', 'stati uniti', 'vereinigte staaten', 'hoa ky', 'mexic', 'mexik',
    'mexiq', 'messic', 'mejic', 'meksyk', 'meksik', 'argentin', 'colombi', 'kolumbi', 'chile', 'cile', 'peru', 'venezuel', 'ecuador', 'ekvador',
    'guatemal', 'cuba', 'kuba', 'bolivi', 'dominican', 'dominikan', 'hondur', 'paragua', 'salvador', 'nicaragu', 'nikaragu', 'costa ric',
    'kosta rik', 'panam', 'puerto ric', 'portoric', 'urugua', 'urugvaj', 'carib', 'karib', 'centroameric', 'sudameric', 'surameric',
    'rioplat', 'porten', 'venezolan', 'ecuatorian', 'costarricens', 'puertorriquen', 'estadounidens', 'norteameric', 'abd', 'arjantin', 'kolombi',
    'chili', 'сша', 'латин', 'америк', 'мексик', 'мексиц', 'аргентин', 'колумби', 'чили', 'перу', 'венесуэл', 'эквадор', 'кубин', 'λατινικ',
    'λατινοαμερικ', 'αμερικ', 'vereinigten staaten', 'argenty',
    'لاتین', 'مکزیک', 'مكسيك', 'أمريك', 'امریک', 'أرجنتين', 'كولومبي', 'تشيلي', 'فنزويل', 'إكوادور', 'מקסיק', 'לטינ', 'लैटिन', 'मेक्सिक',
    'मैक्सिक', 'अमेरिक', 'ละติน', 'เม็กซิ', 'อเมริกา', '拉丁', '拉美', '美洲', '墨西哥', '美国', '美國', '阿根廷', '智利', '哥伦比亚', '哥倫比亞',
    '秘鲁', '秘魯', '委内瑞拉', '委內瑞拉', 'ラテンアメリカ', 'メキシコ', 'アメリカ', 'アルゼンチン', 'コロンビア', '중남미', '라틴', '남미',
    '멕시코', '미국', '아르헨티나', '콜롬비아'] },
  { of: 'es', to: 'es-es', stems: [
    'spain', 'espana', 'espagne', 'spanien', 'spagna', 'espanha', 'spanje', 'hiszpani', 'spanyolorszag', 'ispanya', 'tay ban nha', 'castil',
    'kastil', 'peninsular', 'iberi', 'europ', 'euroop', 'evrop', 'avrupa', 'madrid', 'spanelsk', 'spanielsk', 'испани', 'европ', 'європ', 'ισπανι',
    'ευρωπ', 'اسبانیا', 'اسپانیا', 'أوروبا',
    'اروپا', 'ספרד', 'אירופ', 'स्पेन', 'यूरोप', 'สเปน', 'ยุโรป', '西班牙', 'スペイン', 'ヨーロッパ', '스페인', '欧洲', '歐洲', '유럽'] },
  { of: 'pt', to: 'pt-br', stems: [
    'brazil', 'brasil', 'bresil', 'brazyl', 'brezilya', 'бразил', 'βραζιλ', 'برازیل', 'برزیل', 'ברזיל', 'ब्राजील', 'บราซิล', '巴西', 'ブラジル', '브라질'] },
  { of: 'pt', to: 'pt-pt', stems: [
    'portugal', 'portekiz', 'bo dao nha', 'lusitan', 'europ', 'euroop', 'evrop', 'avrupa', 'lisbo', 'iberi', 'peninsular', 'continent', 'португал',
    'европ', 'європ', 'πορτογαλ', 'ευρωπ', 'برتغال', 'پرتغال', 'أوروبا', 'اروپا',
    'פורטוגל', 'אירופ', 'पुर्तगाल', 'यूरोप', 'ยุโรป', '葡萄牙', 'ポルトガル', 'ヨーロッパ', '포르투갈', '欧洲', '歐洲', '유럽'] },
].map((v) => ({ ...v, stems: v.stems.map(nameKey) }));
const BY_WORD_START = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\s]+$/u;

/** CLDR's names of the places and scripts that pick a variety, ready to compare. */
interface PlaceName { to: string; exact: string; folded: string; whole: boolean; asWritten: boolean }
const PLACE_VARIETIES: PlaceName[] = Object.entries(VARIETY_PLACES).flatMap(([to, names]) => names.map((exact) => {
  const folded = fold(exact);
  return { to, exact, folded, whole: BY_WORD_START.test(exact), asWritten: folded !== exact && [...folded.replace(/\s/g, '')].length <= 4 };
}));

/** Those names that are one word, as a tag may carry them ("pt-Brazil"). */
const PLACE_WORDS = new Set(PLACE_VARIETIES.filter((p) => /^[a-z]+$/.test(p.folded)).map((p) => p.folded));

/** Region codes in capitals that are not ISO's: Dutch "VS" and Indonesian "AS", the United States. */
const CAPS_REGIONS: Record<string, string> = { vs: 'us', as: 'us' };

/** A code or language tag ("fr", "deu", "en-gb", "zh-hant-tw", "en-us-u-ca-gregory", "en-x-private"). */
const CODE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*(?:-[a-wyz0-9](?:-[a-z0-9]{2,8})+)*(?:-x(?:-[a-z0-9]{1,8})+)?$/;

/** A tag without its extensions and private use ("en-us-u-ca-gregory" is "en-us"). */
const withoutExtensions = (tag: string) => {
  const parts = tag.split('-');
  const at = parts.findIndex((p, i) => i > 0 && p.length === 1);
  return at < 0 ? tag : parts.slice(0, at).join('-');
};

/** The table's codes ("en", "eng", "zh-hant"), as opposed to its names. */
const CODE_ALIASES = new Set(LANGUAGES.flatMap((l) => l.aliases.filter((a) => CODE.test(a))));

/** A word that is a code: one of the table's, or a tag with a region or script ("en-gb"). */
const isCode = (word: string) => CODE_ALIASES.has(word) || (word.includes('-') && CODE.test(word));

/** Longest name accepted: the longest real one is under 80 characters. */
const MAX_NAME = 160;

/** A run of characters between spaces and punctuation. */
const RUN = /[^\s(),.;:、·・?!"“”„«»\[\]{}¿¡…/*#~|<「」『』【】〔〕〈〉《》。؟،؛।+&]+/g;

/** A run shaped like a language tag with a script or a region ("ur-arab-pk", "fa-ir"): one word, not the words it spells. */
const TAG_SHAPE = /^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?$/;

interface Token { word: string; start: number; end: number }

/**
 * The words of a key and where they stand, split at spaces and punctuation, without bare
 * punctuation ("Spanyol - Amerika Latin"). A hyphenated word is split too, unless it is a
 * tag of one of the table's codes or shaped like a tag: "Ägyptisch-Arabisch" is two words,
 * "zh-Hant" and "ur-Arab-PK" one, and "en-language" two.
 */
function tokens(key: string): Token[] {
  const out: Token[] = [];
  for (const run of key.matchAll(RUN)) {
    const text = run[0];
    const split = text.split('-');
    // a tag before label words ("en-language", "es-MX-language") is one word and the labels others
    let cut = split.length;
    while (cut > 1 && LABEL.has(fold(split[cut - 1]!))) cut--;
    const head = split.slice(0, cut).join('-');
    const tag = CODE_ALIASES.has(split[0]!) || TAG_SHAPE.test(head);
    const parts = !text.includes('-') ? [text] : tag ? [head, ...split.slice(cut)] : split;
    let at = run.index!;
    for (const word of parts) {
      if (/[\p{L}\p{N}]/u.test(word)) out.push({ word, start: at, end: at + word.length });
      at += word.length + 1;
    }
  }
  return out;
}

/** The words of a key, as tokens() splits it. */
export const wordsOf = (key: string): string[] => tokens(key).map((t) => t.word);

/**
 * The positions of the words that are not filler, or of all of them if nothing else is
 * left, or of the codes if only filler is left ("en language"). Among bare codes a filler
 * word that is also a code stays one: "fr, de" names two languages, where "de inglés" is "inglés".
 */
function kept(words: string[]): number[] {
  const all = words.map((_, i) => i);
  if (words.length < 2) return all;
  // a word like "and" between two labels is filler too ("de bitte und danke")
  const filler = (i: number) => isFiller(words[i]!) || (i > 0 && i + 1 < words.length && isWord(AND, words[i]!, fold(words[i]!))
    && LABEL.has(fold(words[i - 1]!)) && LABEL.has(fold(words[i + 1]!)));
  const keep = all.filter((i) => !filler(i));
  if (!keep.length) {
    // filler only ("en language", "the no"): its codes, if any
    const codes = all.filter((i) => isCode(words[i]!));
    return codes.length ? codes : all;
  }
  if (keep.every((i) => isCode(words[i]!))) return all.filter((i) => !filler(i) || isCode(words[i]!));
  return keep;
}

/**
 * The keys a name is filed under, as written and folded: whole, as words, and as words
 * without filler. A name of a language the miners do not translate is filed whole and as
 * words only: without "do", Vietnamese "Tiếng Do Thái" (Hebrew) would be "tiếng Thái" (Thai).
 */
export function keysFor(name: string, withoutFiller = true): { exact: string[]; folded: string[] } {
  const keys = (key: string) => {
    const words = wordsOf(key);
    const keep = withoutFiller ? kept(words).map((i) => words[i]!) : words;
    // without filler, a short code-like word is no name: Vietnamese "Na Uy" (Norwegian) is not "UY", Uruguay
    const bare = keep.join(' ');
    const short = bare !== words.join(' ') && /^[a-z]{1,3}$/.test(fold(bare));
    return [...new Set([key, words.join(' '), short ? '' : bare])].filter((k) => [...k].length > 1);
  };
  const exact = exactKey(name);
  const asWritten = keys(exact);
  // a short code-like key that only folding produced ("séc" -> "sec") would answer for an unrelated abbreviation
  const folded = keys(fold(exact)).filter((k) => !/^[a-z]{1,3}$/.test(k) || asWritten.includes(k));
  return { exact: asWritten, folded };
}

const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l] as const));
const EXACT = new Map<string, Language>();
const FOLDED = new Map<string, Language>();

/** What a name of a language the miners do not translate resolves to before findLanguage answers null. */
const NONE: Language = { code: '', name: 'a language these miners do not translate', aliases: [] };

/** Keys two languages both claim as written. The first claim stands; the tests require none. */
export const CONFLICTS: Array<{ key: string; kept: string; also: string; name: string }> = [];

/**
 * Folded keys that match only as written: those two languages share once accents go,
 * and those language-names.ts lists ("tieng han" is tiếng Hàn, Korean, or tiếng Hán, Chinese).
 */
export const AMBIGUOUS = new Set<string>(ONLY_AS_WRITTEN);

/** The languages that wrote each key in language-names.ts, for the words like "to" that may mean "and". */
const WRITERS = new Map<string, Set<string>>();

/**
 * The most words in a name of a language the miners do not translate, and the words such names
 * start with; the same for the names of more than one word of the miners' own languages.
 */
let longestNone = 0;
const NONE_STARTS = new Set<string>();
let longestName = 0;
const NAME_STARTS = new Set<string>();

function file(name: string, language: Language, writer?: string): void {
  const { exact, folded } = keysFor(name, language !== NONE);
  for (const key of exact) {
    const had = EXACT.get(key);
    if (!had) EXACT.set(key, language);
    else if (had !== language) CONFLICTS.push({ key, kept: had.code, also: language.code, name });
  }
  for (const key of folded) {
    if (AMBIGUOUS.has(key)) continue;
    const had = FOLDED.get(key);
    if (!had) FOLDED.set(key, language);
    else if (had !== language) { FOLDED.delete(key); AMBIGUOUS.add(key); }
  }
  if (writer) for (const key of [...exact, ...folded]) (WRITERS.get(key) ?? WRITERS.set(key, new Set()).get(key)!).add(writer);
  for (const key of [...exact, ...folded]) {
    const words = wordsOf(key);
    if (language === NONE) {
      longestNone = Math.max(longestNone, words.length);
      NONE_STARTS.add(words[0]!);
    } else if (words.length > 1) {
      longestName = Math.max(longestName, words.length);
      NAME_STARTS.add(words[0]!);
    }
  }
}
for (const l of LANGUAGES) for (const a of l.aliases) file(a, l);
for (const [writer, byCode] of Object.entries(NAMES_ELSEWHERE)) {
  for (const [code, names] of Object.entries(byCode)) {
    const language = BY_CODE.get(code);
    if (!language) throw new Error(`language-names.ts names a language the table does not have: ${code}`);
    for (const name of names) file(name, language, writer);
  }
}
for (const names of Object.values(NOT_TRANSLATED)) for (const name of names) file(name, NONE);
for (const [name, writers] of Object.entries(TABLE_WRITERS)) {
  const { exact, folded } = keysFor(name);
  for (const key of [...exact, ...folded]) for (const w of writers) (WRITERS.get(key) ?? WRITERS.set(key, new Set()).get(key)!).add(w);
}

/**
 * Names of widely used languages the miners do not translate ("Hebrew", "hébreu", "Ibrani"),
 * folded. Unlike the names above they do not stop a name they are part of, since "Irish
 * English" is English; they stop a request that names one apart from one of the miners'
 * languages ("English and Hebrew", "anglais en hébreu") or with a place in brackets.
 */
const UNTRANSLATED = new Set(OTHER_NAMES);
const LONGEST_OTHER = Math.max(1, ...OTHER_NAMES.map((n) => n.split(' ').length));

/** Names of places that hold a name of a language ("China", "South Korea", "Inggris Raya", "Ireland"), folded. */
const PLACES = new Set(PLACE_NAMES);
const LONGEST_PLACE = Math.max(1, ...PLACE_NAMES.map((n) => n.split(' ').length));

/**
 * Czech, Slovak, Croatian, Serbian and Slovene locatives of region names that spell a name of a language of the miners
 * ("angličtina v Japonsku", "engleski u Japanu", "angleščina na Japonskem"): places only right after "v", "w" or "u", or after
 * "na" when Slovene, in -skem, and in Czech and Slovak "na Slovensku" (in Slovakia). Elsewhere they name the language, as Polish
 * writes it after "po" ("po japońsku", in Japanese) and after other words ("na polsku", "do polsku"); a letter only Polish writes
 * ("estońsku") makes it Polish anywhere.
 */
const LOCATIVES = new Set(LOCATIVE_PLACE_NAMES);
const locativeAt = (ew: string[], fw: string[], a: number, lead?: string) => {
  // the word before it, or before the words given ("v" in "angličtina v Japonsku" when they begin after it)
  const before = a > 0 ? fw[a - 1] : lead;
  return LOCATIVES.has(fw[a]!) && !/[ąęłńśźż]/.test(ew[a]!)
    && (['v', 'w', 'u'].includes(before ?? '') || (before === 'na' && (fw[a]!.endsWith('skem') || fw[a] === 'slovensku')));
};

/** Whether a key, whole or without filler, is the name of a widely used language the miners do not translate. */
function untranslated(key: string): boolean {
  const words = wordsOf(key);
  if (!words.length) return false;
  const folded = words.map(fold);
  return UNTRANSLATED.has(folded.join(' ')) || UNTRANSLATED.has(kept(words).map((i) => folded[i]!).join(' '));
}

/** Region and script codes, and the registered variants of the miners' languages that have no digit ("en-oxendict", "zh-pinyin"). */
const REGIONS = new Set(REGION_CODES);
const SCRIPTS = new Set(SCRIPT_CODES);
const VARIANTS = new Set(['oxendict', 'scotland', 'basiceng', 'boont', 'scouse', 'pinyin', 'wadegile', 'hepburn', 'kkcor', 'polyton',
  'monoton', 'fonipa', 'fonupa', 'rozaj', 'biske', 'njiva', 'osojs', 'solba', 'lipaw', 'nedis', 'tarask', 'guoyu']);

/**
 * Whether a subtag after the language is a region, a script or a variant ("gb", "419", "hant", "1996"), or a place the
 * names know ("pt-Brazil", "en-Japan"), not a word ("no-show", "de-facto").
 */
const subtag = (s: string) =>
  REGIONS.has(s) || /^\d{3}$/.test(s) || SCRIPTS.has(s) || (/^(?:[a-z0-9]{5,8}|\d[a-z0-9]{3})$/.test(s) && (/\d/.test(s) || VARIANTS.has(s)))
  || PLACES.has(s) || PLACE_WORDS.has(s);

/**
 * The language of a language tag, the tag shortened until it is one of the table's codes
 * ("en-gb", "zh-hant-tw", "cmn-hant-tw"). A three-letter second subtag is a language of its
 * own: "zh-cmn" is Mandarin, but "zh-yue" Cantonese and "no-nyn" Nynorsk are none of the miners'.
 * What it drops must be regions, scripts or variants: "no-show", "de-facto" and "zh-en" are no tags.
 */
function byTag(word: string): Language | null {
  if (!CODE.test(word) || !word.includes('-')) return null;
  const tag = withoutExtensions(word);
  if (tag !== word) return CODE_ALIASES.has(tag) ? EXACT.get(tag) ?? null : byTag(tag);
  const parts = tag.split('-');
  if (/^[a-z]{3}$/.test(parts[1]!)) {
    const rest = parts.slice(1).join('-');
    const own = !CODE_ALIASES.has(parts[1]!) ? null : rest.includes('-') ? byTag(rest) : EXACT.get(rest) ?? null;
    const primary = EXACT.get(parts[0]!);
    return own && primary && base(own.code) === base(primary.code) ? own : null;
  }
  const dropped: string[] = [];
  while (parts.length > 1) {
    dropped.unshift(parts.pop()!);
    const shorter = parts.join('-');
    const hit = CODE_ALIASES.has(shorter) ? EXACT.get(shorter) : undefined;
    if (!hit) continue;
    // the old tags "zh-hakka", "zh-xiang" and "zh-min-nan" name Chinese languages of their own
    if (dropped.some((d) => otherLanguage(d, d) || CHINESE_ONLY.has(d) || !subtag(d))) return null;
    // a script says the variety before a region: "zh-Hans-TW" is Simplified, "cmn-Hant-CN" Traditional
    if (parts.slice(1).some((p) => SCRIPTS.has(p))) return hit;
    const scripts = dropped.filter((d) => SCRIPTS.has(d));
    const written = scripts.length ? variety(hit, scripts, new Set(scripts)) : hit;
    return written !== hit ? written : variety(hit, dropped, new Set(dropped));
  }
  return null;
}

/**
 * A name as written, or folded. A short word typed with accents of its own ("tại", "thải", "és")
 * is another word, not a name typed without them ("Tai", "Thai", "es").
 */
const one = (exact: string, folded: string): Language | null => {
  const hit = EXACT.get(exact);
  if (hit) return hit;
  if (accented(exact) && (CODE_ALIASES.has(folded) || (!folded.includes(' ') && [...folded].length <= 4))) return null;
  return FOLDED.get(folded) ?? null;
};

/** The generic language of a family, which its varieties refine. */
const GENERIC: Record<string, string> = { zh: 'zh-cn', es: 'es', pt: 'pt' };

/**
 * The varieties of a family's generic language some words name: by a tag ("zh-Hant"), a region
 * code ("tw", "MX") or a region or script ("Hong Kong", "Argentina", "Simplified", "Mỹ"). The language's
 * own code in small letters is not a region ("Spanish (es)" is Spanish); in capitals, or in a
 * tag, it is ("es (ES)" and "es-Latn-ES" are Spanish of Spain).
 */
function varietiesIn(language: Language, words: string[], regions: ReadonlySet<string>): Set<Language> {
  const family = base(language.code);
  const picks = new Set<Language>();
  for (const w of words) {
    if (w === family && !regions.has(w)) continue;
    // a small word in small letters is no region: Czech "ve" (in) and Turkish "ve" (and) are not Venezuela
    if (!regions.has(w) && (isFiller(w) || ARTICLES.has(w) || OF.has(w) || isWord(AND, w, w) || isWord(DIRECTION, w, w) || isWord(FROM, w, w))) continue;
    const region = regions.has(w) ? CAPS_REGIONS[w] ?? w : w;
    const tagged = w.includes('-') ? (isCode(w) ? one(w, '') ?? byTag(w) : null) : /^[a-z0-9]{2,4}$/.test(region) ? EXACT.get(`${family}-${region}`) : null;
    if (tagged && base(tagged.code) === family) picks.add(tagged);
  }
  // codes as written, so Vietnamese "có" is not "co", Colombia; the rest with accents folded
  const folded = words.map(fold);
  const context = ` ${folded.join(' ')}`;
  for (const v of VARIETIES) {
    if (v.of !== language.code) continue;
    if (v.stems.some((stem) => (BY_WORD_START.test(stem) ? context.includes(` ${stem}`) : context.includes(stem)))) picks.add(BY_CODE.get(v.to)!);
  }
  const written = ` ${words.join(' ')} `;
  const plain = ` ${folded.join(' ')} `;
  for (const p of PLACE_VARIETIES) {
    const to = BY_CODE.get(p.to)!;
    if (base(p.to) !== family || picks.has(to)) continue;
    const hit = p.whole
      ? written.includes(` ${p.exact} `) || (!p.asWritten && plain.includes(` ${p.folded} `))
      : written.includes(p.exact) || (!p.asWritten && plain.includes(p.folded));
    if (hit) picks.add(to);
  }
  // places in a list, one of which picks no variety, name the language at large: "Chinese in China and Taiwan"
  const ands = words.flatMap((w, i) => (isWord(AND, w, folded[i]!) ? [i] : []));
  if (picks.size && ands.length) {
    const cuts = [-1, ...ands, words.length];
    for (let n = 1; n < cuts.length; n++) {
      const group = words.slice(cuts[n - 1]! + 1, cuts[n]);
      if (group.length && placeWhole(group.map(fold)) && !varietiesIn(language, group, regions).size) picks.add(language);
    }
  }
  return picks;
}

/**
 * A language made the variety other words name ("Chinese" with "Hong Kong", "Spanish" with
 * "MX"). Two varieties named at once, or a variety and the language itself ("Simplified and
 * Traditional"), leave the language as it was.
 */
function variety(language: Language, words: string[], regions: ReadonlySet<string>): Language {
  if (GENERIC[base(language.code)] !== language.code || !words.length) return language;
  const picks = varietiesIn(language, words, regions);
  return picks.size === 1 ? [...picks][0]! : language;
}

/** The variety a name of a language says itself: "Traditional Chinese", "Chinese (Simplified)", "zh-CN", but not "Chinese". */
function says(language: Language, words: string[], regions: ReadonlySet<string>): Language | null {
  const generic = BY_CODE.get(GENERIC[base(language.code)] ?? '');
  if (!generic) return null;
  if (language !== generic) return language;
  return varietiesIn(generic, words, regions).has(generic) ? generic : null;
}

/**
 * Of a language and its own varieties ("português brasileiro", "Taiwanese Mandarin"), the one
 * variety; of two varieties ("Brazilian and European Portuguese"), the language.
 */
function narrowest(languages: Language[]): Language | null {
  const family = base(languages[0]!.code);
  if (!languages.every((l) => base(l.code) === family)) return null;
  const varieties = languages.filter((l) => l.code !== GENERIC[family]);
  return varieties.length === 1 ? varieties[0]! : varieties.length > 1 ? BY_CODE.get(GENERIC[family]!) ?? null : null;
}

/**
 * Chinese "英译中" (English into Chinese) and the like: one character for each language with 译, 譯,
 * 翻, 转 or 轉 between them. 中 and 汉 are Chinese, in traditional characters when written so ("英譯中",
 * "英譯漢"); 简 and 簡 simplified, 繁 traditional ("英译繁中"). One language on both sides is none.
 */
const HAN_SHORT: Record<string, string> = {
  中: 'zh-cn', 汉: 'zh-cn', 漢: 'zh-tw', 简: 'zh-cn', 簡: 'zh-cn', 简中: 'zh-cn', 簡中: 'zh-cn', 繁: 'zh-tw', 繁中: 'zh-tw',
  英: 'en', 日: 'ja', 韩: 'ko', 韓: 'ko', 法: 'fr', 德: 'de', 俄: 'ru', 西: 'es', 葡: 'pt', 意: 'it', 阿: 'ar', 泰: 'th', 越: 'vi',
};
const HAN = '简中|簡中|繁中|[中汉漢简簡繁英日韩韓法德俄西葡意阿泰越]';
const HAN_PAIR = new RegExp(`^(${HAN}) ?(译|譯|翻|转|轉) ?(${HAN})文?$`);
/**
 * Two of those characters before 文, 语 or 語, which name two languages: "中英文", "英法文", "中日文"; not the 西 of 巴西
 * (Brazil) in "巴西葡语".
 */
const HAN_BOTH = /((?<!巴)西|[中汉漢英日韩韓法德俄葡意阿泰越])(?=([中汉漢英日韩韓法德俄西葡意阿泰越])[文语語])/g;
const hanCode = (c: string, by: string) => ((c === '中' || c === '汉') && by === '譯' ? 'zh-tw' : HAN_SHORT[c]!);

/**
 * The tag an Accept-Language list prefers ("fr-FR,fr;q=0.9,en;q=0.8" is "fr-FR"): the highest weight,
 * the first of equals, never "*" or a weight of 0; "" if none is acceptable. Undefined when the text is
 * not such a list with weights.
 */
function preferredTag(raw: string): string | undefined {
  if (!/;\s*q\s*=/i.test(raw)) return undefined;
  const entries = raw.split(',').map((e) => /^\s*([A-Za-z]{1,8}(?:[-_][A-Za-z0-9]{1,8})*|\*)\s*(?:;\s*q\s*=\s*([01](?:\.\d{0,3})?)\s*)?$/.exec(e));
  if (entries.some((m) => !m)) return undefined;
  let best = '';
  let weight = 0;
  for (const m of entries as RegExpExecArray[]) {
    const q = m[2] === undefined ? 1 : Number(m[2]);
    if (m[1] !== '*' && q > weight) { best = m[1]!; weight = q; }
  }
  return best;
}

/**
 * A language as a request names it ("French", "fr", "zh-CN", "Simplified Chinese",
 * "Inggris", "en français", "American English", "en (UK)", "Chinese (Hong Kong)",
 * "English to French", "fr-FR,fr;q=0.9"), or null when it names none, two with nothing to
 * say which is the target, only the one translated from, or a language the miners do not
 * translate ("Ancient Greek", "Cantonese", "English to Hebrew").
 */
export function findLanguage(raw: unknown): Language | null {
  if (typeof raw !== 'string' || raw.length > MAX_NAME) return null;
  const preferred = preferredTag(raw);
  if (preferred !== undefined) return preferred ? findLanguage(preferred) : null;
  const exact = exactKey(raw);
  if (!exact) return null;
  const pair = HAN_PAIR.exec(exact);
  if (pair) {
    const from = hanCode(pair[1]!, pair[2]!);
    const to = hanCode(pair[3]!, pair[2]!);
    return from === to ? null : BY_CODE.get(to) ?? null;
  }
  // Chinese "中英文" (Chinese and English), "英法文": two languages' characters before 文 or 语 name both
  for (const m of raw.normalize('NFKC').matchAll(HAN_BOTH)) if (base(HAN_SHORT[m[1]!]!) !== base(HAN_SHORT[m[2]!]!)) return null;
  // two capital letters are a region code ("es (ES)", "Spanish (PT)")
  const capitals = new Set([...raw.normalize('NFKC').matchAll(/(?<![\p{L}\p{N}])[A-Z]{2}(?![\p{L}\p{N}])/gu)].map((m) => m[0].toLowerCase()));
  const language = resolve(exact, true, capitals);
  return language === NONE ? null : language;
}

/** A language a request names, where its words stand, and whether it is named as the one translated from. */
interface Found { i: number; end: number; language: Language; code: boolean; source: Source }

/**
 * Vietnamese names of one syllable, which are words of a sentence too ("anh ấy" is "he", "pháp luật"
 * "law", "nhật ký" "diary"): a language alone or after a word like "sang", not among other words.
 */
const VI_BARE = new Set(['anh', 'đức', 'pháp', 'séc', 'nga', 'nhật', 'hàn', 'việt', 'thái', 'phap', 'nhat', 'viet']);

/**
 * Names that are words of other languages: Dutch "Lets" (Latvian) is English "let's", Estonian "tai" (Thai) Lithuanian
 * "this". A name only after a word like "to", or before a particle or a label ("naar het Lets", "tai keelde", "Lets taal").
 */
const WORDLIKE = new Set(['lets', 'tai']);

/**
 * Words that say a clause is not wanted, and so exclude the languages it names after them: "not English", "do not translate the
 * message into German", "never use English", "non tradurre in tedesco", "μην", "jangan", "อย่า". Not "no", "не", "nicht", "pas",
 * "không", "tidak" or "bukan", which as often ask a question or are polite ("bạn có thể dịch sang tiếng Anh không").
 */
const NOT = smallWords(['not', 'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wont', 'never', 'neither', 'nor', 'non', 'não', 'nem', 'jamais',
  'nunca', 'niemals', 'nooit', 'aldrig', 'mitte', 'μην', 'όχι', 'ποτέ', 'لا', 'ليس', 'وليس', 'لم', 'نه', 'לא', 'jangan', 'ไม่', 'ไม่ต้อง', 'อย่า',
  'ไม่เอา', 'avoid', 'skip', 'exclude', 'omit', 'đừng', 'älä']);

/**
 * Words like "without" and "except", which exclude the language right after them, over small words only: "without English",
 * "except for French", "with the exception of French", "sans anglais", "kromě angličtiny", "χωρίς αγγλικά", "بدون الإنجليزية",
 * "ngoại trừ tiếng Anh", "ยกเว้นภาษาอังกฤษ"; "without changes, translate to English" keeps English.
 */
const EXCEPT = smallWords(['without', 'except', 'excluding', 'exception', 'ohne', 'außer', 'ausser', 'statt', 'anstatt', 'anstelle', 'sans',
  'sauf', 'excepté', 'hormis', 'ni', 'sin', 'excepto', 'salvo', 'sem', 'exceto', 'senza', 'tranne', 'eccetto', 'invece', 'zonder', 'behalve',
  'utan', 'utom', 'förutom', 'istället', 'bortsett', 'uden', 'undtagen', 'bortset', 'uten', 'unntatt', 'ilman', 'paitsi', 'ilma', 'kivéve',
  'izņemot', 'nevis', 'išskyrus', 'vietoj', 'bez', 'oprócz', 'zamiast', 'wyjątkiem', 'kromě', 'namísto', 'okrem', 'namiesto', 'osim', 'umjesto',
  'umesto', 'razen', 'brez', 'namesto', 'без', 'кроме', 'крім', 'вместо', 'замість', 'освен', 'χωρίς', 'εκτός', 'αντί', 'fără', 'excepția',
  'بدون', 'باستثناء', 'عدا', 'سوى', 'دون', 'بدلا', 'إلا', 'بجز', 'جز', 'בלי', 'חוץ', 'במקום', 'tanpa', 'kecuali', 'selain', 'ยกเว้น',
  'นอกจาก', 'แทน', 'बिना', 'सिवाय', 'trừ']);

/** Two words that do the same, compared as written, or folded when written without accents: "other than", "à part", "en lugar de". */
const pairs = (list: string[]) => ({
  written: new Set(list.map(exactKey)),
  folded: new Set(list.filter((p) => !accented(p)).map(nameKey)),
});
const EXCEPT_PAIRS = pairs(['other than', 'rather than', 'instead of', 'anything but', 'everything but', 'all but', 'anything except', 'à part',
  'au lieu', 'en lugar', 'en vez', 'em vez', 'em lugar', 'in plaats', 'i stedet', 'în loc', 'به جای', 'thay vì', 'ما عدا', 'välja arvatud']);
/** Imperatives that say not to translate, as two words: "ne fordítsd németre", "nu traduce în engleză", "не переводи на английский". */
const NOT_PAIRS = pairs(['ne fordítsd', 'ne fordítsa', 'nu traduce', 'nu traduceți', 'nie tłumacz', 'nie tłumaczcie', 'ne překládej',
  'ne překládejte', 'ne prekladaj', 'ne prekladajte', 'ne prevodi', 'ne prevodite', 'ne prevajaj', 'не переводи', 'не переводите',
  'не перекладай', 'не перекладайте', 'не превеждай', 'не превеждайте', 'nicht übersetzen', 'ne traduis', 'ne traduisez', 'no traduzcas',
  'no traduzca', 'no traduzcan', 'niet vertalen', 'ikke oversæt', 'ikke oversett', 'μη μεταφράσεις', 'μην μεταφράσεις', 'μην μεταφράζεις']);

/** Chinese written onto the words before a name: "不要翻译成德语", "我不要英文", "别翻译成英文"; "除了英文", "非英文". */
const HAN_NOT = /(?:不要|不用|别|別|勿|不是|没有|沒有|无需|無需|不需要|不必|千万别|千萬別)$/;
const HAN_EXCEPT = /(?:除了|除|而不是|而非)$|^非$/;

/** Whether the word at j says not to (a clause), or is a word like "without" (a preposition); "non-native" is the latter. */
function notAt(ew: string[], fw: string[], j: number): 'clause' | 'except' | null {
  if (isWord(NOT, ew[j]!, fw[j]!) || HAN_NOT.test(ew[j]!)) return 'clause';
  if (isWord(EXCEPT, ew[j]!, fw[j]!) || HAN_EXCEPT.test(ew[j]!)) return 'except';
  return null;
}

/** Whether the words at j - 1 and j are such a pair. */
function notPairAt(ew: string[], fw: string[], j: number): 'clause' | 'except' | null {
  if (j < 1) return null;
  const written = `${ew[j - 1]} ${ew[j]}`;
  const folded = `${fw[j - 1]} ${fw[j]}`;
  if (NOT_PAIRS.written.has(written) || NOT_PAIRS.folded.has(folded)) return 'clause';
  if (EXCEPT_PAIRS.written.has(written) || EXCEPT_PAIRS.folded.has(folded)) return 'except';
  return null;
}

/**
 * Words after a name that exclude it: Turkish "İngilizce hariç", "İngilizce değil", "Almancaya çevirme"; Korean "영어 말고", "영어로
 * 번역하지 마세요"; Hindi "अंग्रेज़ी नहीं", "अंग्रेज़ी के बिना", "अनुवाद न करें"; Chinese "英语除外"; Japanese "英語以外"; Hungarian "angol
 * nélkül"; Finnish "englannin sijaan".
 */
const POST_NOT = smallWords(['hariç', 'haricinde', 'dışında', 'değil', 'olmadan', 'yerine', 'çevirme', 'çevirmeyin', 'çevirmeyiniz', 'çevirmeden',
  '제외', '제외하고', '말고', '마', '마세요', '마십시오', '말아', '말아요', '말아줘', '말아주세요', '빼고', '없이', '아니고', '아니라', '대신', '않고',
  '않게', '않도록', '안', '못', 'नहीं', 'बिना', 'छोड़कर', 'अलावा', 'न', 'मत', 'बजाय', 'सिवाय', '除外', '以外', '不要', 'nélkül', 'helyett',
  'kivételével', 'sijaan', 'asemel', 'vietā', 'ausgenommen']);
/** Japanese verbs and words after a name that exclude it: "ドイツ語に翻訳しないで", "英語を除いて", "英語ではなく", "英語抜きで". */
const JA_NOT = /ではなく|じゃなく|しないで|ないで|以外|除いて|除く|除き|抜きで|なしで|不要|禁止|しないこと|せずに/;
/** Words between a name and those: particles and the verb they negate ("英語に翻訳しないで", "영어로 번역하지 마", "अंग्रेज़ी में अनुवाद न करें"). */
const POST_PASS = /翻訳|翻译|翻譯|번역|अनुवाद|แปล|^\p{Script=Hangul}+지$|^(?:के|की|का|को)$/u;

/** Words that end the clause a "not" is in: "not English but French", "I don't speak French, so translate to English". */
const BUT = smallWords(['but', 'aber', 'sondern', 'dann', 'mais', 'puis', 'pero', 'sino', 'mas', 'porém', 'ma', 'però', 'poi', 'maar', 'men',
  'mutta', 'vaan', 'aga', 'vaid', 'hanem', 'ale', 'lecz', 'но', 'але', 'а', 'ama', 'fakat', 'ancak', 'tapi', 'tetapi', 'namun', 'nhưng', 'แต่',
  '但', '但是', '而', '可是', '不过', '不過', 'でも', 'しかし', 'けど', '하지만', '그러나', 'लेकिन', 'परंतु', 'बल्कि', 'αλλά', 'dar', 'însă',
  'لكن', 'ولكن', 'بل', 'اما', 'ولی', 'אבל', 'so', 'then', 'please', 'pls', 'plz']);

/**
 * Verbs a "not" may stand right before, over adverbs: "do not translate this into German", "never use English", "don't want to translate
 * it into English". Reading back from a language, past such a verb only "not" or an adverb may come for "not" to exclude it: "I don't
 * speak French translate to English" asks for English.
 */
const VERBS = new Set(['translate', 'translated', 'translating', 'use', 'using', 'reply', 'respond', 'answer', 'speak', 'write', 'say', 'put',
  'make', 'convert', 'render', 'include', 'add', 'leave', 'output', 'return', 'show', 'give', 'send', 'turn', 'change', 'switch', 'type',
  'traduci', 'traduce', 'traducir', 'traduzir', 'traduire', 'traduis', 'traduisez', 'tradurre', 'traduca', 'traduzca', 'traduzcas', 'traduza',
  'traduceți', 'übersetze', 'übersetzen', 'vertaal', 'vertalen', 'przetłumacz', 'tłumacz', 'přelož', 'prelož', 'prevedi', 'fordítsd',
  'перевести', 'переведи', 'переводи', 'переводите', 'перекласти', 'переклади', 'перекладай', 'преведи', 'μετάφρασε', 'μεταφράσεις',
  'μεταφράστε', 'çevir', 'terjemahkan', 'แปล', 'अनुवाद', 'ترجم', '번역', '翻译', '翻譯', '訳', '翻訳', 'dịch', 'oversæt', 'översätt',
  'oversett', 'käännä', 'tõlgi'].map(nameKey));
const ADVERBS = new Set(['please', 'pls', 'ever', 'even', 'you', 'to', 'just', 'really', 'actually', 'simply', 'it', 'need', 'want', 'have',
  'like', 'wish', 'try'].map(nameKey));

/** Words between a language and one after it that make the first its source: "English into German", "the English text into German". */
function intoBetween(ew: string[], fw: string[], a: number, b: number): boolean {
  let to = 0;
  for (let j = a; j < b; j++) {
    if (directionAt(ew, fw, j)) to++;
    else if (!ARTICLES.has(fw[j]!) && !LANGUAGE_WORD.has(fw[j]!) && fw[j] !== 'text') return false;
  }
  return to === 1;
}

/** Whether a word like "to" at k has "not" before it in its clause: "do not translate English into German", "不要翻译成德语". */
function notBeforeTo(exact: string, toks: Token[], ew: string[], fw: string[], k: number): boolean {
  for (let j = k - 1; j >= 0; j--) {
    if (/[^\s\p{L}\p{N}-]/u.test(exact.slice(toks[j]!.end, toks[j + 1]!.start))) return false;
    if (notPairAt(ew, fw, j) || notAt(ew, fw, j)) return true;
    if (isWord(BUT, ew[j]!, fw[j]!)) return false;
  }
  return false;
}

function resolve(exact: string, top: boolean, capitals: ReadonlySet<string>): Language | null {
  // 1. the whole name, as written, then folded
  const whole = one(exact, fold(exact));
  if (whole) return whole;
  const toks = tokens(exact);
  const ew = toks.map((t) => t.word);
  const fw = ew.map(fold);
  if (!ew.length) return null;
  // 2. its words without punctuation
  const asWords = one(ew.join(' '), fw.join(' '));
  if (asWords) return asWords;
  // 3. a target named after the source ("English to French", "French to en", "English to Tiếng Do Thái")
  if (top) {
    const target = direction(exact, toks, ew, fw, capitals);
    if (target !== undefined) return target;
  }
  // A code among other words is a word of the sentence ("de la", "the spa", "est vers", "no translation", "translate
  // it"), unless they are labels ("fr please", "language: de") or a word like "to" or "from" just before it ("to en"),
  // with articles if one of those says it is a code ("the zh language", "into the fr"). "no" first is English unless
  // written "NO".
  // punctuation between two words: "de" before a name across it is no "from" ("DE (Hindi)")
  const across = (a: number, b: number) => /[^\s\p{L}\p{N}]/u.test(exact.slice(toks[a]!.end, toks[b]!.start));
  // a word like "and" between two labels is one too ("fr please and thanks", "fr svp et merci", though "et" is Estonian's code)
  const joinedLabel = (j: number) => j > 0 && j + 1 < fw.length && isWord(AND, ew[j]!, fw[j]!) && LABEL.has(fw[j - 1]!) && LABEL.has(fw[j + 1]!);
  const labelAt = (j: number) => LABEL.has(fw[j]!) || joinedLabel(j);
  // "it" after a verb or a word like "to" is the pronoun ("translate it", "into it"), unless written "IT"
  const codeAt = (i: number) => isCode(ew[i]!) && !joinedLabel(i) && !(i === 0 && ew.length > 1 && ew[0] === 'no' && !capitals.has('no'))
    && !(ew[i] === 'it' && i > 0 && !capitals.has('it') && (IT_VERBS.has(fw[i - 1]!) || directionAt(ew, fw, i - 1)));
  const toWord = (j: number) => directionAt(ew, fw, j) || isWord(FROM, ew[j]!, fw[j]!);
  const bare = (i: number) => {
    let p = i - 1;
    while (p >= 0 && ARTICLES.has(fw[p]!)) p--;
    const to = p >= 0 && toWord(p);
    const cue = to || ew.some((_, j) => j !== i && labelAt(j));
    return ew.every((_, j) => j === i || labelAt(j) || (j === p && to) || (cue && j < i && ARTICLES.has(fw[j]!)));
  };
  // 4. without filler words at either end, fewest first ("into French", "into allemand de Pennsylvanie", and
  // "into Do Thái" is Do Thái, Hebrew, before Thái), then without any ("en français", "bahasa Inggris"). Named
  // only as the language translated from ("from English", "अंग्रेज़ी से"), it is no target.
  // a name that is also a word ("Lets", "tai") is one only after a word like "to", an article or a label, or before a particle or
  // the word for "language" ("naar het Lets", "het Lets", "target: Lets", "tai keelde", "Lets taal"): "let's translate this",
  // "translation lets you" and Lithuanian "išversk tai" are words
  const asName = (i: number) => {
    let p = i - 1;
    while (p >= 0 && ARTICLES.has(fw[p]!)) p--;
    if (p < 0 ? p < i - 1 : directionAt(ew, fw, p) || (LABEL.has(fw[p]!) && (across(p, p + 1) || LANGUAGE_WORD.has(fw[p]!) || fw[p] === 'target'))) {
      return true;
    }
    return i + 1 < fw.length && (isWord(TO_AFTER, ew[i + 1]!, fw[i + 1]!) || LANGUAGE_WORD.has(fw[i + 1]!));
  };
  const keep = kept(ew);
  const from = keep[0]!;
  const to = keep[keep.length - 1]!;
  const named = (a: number, b: number, language: Language): Language | null | undefined => {
    if (a === b && isCode(ew[a]!) && !(codeAt(a) && bare(a))) return undefined;
    if (a === b && WORDLIKE.has(fw[a]!) && !asName(a)) return undefined;
    if (!top || language === NONE || sourceAt(ew, fw, a, b + 1, across) !== 2) return language;
    // only the language translated from, unless a code after a word like "to" is the target ("to de from English")
    return ew.some((_, j) => (j < a || j > b) && j > 0 && codeAt(j) && directionAt(ew, fw, j - 1)) ? undefined : null;
  };
  for (let a = 0; a <= from; a++) {
    for (let b = ew.length - 1; b >= to; b--) {
      if (a === 0 && b === ew.length - 1) continue;
      const trimmed = one(ew.slice(a, b + 1).join(' '), fw.slice(a, b + 1).join(' '));
      const answer = trimmed ? named(a, b, trimmed) : undefined;
      if (answer !== undefined) return answer;
    }
  }
  const asKept = one(keep.map((i) => ew[i]!).join(' '), keep.map((i) => fw[i]!).join(' '));
  if (asKept) {
    const answer = named(from, keep.length === 1 ? from : to, asKept);
    if (answer !== undefined) return answer;
  }
  // 5. "<language> (<qualifier>)": "en (UK)", "Chinese (Hong Kong)", "Spanish (Mexico)", but not "Greek (Ancient)". Brackets
  // earlier in the name belong to it only when they end it ("Chinese (Simplified) (TW)"), not in a list ("Spanish (Mexico) and
  // Spanish (Spain)").
  const paren = /^(.+?) ?\(([^()]*)\)$/.exec(exact);
  const head = paren?.[1]!.trim() ?? '';
  if (paren && (!head.includes(')') || head.endsWith(')'))) {
    const qualifier = paren[2]!.trim();
    // the two as one name, either way round ("Turkish (Ottoman)" is "Ottoman Turkish")
    for (const name of [`${qualifier} ${head}`, `${head} ${qualifier}`]) {
      const words = wordsOf(name);
      const both = one(words.join(' '), words.map(fold).join(' '));
      if (both) return both;
    }
    const qe = wordsOf(qualifier);
    const qf = qe.map(fold);
    const he = wordsOf(head);
    const hf = he.map(fold);
    if (qe.some((_, i) => otherLanguageAt([...he, ...qe], [...hf, ...qf], he.length + i))) return NONE;
    const language = resolve(head, false, capitals);
    // a place, and a language spoken there in brackets: "Canada (fr)", "UK (English)", "Ireland (English)", "Mexico (Spanish)", and
    // the variety it says, not the place's ("Taiwan (Simplified Chinese)"); not after a head that names languages ("Korean / Noors
    // (Bokmål)", "广东话（简体）")
    const place = placeWhole(hf) || (he.length === 1 && ABROAD.has(he[0]!) && capitals.has(he[0]!));
    if (place || (!language && !namesAny(he, hf))) {
      const spoken = qe.length && !placeWhole(qf) ? resolve(qualifier, false, capitals) : null;
      if (spoken && spoken !== NONE) return says(spoken, qe, capitals) ?? variety(spoken, he, capitals);
    }
    if (language === NONE) return NONE;
    // another of the miners' languages in brackets names two ("English (Russian)", "中文（英文）"), unlike a region code ("English
    // (UK)"), a place ("English (Japan)") or a variety of it ("Portuguese (Brazilian)")
    if (language && !(qe.length === 1 && isCode(qe[0]!)) && !placeWhole(qf)) {
      const other = resolve(qualifier, true, capitals);
      if (other && other !== NONE && base(other.code) !== base(language.code)) return null;
    }
    // a Chinese place and a script, neither a language: "Hong Kong (Traditional)", "Singapore (Simplified)"; which, when they disagree,
    // is not said
    if (!language && !namesAny(he, hf) && !namesAny(qe, qf)) {
      const chinese = BY_CODE.get('zh-cn')!;
      const byHead = varietiesIn(chinese, he, capitals);
      const byQualifier = varietiesIn(chinese, qe, capitals);
      if (byHead.size === 1 && byQualifier.size === 1) return [...byHead][0] === [...byQualifier][0] ? [...byHead][0]! : null;
    }
    // a head that says its variety keeps it ("Brazilian Portuguese (Portugal)", "Chinese (Simplified) (TW)")
    if (language) return says(language, he, capitals) ?? variety(language, qe, capitals);
    // another language, or a place in brackets that only Indonesian or Hungarian would read as a language:
    // "Hebrew (Israel)", "Tibetan (China)", "Jeju (South Korea)"
    if (he.some((w) => !isFiller(w)) && (untranslated(head) || placesOnly(qf))) return NONE;
  }
  // 6. a word that makes it a language the miners do not translate
  if (keep.some((i) => otherLanguageAt(ew, fw, i))) return null;
  // 7. the name of one they do not translate among other words ("Tiếng Do Thái hiện đại", "dịch tiếng Do Thái"), not one that begins
  // with the last word of a name of theirs ("tiếng Trung Đài Loan" is no "trung đại", medieval; "tiếng Trung Đại Lục" is Mainland Chinese)
  for (let a = 0; a < fw.length - 1; a++) {
    if (!NONE_STARTS.has(ew[a]!) && !NONE_STARTS.has(fw[a]!)) continue;
    if (endsName(ew, fw, a)) continue;
    for (let b = a + 2; b <= Math.min(fw.length, a + longestNone); b++) {
      if (one(ew.slice(a, b).join(' '), fw.slice(a, b).join(' ')) === NONE) return NONE;
    }
  }
  // 8. the languages its words name: names of more than one word first ("bạn có thể dịch sang tiếng Tây Ban Nha
  // không"), then words, names before bare codes ("English UK" is English). A code counts only among codes
  // ("fr, de"), after a word like "to" ("translate to en") or before a particle like "に" ("enに翻訳"): "da", "est"
  // and "no" are also words ("tártara da Crimeia", "cri de l'Est", "No linguistic content").
  // labels kept beside them ("preferred language: fr", "please use fr", "fr please and thanks")
  const codesOnly = keep.every((i) => codeAt(i) || labelAt(i)) && keep.some((i) => codeAt(i))
    && ew.every((_, j) => keep.includes(j) || labelAt(j) || (toWord(j) && j + 1 < ew.length && codeAt(j + 1)));
  const kepts = new Set(keep);
  let found: Found[] = [];
  const covered = new Set<number>();
  for (let a = 0; a < fw.length - 1; a++) {
    if (!NAME_STARTS.has(ew[a]!) && !NAME_STARTS.has(fw[a]!)) continue;
    for (let b = Math.min(fw.length, a + longestName); b >= a + 2; b--) {
      const language = one(ew.slice(a, b).join(' '), fw.slice(a, b).join(' '));
      if (!language || language === NONE) continue;
      found.push({ i: a, end: b, language, code: false, source: sourceAt(ew, fw, a, b, across) });
      for (let j = a; j < b; j++) covered.add(j);
      a = b - 1;
      break;
    }
  }
  // after a word like "to", a code that is also a small word ends its phrase or comes before labels ("to de please", "to de from
  // English"): "naar de originele taal" and "en el texto" are "to the original language" and "in the text"
  const lastish = (i: number) => {
    for (let j = i + 1; j < fw.length; j++) {
      if (across(j - 1, j) || isWord(FROM, ew[j]!, fw[j]!) || isWord(AND, ew[j]!, fw[j]!)) return true;
      if (!labelAt(j)) return false;
    }
    return true;
  };
  for (let i = 0; i < fw.length; i++) {
    if (covered.has(i)) continue;
    const code = codeAt(i);
    if (isCode(ew[i]!) && !code) continue;
    const afterTo = i > 0 && directionAt(ew, fw, i - 1);
    // before a particle that marks the target ("enに翻訳", "enでお願いします", "ja로 번역해 주세요", "en में अनुवाद")
    const beforeTo = i + 1 < fw.length && (isWord(TO_AFTER, ew[i + 1]!, fw[i + 1]!) || ew[i + 1] === 'で');
    // a tag ("es-MX") is no word, so it is kept for when every name is a source ("es-MX from English")
    const tag = code && ew[i]!.includes('-');
    if (!tag && (!kepts.has(i) ? !(code && ((afterTo && lastish(i)) || beforeTo)) : code && !codesOnly && !afterTo && !beforeTo)) continue;
    if (VI_BARE.has(ew[i]!) && !afterTo) continue;
    if (WORDLIKE.has(fw[i]!) && !asName(i)) continue;
    const language = one(ew[i]!, fw[i]!) ?? (code ? byTag(fw[i]!) : null);
    if (language) { found.push({ i, end: i + 1, language, code, source: sourceAt(ew, fw, i, i + 1, across) }); continue; }
    const inflected = code ? null : caseForm(ew[i]!);
    if (inflected) found.push({ i, end: i + 1, language: inflected.language, code, source: inflected.source || sourceAt(ew, fw, i, i + 1, across) });
  }
  // a language named only to exclude it ("not English", "anything but French", "do not translate the message into German", "sans
  // anglais", "不要英文", "英語以外", "영어 말고", "अंग्रेज़ी नहीं"), alone or in a list ("not English or French", "not English/French");
  // a hyphen does not part "non-English"
  const seen = found;
  const gap = (j: number) => exact.slice(toks[j]!.end, toks[j + 1]!.start);
  const parted = (j: number) => /[^\s\p{L}\p{N}-]/u.test(gap(j));
  // a slash, "&" or "+" between two names lists them ("English/French")
  const slashed = (j: number) => /^\s*[/&+]\s*$/.test(gap(j));
  const small = (j: number) => isFiller(ew[j]!) || ARTICLES.has(fw[j]!) || OF.has(fw[j]!) || LANGUAGE_WORD.has(fw[j]!) || fw[j] === 'any';
  const notBefore = (s: number) => {
    let right = s;
    // only small words passed, which a word like "without" may stand before ("without the English", "except for French")
    let open = true;
    // a verb passed, before which only "not" or an adverb may stand ("do not translate this into German", "I don't speak French
    // translate to English")
    let verb = false;
    for (let j = s - 1; j >= 0; j--) {
      const y = seen.find((f) => f.end === j + 1);
      if (parted(j) && !(y && right === j + 1 && slashed(j))) return false;
      const not = notPairAt(ew, fw, j) ?? notAt(ew, fw, j);
      // "why not translate it into English" asks for English
      if (not === 'clause' && !gap(j).includes('-')) return !(j > 0 && fw[j - 1] === 'why');
      if (not) return open;
      if (verb) {
        if (ADVERBS.has(fw[j]!)) continue;
        return false;
      }
      if (isWord(BUT, ew[j]!, fw[j]!)) return false;
      if (y) {
        // another name in the same list ("not English or French"), or the source of the one excluded ("do not translate English
        // into German")
        const list = joinsAt(ew, fw, y.end, right) || (y.end === right && slashed(j));
        if (!list && !intoBetween(ew, fw, y.end, right)) return false;
        if (!list) open = false;
        right = y.i;
        j = y.i;
        continue;
      }
      if (isWord(AND, ew[j]!, fw[j]!)) {
        const z = seen.find((f) => f.end <= j && joinsAt(ew, fw, f.end, right));
        if (!z) return false;
        j = z.end;
        continue;
      }
      if (VERBS.has(fw[j]!)) verb = true;
      if (!small(j)) open = false;
    }
    return false;
  };
  const notAfter = (e: number) => {
    let left = e;
    for (let j = e; j < fw.length; j++) {
      const y = seen.find((f) => f.i === j);
      if (parted(j - 1) && !(y && left === j && slashed(j - 1))) return false;
      // "不要" before another name excludes that one ("我要英文不要中文")
      if (isWord(POST_NOT, ew[j]!, fw[j]!) || JA_NOT.test(ew[j]!)) return !(ew[j] === '不要' && seen.some((f) => f.i === j + 1) && !parted(j));
      if (y) {
        if (!joinsAt(ew, fw, left, j) && !(left === j && slashed(j - 1))) return false;
        left = y.end;
        j = y.end - 1;
        continue;
      }
      if (isWord(AND, ew[j]!, fw[j]!) ? !seen.some((f) => f.i > j && joinsAt(ew, fw, left, f.i)) : !isFiller(ew[j]!) && !POST_PASS.test(ew[j]!)) {
        return false;
      }
    }
    return false;
  };
  const negated = (s: number, e: number) => notBefore(s) || notAfter(e);
  if (found.some((x) => negated(x.i, x.end))) {
    found = found.filter((x) => !negated(x.i, x.end));
    if (!found.length) return null;
  }
  // a language the miners do not translate, named beside one they do ("Plautdietsch German")
  if (found.some((x) => x.language === NONE)) return NONE;
  // the places it names ("English in Japan", "português de Portugal", "Spanish for Latin America"); after a word like "in"
  // or "of" a place is where a language is spoken, even when it spells one ("Japan", "Portugal", "Korea")
  const places: Array<[number, number]> = [];
  for (let a = 0; a < fw.length; a++) {
    for (let b = Math.min(fw.length, a + LONGEST_PLACE); b > a; b--) {
      if (PLACES.has(fw.slice(a, b).join(' '))) { places.push([a, b]); a = b - 1; break; }
    }
  }
  // and so is each place of a list there ("English in the UK and Japan", "Englisch in Großbritannien und Japan")
  const regions: Array<[number, number]> = [];
  for (let j = 0; j + 1 < fw.length; j++) {
    if (!(directionAt(ew, fw, j) && !isWord(ONLY_TO, ew[j]!, fw[j]!)) && !OF.has(fw[j]!)) continue;
    for (const [p, q] of placeChain(ew, fw, j + 1, capitals, parted)?.spans ?? []) if (!regions.some(([r, t]) => r === p && t === q)) regions.push([p, q]);
  }
  // a name inside such a place, or inside a longer place, is the place's ("Englisch in Kanada"); elsewhere a name that is also
  // a place names a language ("English and Lao", "Inggris dan Serbia")
  const inPlace = (a: number, b: number) =>
    regions.some(([r, t]) => r <= a && b <= t) || places.some(([p, q]) => p <= a && b <= q && q - p > b - a);
  // a widely used language the miners do not translate, named apart from one they do ("English and Hebrew", "English - Hebrew",
  // "English and Tiếng Do Thái"), not beside its name ("Irish English") or in a place's ("Englisch in Kanada"), unless translated
  // from ("from Hebrew") or naming a variety of one named ("Latin American and European Spanish"); a name of theirs inside it is
  // part of it ("Thái" in "Tiếng Do Thái")
  const joined = (from: number, to: number) => !/[,;/&+|:\-–—~]/.test(exact.slice(toks[from]!.end, toks[to]!.start));
  const beside = (x: Found, a: number, b: number) => (a === x.end && joined(x.end - 1, a)) || (b === x.i && joined(b - 1, x.i));
  const varietyOf = (x: Found, a: number, b: number) => {
    // joined to it by a word like "and", it is a language of its own ("Latin and Spanish")
    if ((b + 1 === x.i && isWord(AND, ew[b]!, fw[b]!)) || (x.end + 1 === a && isWord(AND, ew[x.end]!, fw[x.end]!))) return false;
    const generic = BY_CODE.get(GENERIC[base(x.language.code)] ?? '');
    return !!generic && varietiesIn(generic, ew.slice(a, b), capitals).size > 0;
  };
  for (let a = 0; a < fw.length; a++) {
    if (!kepts.has(a) || covered.has(a)) continue;
    let b = Math.min(fw.length, a + LONGEST_OTHER);
    while (b > a && !UNTRANSLATED.has(fw.slice(a, b).join(' '))) b--;
    if (b === a) continue;
    const [s, e] = [a, b];
    a = b - 1;
    if (inPlace(s, e) || negated(s, e) || sourceAt(ew, fw, s, e, across) || found.some((x) => x.i === s && x.end === e || varietyOf(x, s, e))) continue;
    found = found.filter((x) => x.end <= s || x.i >= e);
    if (found.length && !found.some((x) => !x.code && beside(x, s, e))) return NONE;
  }
  // names before codes, unless no name is a target and a code is ("es-MX from English"); places are no names, unless a name
  // is all there is and it is written as one ("traduire en italien", though German "Italien" is Italy)
  let live = found.filter((x) => !regions.some(([p, q]) => p <= x.i && x.end <= q));
  if (!live.length) live = found.filter((x) => EXACT.get(ew.slice(x.i, x.end).join(' ')) === x.language);
  const names = live.filter((x) => !x.code);
  const codeTarget = live.some((x) => x.code && !x.source);
  let pool = names.some((x) => !x.source) || (names.length && !codeTarget) ? names : live;
  if (!pool.length) return null;
  const states = (x: Found) => says(x.language, ew.slice(x.i, x.end), capitals);
  const dropped = new Set<number>();
  const targets = pool.filter((x) => !x.source);
  if (targets.length) {
    // a source of another family than the rest goes ("to French from English", "英語から日本語へ"), and so does
    // one that says its variety ("Brazilian Portuguese from European Portuguese"); another of the same family
    // only says which variety ("Portuguese from Portugal")
    const families = new Set(targets.map((x) => base(x.language.code)));
    for (const x of pool) if (x.source && (!families.has(base(x.language.code)) || states(x))) dropped.add(x.i);
    pool = pool.filter((x) => !dropped.has(x.i));
  } else if (pool.some((x) => x.source === 2)) {
    // only the language translated from ("from English")
    return null;
  }
  let languages = [...new Set(pool.map((x) => x.language))];
  let language = languages.length === 1 ? languages[0]! : narrowest(languages);
  if (!language) {
    // of two families, the one named as the target ("Translate into French this English text", "İngilizce metni
    // Türkçeye", "अंग्रेज़ी हिंदी में", "영어와 프랑스어를 한국어로"), unless they are a list ("into English or French")
    // a word like "en" that is itself one of the languages named marks nothing ("en fr")
    const inFound = (j: number) => found.some((y) => y.i <= j && j < y.end);
    const marked = pool.filter((x) => intoAt(ew, fw, x.i, x.end, inFound));
    const families = new Set(marked.map((x) => base(x.language.code)));
    // ("para o inglês ou o francês", "İngilizce ya da Almancaya")
    const listed = (x: Found, y: Found) => {
      const [l, r] = x.i < y.i ? [x, y] : [y, x];
      return r.i === l.end ? !joined(l.end - 1, r.i) : r.i > l.end && joinsAt(ew, fw, l.end, r.i);
    };
    if (families.size !== 1 || marked.some((x) => pool.some((y) => base(y.language.code) !== base(x.language.code) && listed(x, y)))) return null;
    const family = [...families][0]!;
    for (const x of pool) if (base(x.language.code) !== family) dropped.add(x.i);
    pool = pool.filter((x) => base(x.language.code) === family);
    languages = [...new Set(pool.map((x) => x.language))];
    language = languages.length === 1 ? languages[0]! : narrowest(languages);
    if (!language) return null;
  }
  const generic = BY_CODE.get(GENERIC[base(language.code)] ?? '');
  // its other words may name the variety ("Spanish Mexico", "Portuguese from Brazil"), and so may a second name
  // of it ("Portugal Portuguese", "Castilian Spanish"), but not its one name ("португальский", "スペイン語")
  const skip = new Set<number>();
  const own = pool.filter((x) => x.language === language);
  for (const x of [...(own.length === 1 ? own : []), ...found.filter((f) => dropped.has(f.i))]) for (let j = x.i; j < x.end; j++) skip.add(j);
  if (!generic) return language;
  // names that say their variety, and words on their side of any word like "to" or "from": two varieties named
  // leave the language ("Simplified and Traditional Chinese"), the far side is the source ("Simplified to Traditional
  // Chinese"); a word like "from" that begins another name's phrase does not part them ("Brazilian Portuguese and
  // Portuguese from Portugal")
  const saying = pool.filter((x) => base(x.language.code) === base(generic.code) && states(x));
  for (const x of saying) for (let j = x.i; j < x.end; j++) skip.add(j);
  const apart = (i: number, x: Found) => {
    const [lo, hi] = i < x.i ? [i + 1, x.i] : [x.end, i];
    for (let j = lo; j < hi; j++) {
      if (!isWord(DIRECTION, ew[j]!, fw[j]!) && !isWord(FROM, ew[j]!, fw[j]!)) continue;
      const nearer = pool.some((y) => y !== x && (i < x.i ? y.i > j && y.end <= x.i : y.i >= x.end && y.end <= j));
      if (!nearer) return true;
    }
    return false;
  };
  const words = keep.filter((i) => !skip.has(i) && !(saying.length && saying.every((x) => apart(i, x)))).map((i) => ew[i]!);
  const picks = new Set([...saying.map((x) => states(x)!), ...(words.length ? varietiesIn(generic, words, capitals) : [])]);
  return picks.size === 1 ? [...picks][0]! : picks.size > 1 ? generic : language;
}

/** Whether some words name a language anywhere among them, the miners' or another ("Korean / Noors", "广东话", "Hebrew"). */
function namesAny(ew: string[], fw: string[]): boolean {
  const longest = Math.max(1, longestName, longestNone, LONGEST_OTHER);
  for (let a = 0; a < fw.length; a++) {
    if (otherLanguageAt(ew, fw, a) || caseForm(ew[a]!)) return true;
    for (let b = Math.min(fw.length, a + longest); b > a; b--) {
      const words = fw.slice(a, b).join(' ');
      if (one(ew.slice(a, b).join(' '), words) || UNTRANSLATED.has(words)) return true;
    }
  }
  return false;
}

/** Whether some words name Chinese, in any of its names ("Chinese", "中文", "Mandarin"). */
function namesChinese(ew: string[], fw: string[]): boolean {
  for (let a = 0; a < fw.length; a++) {
    for (let b = Math.min(fw.length, a + Math.max(1, longestName)); b > a; b--) {
      const language = one(ew.slice(a, b).join(' '), fw.slice(a, b).join(' '));
      if (language && language !== NONE && base(language.code) === 'zh') return true;
    }
  }
  return false;
}

/** Whether some words, whole or without filler, name a place that holds a name of a language ("China", "South Korea"). */
function placesOnly(fw: string[]): boolean {
  return PLACES.has(fw.join(' ')) || PLACES.has(kept(fw).map((i) => fw[i]!).join(' '));
}

/** Whether some words, whole or after an article, name a place that holds a name of a language ("Japan", "the Czech Republic"). */
function placeWhole(fw: string[]): boolean {
  let a = 0;
  while (a < fw.length - 1 && ARTICLES.has(fw[a]!)) a++;
  return fw.length > 0 && PLACES.has(fw.slice(a).join(' '));
}

/**
 * A language named in a case its names are not listed in, and whether the case says "from":
 * Turkish "İngilizceden" (from English), "Portekizcesinde", "İngilizceyi", "İngilizceyle" (with
 * English), "İngilizcenin" (of English); Finnish "englannista" (from English), on the stem of
 * "englanniksi"; Hungarian "angolról", "angolból" (from English).
 */
function caseForm(word: string): { language: Language; source: Source } | null {
  const tr = /^(.+[cç][ea](?:s[iı])?)(n?[dt][ae]n|y[ae]|n[ae]|n?[dt][ae]|y[iı]|n[iı]n|n[iı]|y?l[ae])$/.exec(word);
  if (tr) {
    const language = one(tr[1]!, fold(tr[1]!));
    // from: -den; the thing translated: -yi, and "of": -nin; into, in and with: the rest
    if (language && language !== NONE) return { language, source: /^n?[dt][ae]n$/.test(tr[2]!) ? 2 : /^(?:y[iı]|n[iı]n?)$/.test(tr[2]!) ? 1 : 0 };
  }
  const fi = /^(.+)st[aä]$/.exec(word);
  if (fi) {
    const language = one(`${fi[1]}ksi`, fold(`${fi[1]}ksi`));
    if (language && language !== NONE) return { language, source: 2 };
  }
  const hu = /^(.+)(?:ról|ről|ból|ből|tól|től)$/.exec(word);
  if (hu) {
    const language = one(hu[1]!, fold(hu[1]!));
    const by = WRITERS.get(hu[1]!);
    if (language && language !== NONE && (!by || by.has('hu'))) return { language, source: 2 };
  }
  return null;
}

/** Whether a word is a name in a case that says "into": Turkish "Türkçeye", "İngilizcesine", Hungarian "magyarra", Finnish "suomeksi". */
function intoForm(word: string): boolean {
  if (/[cç][ae](?:s[iı]n[ae]|y[ae])$/.test(word)) return true;
  const by = WRITERS.get(word) ?? WRITERS.get(fold(word));
  return !!by && ((/r[ae]$/.test(word) && by.has('hu')) || (/ksi$/.test(word) && by.has('fi')));
}

/**
 * Whether the name from i to end is named as the target: after a word like "to" but "a" (over an article), before
 * a particle like "に", "로" or "में" or with one ("eesti keelde"), or in an "into" form ("Türkçeye").
 */
function intoAt(ew: string[], fw: string[], i: number, end: number, inFound: (j: number) => boolean): boolean {
  let j = i - 1;
  while (j >= 0 && ARTICLES.has(fw[j]!)) j--;
  // not "a", also an article: "Fordítsd le angolra a magyar szöveget"
  if (j >= 0 && !WEAK_TO.has(ew[j]!) && !inFound(j) && directionAt(ew, fw, j)) return true;
  if (end < fw.length && isWord(TO_AFTER, ew[end]!, fw[end]!)) return true;
  if (end - i > 1 && isWord(TO_AFTER, ew[end - 1]!, fw[end - 1]!)) return true;
  return intoForm(ew[end - 1]!);
}

/**
 * Whether a name just before position k (side -1) or just after it (side 1), over filler ("het Duits",
 * "język niemiecki"), is written in one of some languages.
 */
function writtenIn(ew: string[], fw: string[], k: number, side: -1 | 1, languages: readonly string[]): boolean {
  let at = k + side;
  while (at >= 0 && at < fw.length && isFiller(ew[at]!) && !WRITERS.has(ew[at]!) && !WRITERS.has(fw[at]!)) at += side;
  for (let n = 1; n <= 4; n++) {
    const a = side < 0 ? at - n + 1 : at;
    const b = side < 0 ? at + 1 : at + n;
    if (a < 0 || b > fw.length) break;
    for (const key of [ew.slice(a, b).join(' '), fw.slice(a, b).join(' ')]) {
      for (const w of WRITERS.get(key) ?? []) if (languages.includes(w)) return true;
    }
  }
  return false;
}

/**
 * Whether the word at k means "to" there: "do" only before a name written in Czech and the like, and
 * "en", "a" and "in" not between two names written in a language where they mean "and".
 */
function directionAt(ew: string[], fw: string[], k: number): boolean {
  const to = TO_IN[ew[k]!];
  if (!isWord(DIRECTION, ew[k]!, fw[k]!) && !(to && writtenIn(ew, fw, k, 1, to))) return false;
  const and = AND_IN[ew[k]!];
  return !(and && writtenIn(ew, fw, k, -1, and) && writtenIn(ew, fw, k, 1, and));
}

/** The miners' codes that are also countries where another language is spoken: the UK, Argentina, El Salvador, Sierra Leone, Ethiopia, the US Virgin Islands. */
const ABROAD = new Set(['uk', 'ar', 'sv', 'sl', 'et', 'vi']);

/**
 * Whether all a text names, without filler, is bare codes that after "in" are countries: "the UK", "UK"
 * (not Ukrainian), "AR" (Argentina). Others are languages: "Arabic in fr" is French.
 */
function countryCodes(text: string): boolean {
  const words = wordsOf(text).map(fold);
  const keep = kept(words);
  if (!keep.length || !keep.every((i) => isCode(words[i]!) && !words[i]!.includes('-'))) return false;
  return words.includes('the') || keep.every((i) => ABROAD.has(words[i]!));
}

/** Of several languages named before a word like "to" ("English and French to German"), the nearest; null for fewer than two. */
function nearest(ew: string[], fw: string[], first: number, k: number): Language | null {
  let count = 0;
  let last: Language | null = null;
  for (let a = first; a < k; a++) {
    for (let b = Math.min(k, a + Math.max(1, longestName)); b > a; b--) {
      const language = one(ew.slice(a, b).join(' '), fw.slice(a, b).join(' '));
      if (!language || language === NONE || (b - a === 1 && isCode(ew[a]!))) continue;
      count++;
      last = language;
      a = b - 1;
      break;
    }
  }
  return count > 1 ? last : null;
}

/**
 * The language named right after a first word like "en", with only filler before it and more words after it:
 * "Traduire en français le texte en anglais" asks for French, the later "en anglais" says what the text is in.
 */
function declared(ew: string[], fw: string[], first: number, k: number): Language | null {
  let p = first;
  while (p < k && !directionAt(ew, fw, p)) {
    if (!isFiller(ew[p]!)) return null;
    p++;
  }
  let a = p + 1;
  while (a < k && ARTICLES.has(fw[a]!)) a++;
  for (let b = k - 1; b > a; b--) {
    const language = one(ew.slice(a, b).join(' '), fw.slice(a, b).join(' '));
    if (language && language !== NONE) return language;
  }
  return null;
}

/**
 * The target of "<source> <to> <target>": what follows the first word like "to" after a
 * named language ("English to French", "bahasa Inggris ke bahasa Indonesia", "English to
 * Tiếng Do Thái", "English and French to German"), up to a word like "from" ("English to French
 * from German"). Null when it names no language of the miners after a word that only means "to"
 * ("English to Hebrew"), or names a widely used one they do not translate ("anglais en hébreu");
 * undefined when there is no such word, or when what follows only says which variety, script or
 * region of the language before it ("Portuguese in Portugal", "Chinese in simplified characters",
 * "English in the UK", "English in Japan").
 */
function direction(exact: string, toks: Token[], ew: string[], fw: string[], capitals: ReadonlySet<string>): Language | null | undefined {
  for (let k = 1; k < fw.length - 1; k++) {
    if (!directionAt(ew, fw, k)) continue;
    // after "not" in its clause, the languages are excluded, not asked for: "do not translate English into German"
    if (notBeforeTo(exact, toks, ew, fw, k)) continue;
    // "a" before anything but a name is an article: "Traduzir para o português a frase em inglês"
    if (WEAK_TO.has(ew[k]!) && !nameAt(ew, fw, k + 1)) continue;
    const word = fw[k]!;
    // in brackets the language before it must be in them too: "português (do inglês)" is Portuguese
    const open = exact.lastIndexOf('(', toks[k]!.start);
    const inside = open >= 0 && open > exact.lastIndexOf(')', toks[k]!.start);
    const first = inside ? toks.findIndex((t) => t.start > open) : 0;
    if (first < 0 || first >= k) continue;
    // a name before it in an "into" form is the target, and the word an article: "Fordítsd le angolra a magyar szöveget"
    if (intoForm(ew[k - 1]!) && (one(ew[k - 1]!, fw[k - 1]!) ?? caseForm(ew[k - 1]!))) continue;
    const before = exact.slice(inside ? open + 1 : 0, toks[k]!.start).trim();
    // a language before it, or one the miners do not translate ("Cantonese to English", "Hebrew to English"), or the nearest of
    // several ("English and French to German")
    const other = ew.slice(first, k).some((_, i) => otherLanguageAt(ew, fw, first + i)) || untranslated(before);
    const source = resolve(before, false, capitals) ?? (other ? NONE : nearest(ew, fw, first, k));
    if (!source) continue;
    // the target runs to the end, to the bracket the word is in, or to a word like "from"
    const close = inside ? exact.indexOf(')', toks[k]!.end) : -1;
    const limit = close >= 0 ? close : exact.length;
    let end = toks.findIndex((t) => t.start >= limit);
    if (end < 0) end = fw.length;
    let cut = end;
    for (let j = k + 2; j < end; j++) {
      if (isWord(FROM, ew[j]!, fw[j]!)) { cut = j; break; }
    }
    const tail = exact.slice(toks[k]!.end, cut < end ? toks[cut]!.start : limit).trim();
    const onlyTo = isWord(ONLY_TO, ew[k]!, word);
    // after "in", a place is where the language is spoken: "English in Japan", "English in the UK (British)", "Englisch in Kanada",
    // "English in Japan please"
    // "English in the UK and Japan", "Englisch in Großbritannien und Japan"; not "Japan Japanese"
    const plain = tail.replace(/\([^()]*\)/g, ' ').trim();
    const pt = tokens(plain);
    const pe = pt.map((t) => t.word);
    const pf = pe.map(fold);
    const chain = placeChain(pe, pf, 0, capitals, (j) => /[^\s\p{L}\p{N}-]/u.test(plain.slice(pt[j]!.end, pt[j + 1]!.start)), word);
    const where = !onlyTo && !!plain && ((!!chain && !nameAt(pe, pf, chain.end)) || countryCodes(plain));
    let target = tail && !where ? resolve(tail, false, capitals) : null;
    if (target) {
      // what follows "from" may only say which variety ("Portuguese from Brazil to Portuguese from Portugal")
      if (target !== NONE && cut < end) {
        const rest = resolve(exact.slice(toks[cut]!.end, limit).trim(), false, capitals);
        if (!rest || rest === target) target = variety(target, ew.slice(cut + 1, end), capitals);
      }
      // a place that spells the language before it is its variety: "Portuguese (Brazil) to Portugal"
      if (target !== NONE && source !== NONE && target.code === GENERIC[base(source.code)] && placeWhole(wordsOf(tail).map(fold))) {
        target = variety(target, wordsOf(tail), capitals);
      }
      // a list of targets, each after its own word like "into": "into English or into French", "en anglais ou en français"
      if (listedBefore(ew, fw, first, k)) return null;
      // a language named first after "en" is the target, and a later "en anglais" what the text is in
      const asked = declared(ew, fw, first, k);
      if (asked && (target === NONE || base(target.code) !== base(asked.code))) return asked;
      return target === source ? undefined : target;
    }
    if (tail && !where && untranslated(tail)) return NONE;
    // a variety of the language before it ("Chinese to Traditional", "Traditional Chinese to Simplified", "español en México")
    const generic = source === NONE ? undefined : BY_CODE.get(GENERIC[base(source.code)] ?? '');
    if (generic) {
      const picks = varietiesIn(generic, ew.slice(k + 1, cut), capitals);
      const picked = picks.size === 1 ? [...picks][0]! : null;
      if (picked && (picked !== source || onlyTo)) return picked;
    }
    // a place read on, and "a" as an article before words that name no language ("Traduzir para o português a frase")
    if (where || WEAK_TO.has(ew[k]!)) continue;
    return onlyTo ? null : undefined;
  }
  return undefined;
}

/** Whether the word at a ends a name of one of the miners' languages that begins before it: "Trung" in "tiếng Trung Đài Loan". */
function endsName(ew: string[], fw: string[], a: number): boolean {
  for (let x = Math.max(0, a + 1 - Math.max(1, longestName)); x < a; x++) {
    const language = one(ew.slice(x, a + 1).join(' '), fw.slice(x, a + 1).join(' '));
    if (language && language !== NONE) return true;
  }
  return false;
}

/**
 * Where a place that starts at a ends, or a when none does: the longest of the places the names know ("Japan", "Inggris Raya"),
 * or a locative after "v" ("v Japonsku"), unless the word for "language" follows it, or a region code that is no code of the
 * miners' but a country abroad, written in capitals or after "the" ("UK", "US", "the US", "AR").
 */
function placeEnd(ew: string[], fw: string[], a: number, capitals: ReadonlySet<string>, lead?: string): number {
  // before the word for "language" it is a language ("v japonskem jeziku", in the Japanese language)
  for (let b = Math.min(fw.length, a + LONGEST_PLACE); b > a; b--) if (PLACES.has(fw.slice(a, b).join(' '))) return LANGUAGE_WORD.has(fw[b] ?? '') ? a : b;
  if (locativeAt(ew, fw, a, lead)) return LANGUAGE_WORD.has(fw[a + 1] ?? '') ? a : a + 1;
  const w = fw[a]!;
  const region = (REGIONS.has(w) && !CODE_ALIASES.has(w)) || ABROAD.has(w);
  return region && (capitals.has(w) || (a > 0 && fw[a - 1] === 'the')) ? a + 1 : a;
}

/**
 * The places a list from s names, after their articles, and where the last ends: "the UK and Japan", "Japan, Korea and China",
 * "Großbritannien und Japan", "el Reino Unido y Japón", "Japan, Peru and Korea". A place the names know may stand right after another;
 * words that name no language, up to three, may be a place too between words like "and" or punctuation ("Großbritannien", "Reino
 * Unido", "Peru"). Null when it names no place the names know. lead is the word before the words given, when they begin after it
 * ("v" for "Japonsku" in "angličtina v Japonsku").
 */
function placeChain(ew: string[], fw: string[], s: number, capitals: ReadonlySet<string>, parted: (j: number) => boolean, lead?: string):
  { spans: Array<[number, number]>; end: number } | null {
  const spans: Array<[number, number]> = [];
  const unknownAt = (j: number) => !isFiller(ew[j]!) && !isWord(AND, ew[j]!, fw[j]!) && !isWord(FROM, ew[j]!, fw[j]!) && !OF.has(fw[j]!)
    && !namesAny([ew[j]!], [fw[j]!]) && placeEnd(ew, fw, j, capitals, lead) === j;
  for (let a = s; a < fw.length;) {
    let b = a;
    while (b < fw.length - 1 && ARTICLES.has(fw[b]!)) b++;
    const e = placeEnd(ew, fw, b, capitals, lead);
    const known = e > b;
    let next = e;
    if (!known) {
      next = b;
      while (next < fw.length && next - b < 3 && unknownAt(next)) next++;
      if (next === b) break;
    }
    if (known) spans.push([b, e]);
    a = next;
    if (a >= fw.length) break;
    // what parts it from the next: a word like "and", or punctuation; nothing only after a place the names know
    if (isWord(AND, ew[a]!, fw[a]!)) a++;
    else if (!parted(a - 1) && !known) break;
  }
  return spans.length ? { spans, end: spans[spans.length - 1]![1] } : null;
}

/**
 * Whether the words before k end a list of targets, k beginning the next with a word like "to" of its own: "into English
 * or into French", "en anglais ou en français", "tradu în engleză sau în franceză", "al inglés o al francés", "ke bahasa Inggris
 * atau ke bahasa Prancis", "на английский язык или на французский язык", and with none before the first ("inglés o al francés",
 * "English or into French").
 */
function listedBefore(ew: string[], fw: string[], first: number, k: number): boolean {
  for (let j = k - 1; j > first && j >= k - 3; j--) {
    if (!joinsAt(ew, fw, j, k)) continue;
    // the word for "language" after the first name ("английский язык или")
    let e = j;
    while (e > first + 1 && LANGUAGE_WORD.has(fw[e - 1]!)) e--;
    for (let x = Math.max(first, e - Math.max(1, longestName, LONGEST_OTHER)); x < e; x++) {
      const words = fw.slice(x, e).join(' ');
      if (!one(ew.slice(x, e).join(' '), words) && !UNTRANSLATED.has(words)) continue;
      // over articles and filler ("ke bahasa Inggris", "naar de Engelse taal"), but not over a word like "to" or "from"
      let p = x - 1;
      while (p >= first && (ARTICLES.has(fw[p]!) || (isFiller(ew[p]!) && !directionAt(ew, fw, p) && !isWord(FROM, ew[p]!, fw[p]!)))) p--;
      if (p < first || directionAt(ew, fw, p)) return true;
    }
  }
  return false;
}

/** Whether a name of a language or a code starts at position s, over articles and filler: "a inglés", "a en". */
function nameAt(ew: string[], fw: string[], s: number): boolean {
  // the last word is no article or filler: "Spanish a el" is Greek
  while (s < fw.length - 1 && (ARTICLES.has(fw[s]!) || (isFiller(ew[s]!) && !isWord(DIRECTION, ew[s]!, fw[s]!) && !isWord(FROM, ew[s]!, fw[s]!)))) s++;
  for (let b = Math.min(fw.length, s + Math.max(1, longestName, longestNone, LONGEST_OTHER)); b > s; b--) {
    const words = fw.slice(s, b).join(' ');
    if (one(ew.slice(s, b).join(' '), words) || UNTRANSLATED.has(words)) return true;
  }
  return false;
}

/**
 * Whether the words from start to end name the language translated from: 2 after a word like
 * "from", with only filler between ("from the English"), or before a particle like "から" or
 * "에서"; 1 when only a marker of the thing translated says so ("英語を", "把英文", "अंग्रेज़ी को"), which a
 * request naming no other language uses for the target ("フランス語をお願いします"); else 0.
 */
type Source = 0 | 1 | 2;
function sourceAt(ew: string[], fw: string[], start: number, end: number, across: (a: number, b: number) => boolean): Source {
  for (let j = end; j < fw.length; j++) {
    if (isWord(FROM_AFTER, ew[j]!, fw[j]!)) return 2;
    if (isWord(OBJECT_AFTER, ew[j]!, fw[j]!)) return 1;
    if (!isFiller(ew[j]!) || isWord(DIRECTION, ew[j]!, fw[j]!)) break;
  }
  for (let j = start - 1; j >= 0; j--) {
    if (isWord(FROM, ew[j]!, fw[j]!)) return 2;
    const within = FROM_IN[ew[j]!];
    if (within && !across(j, start) && [ew.slice(start, end).join(' '), fw.slice(start, end).join(' ')].some((key) => [...(WRITERS.get(key) ?? [])].some((w) => within.includes(w)))) return 2;
    if (isWord(OBJECT_BEFORE, ew[j]!, fw[j]!)) return 1;
    if (!isFiller(ew[j]!) || isWord(DIRECTION, ew[j]!, fw[j]!)) break;
  }
  return 0;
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
