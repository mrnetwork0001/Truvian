/**
 * NVIDIA translation miner tests (no network): language names to Riva codes,
 * the call plan (direct with English on one side, through English otherwise),
 * and the intent's 80-character brief.
 */
import { strict as assert } from 'node:assert';
import { AMBIGUOUS, brief, CONFLICTS, exactKey, findLanguage, keysFor, LANGUAGES, nameKey, plan } from '../nvidia/languages.js';
import { NAMES_ELSEWHERE, NOT_TRANSLATED, ONLY_AS_WRITTEN } from '../nvidia/language-names.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };
/** Each name resolves to the code, or to nothing when the code is null. */
const resolves = (cases: Array<[string, string | null]>) => {
  for (const [name, code] of cases) assert.equal(findLanguage(name)?.code ?? null, code, name);
};

t('37 language entries, codes lowercase and unique', () => {
  const base = new Set(LANGUAGES.map((l) => l.code.split('-')[0]));
  assert.ok(base.size >= 34);
  for (const l of LANGUAGES) assert.equal(l.code, l.code.toLowerCase());
  assert.equal(new Set(LANGUAGES.map((l) => l.code)).size, LANGUAGES.length);
});

t('names, codes and phrasing resolve', () => {
  assert.equal(findLanguage('French')?.code, 'fr');
  assert.equal(findLanguage(' into French ')?.code, 'fr');
  assert.equal(findLanguage('zh-CN')?.code, 'zh-cn');
  assert.equal(findLanguage('zh_TW')?.code, 'zh-tw');
  assert.equal(findLanguage('Simplified Chinese')?.code, 'zh-cn');
  assert.equal(findLanguage('Chinese')?.code, 'zh-cn');
  assert.equal(findLanguage('pt-BR')?.code, 'pt-br');
  assert.equal(findLanguage('nb')?.code, 'no');
  assert.equal(findLanguage('Klingon'), null);
  assert.equal(findLanguage(''), null);
  assert.equal(findLanguage(42), null);
});

t('no name means two languages, as written or once its accents go', () => {
  assert.deepEqual(CONFLICTS.slice(0, 10), [], `${CONFLICTS.length} keys claimed twice`);
  // a folded key two of the languages share must be listed in language-names.ts, after review; one shared
  // with a language the miners do not translate ("ňorština", Nyoro, and "norština") matches only as written by design
  const notTranslated = new Set(Object.values(NOT_TRANSLATED).flat().flatMap((n) => keysFor(n, false).folded));
  assert.deepEqual([...AMBIGUOUS].filter((k) => !ONLY_AS_WRITTEN.includes(k) && !notTranslated.has(k)), []);
});

t('names of languages the miners do not translate find none', () => {
  const wrong: string[] = [];
  let names = 0;
  for (const [writer, list] of Object.entries(NOT_TRANSLATED)) {
    for (const n of list) {
      names++;
      if (findLanguage(n)) wrong.push(`${writer} ${n} -> ${findLanguage(n)?.code}`);
      if (findLanguage(`into ${n}`)) wrong.push(`${writer} into ${n} -> ${findLanguage(`into ${n}`)?.code}`);
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} resolve to a language`);
  console.log(`    ${names} names of languages not translated`);
});

t('every name in the table and in language-names.ts finds its own language', () => {
  const wrong: string[] = [];
  for (const l of LANGUAGES) for (const a of l.aliases) if (findLanguage(a)?.code !== l.code) wrong.push(`${a} -> ${findLanguage(a)?.code}`);
  let names = 0;
  for (const [writer, byCode] of Object.entries(NAMES_ELSEWHERE)) {
    for (const [code, list] of Object.entries(byCode)) {
      assert.ok(LANGUAGES.some((l) => l.code === code), `${writer}: unknown code ${code}`);
      for (const n of list) {
        names++;
        if (findLanguage(n)?.code !== code) wrong.push(`${writer}/${code} ${n} -> ${findLanguage(n)?.code}`);
        if (findLanguage(n.toUpperCase())?.code !== code) wrong.push(`${writer}/${code} ${n.toUpperCase()} -> ${findLanguage(n.toUpperCase())?.code}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} names resolve elsewhere`);
  console.log(`    ${names} names in other languages`);
});

t('case, accents and letter forms fold', () => {
  assert.equal(nameKey('İngilizce'), 'ingilizce');
  assert.equal(nameKey('INGILIZCE'), 'ingilizce');
  assert.equal(nameKey('Fransızca'), 'fransizca');
  assert.equal(nameKey('  Inglés '), 'ingles');
  assert.equal(nameKey('ＥＮＧＬＩＳＨ'), 'english');
  assert.equal(nameKey('ł ø đ ß æ œ'), 'l o d ss ae oe');
  assert.equal(nameKey('الإنجليزية'), nameKey('الانجليزيه'));
  assert.equal(nameKey('अंग्रेज़ी'), nameKey('अंग्रेजी'));
  assert.equal(nameKey("l'anglais"), 'anglais');
  assert.equal(nameKey('dell’inglese'), 'inglese');
  assert.equal(nameKey('zh_TW'), 'zh-tw');
  assert.equal(exactKey('  Inglés '), 'inglés');
  assert.equal(exactKey('"English"?'), 'english');
  assert.equal(exactKey('¿Español?'), 'español');
  assert.equal(exactKey('English → French'), 'english to french');
  assert.equal(exactKey('en_GB'), 'en-gb');
});

t('names in other languages', () => {
  const cases: Array<[string, string]> = [
    ['Inggris', 'en'], ['inggris', 'en'], ['bahasa Inggris', 'en'], ['ke bahasa Inggris', 'en'], ['Inggeris', 'en'],
    ['inglés', 'en'], ['Inglés', 'en'], ['ingles', 'en'], ['en inglés', 'en'], ['anglais', 'en'], ['en anglais', 'en'],
    ["l'anglais", 'en'], ['Englisch', 'en'], ['auf Englisch', 'en'], ['inglese', 'en'], ['inglês', 'en'], ['Engels', 'en'],
    ['İngilizce', 'en'], ['английский', 'en'], ['англійська', 'en'], ['angielski', 'en'], ['angličtina', 'en'],
    ['englanti', 'en'], ['angol', 'en'], ['Αγγλικά', 'en'], ['angļu', 'en'], ['anglų', 'en'],
    ['英語', 'en'], ['英语', 'en'], ['英文', 'en'], ['영어', 'en'], ['อังกฤษ', 'en'], ['Tiếng Anh', 'en'],
    ['الإنجليزية', 'en'], ['अंग्रेज़ी', 'en'], ['Kiingereza', 'en'], ['אנגלית', 'en'], ['انگلیسی', 'en'],
    ['Jerman', 'de'], ['allemand', 'de'], ['Prancis', 'fr'], ['en français', 'fr'], ['Spanyol', 'es'], ['espagnol', 'es'],
    ['Jepang', 'ja'], ['Belanda', 'nl'], ['Tionghoa', 'zh-cn'], ['中文', 'zh-cn'], ['繁體中文', 'zh-tw'], ['繁体中文', 'zh-tw'],
    ['español latinoamericano', 'es-us'], ['español de España', 'es-es'], ['português do Brasil', 'pt-br'],
    ['Portugis (Brasil)', 'pt-br'], ['brasilianisches Portugiesisch', 'pt-br'],
    ['العربية', 'ar'], ['ελληνικά', 'el'], ['български', 'bg'], ['हिन्दी', 'hi'], ['ไทย', 'th'], ['lietuvių', 'lt'],
  ];
  for (const [name, code] of cases) assert.equal(findLanguage(name)?.code, code, name);
});

t('a name that means another language once its accents go matches only as written', () => {
  resolves([
    ['Tay', 'th'], ['tây', null], ['tiếng Tây', null],
    ['Tiếng Hàn', 'ko'], ['Hàn ngữ', 'ko'], ['tiếng Hán', null], ['tieng han', null], ['Hán ngữ', null],
    ['slovenska', 'sl'], ['slovenská', 'sk'], ['slovenske', 'sl'], ['slovenské', 'sk'], ['slovenski', 'sl'], ['slovenskí', null],
    ['román', 'ro'], ['Roman', null], ['romanès', 'ro'], ['Romanes', null],
    ['Tiếng Séc', 'cs'], ['Séc', 'cs'], ['sec', null], ['Tiếng Ý', 'it'], ['Ý', null],
    ['slovenskom', null], ['希語', null], ['ترکی', null], ['ترکی استانبولی', 'tr'],
  ]);
});

t('phrasing in other languages: directions, regions and other languages', () => {
  resolves([
    ['français en anglais', 'en'], ['bahasa Indonesia ke bahasa Inggris', 'en'], ['Inggris ke Indonesia', 'id'],
    ['del inglés al español', 'es'], ['de inglés a español', 'es'], ['do inglês para o português', 'pt'],
    ["de l'anglais vers le français", 'fr'], ['von Englisch nach Deutsch', 'de'],
    ['中文（香港）', 'zh-tw'], ['中文(台灣)', 'zh-tw'], ['中文（新加坡）', 'zh-cn'], ['español (México)', 'es-us'],
    ['español (Argentina)', 'es-us'], ['español argentino', 'es-us'], ['português (Brasil)', 'pt-br'], ['português brasileiro', 'pt-br'],
    ['grec ancien', null], ['griego antiguo', null], ['greco antico', null], ['Yunani Kuno', null], ['tiếng Anh cổ', null],
    ['chino clásico', null], ['chino clasico', null], ['Antik Yunanca', null], ['αρχαία ελληνικά', null], ['vieil anglais', null],
    ['lengua de señas mexicana', null], ['Bahasa Isyarat Indonesia', null], ['chinois cantonais', null],
    // CLDR's names of other languages that contain one the miners translate
    ['Ottoman Turkish', null], ['turc ottoman', null], ['Turki Osmani', null], ['ノルウェー語(ニーノシュク)', null],
    ['노르웨이어(니노르스크)', null], ['Tiếng Do Thái', null], ['Tiếng Hà Lan (Nam Phi)', null], ['bajo alemán', null],
    ['Xiang Chinese', null], ['Wu Chinese', null], ['Gan Chinese', null], ['Middle Dutch', null], ['Literary Chinese', null],
    ['Kislovakia cha Kanisa', null], ['ňorština', null], ['tai-dami', null], ['Tai Dam', null], ['कोयरा चीनी', null],
    ['algonquino de Carolina', null], ["cri de l'Est (dialecte du Sud)", null], ['No linguistic content', null],
    ['tártara da Crimeia', null], ['Tiếng Kurd Miền Trung', null], ['Trung', null], ['Do Thái', null], ['tiếng Do Thái', null], ['Thái', 'th'],
    // varieties written in the standard language: answered in it
    ['Swiss German', 'de'], ['alemán suizo', 'de'], ['Egyptian Arabic', 'ar'], ['arabe marocain', 'ar'], ['Najdi Arabic', 'ar'],
    ['Cajun French', 'fr'], ['français cadien', 'fr'], ['West Flemish', 'nl'], ['Fiji Hindi', 'hi'],
    ['Tiếng Trung', 'zh-cn'], ['Tiếng Thái', 'th'], ['norština', 'no'],
  ]);
});

t('a code alone is still the code; next to a name it is filler', () => {
  assert.equal(findLanguage('en')?.code, 'en');
  assert.equal(findLanguage('de')?.code, 'de');
  assert.equal(findLanguage('el')?.code, 'el');
  assert.equal(findLanguage('no')?.code, 'no');
  assert.equal(findLanguage('en français')?.code, 'fr');
  assert.equal(findLanguage('el español')?.code, 'es');
  assert.equal(findLanguage('no português')?.code, 'pt');
  resolves([['in please', null], ['to', null], ['translate to en', 'en'], ['fr, de', null]]);
});

t('language tags with a region or script', () => {
  assert.equal(findLanguage('en-GB')?.code, 'en');
  assert.equal(findLanguage('fr_CA')?.code, 'fr');
  assert.equal(findLanguage('es-AR')?.code, 'es-us');
  assert.equal(findLanguage('es-419')?.code, 'es-us');
  assert.equal(findLanguage('zh-Hant-TW')?.code, 'zh-tw');
  assert.equal(findLanguage('zh-MO')?.code, 'zh-tw');
  assert.equal(findLanguage('zh-SG')?.code, 'zh-cn');
  assert.equal(findLanguage('pt-BR')?.code, 'pt-br');
  assert.equal(findLanguage('sr-Latn'), null);
  resolves([['cmn-Hant-TW', 'zh-tw'], ['zh-Hans-SG', 'zh-cn'], ['es-MX', 'es-us'], ['pt-AO', 'pt'], ['en-IN', 'en'],
    ['nb-NO', 'no'], ['nn-NO', null], ['yue-Hant-HK', null], ['ES', 'es'], ['ZH-HANT', 'zh-tw']]);
});

t('a code or name with a region in brackets', () => {
  resolves([
    ['en (UK)', 'en'], ['en (US)', 'en'], ['de (FR)', 'de'], ['en-GB (UK)', 'en'], ['English (US)', 'en'],
    ['zh (TW)', 'zh-tw'], ['zh (Hant)', 'zh-tw'], ['pt (BR)', 'pt-br'], ['es (419)', 'es-us'], ['es (ES)', 'es-es'],
    ['English UK', 'en'], ['UK English', 'en'], ['Ukrainian (UA)', 'uk'],
  ]);
});

t('a region or script picks the variety', () => {
  resolves([
    ['Chinese (Hong Kong)', 'zh-tw'], ['Chinese (Macau)', 'zh-tw'], ['Chinese (Taiwan)', 'zh-tw'], ['Chinese (Singapore)', 'zh-cn'],
    ['Mandarin (Taiwan)', 'zh-tw'], ['Chinese Traditional', 'zh-tw'], ['Chinese (Traditional) (Taiwan)', 'zh-tw'], ['Taiwanese Mandarin', 'zh-tw'],
    ['Spanish (Mexico)', 'es-us'], ['Spanish (Argentina)', 'es-us'], ['Argentinian Spanish', 'es-us'], ['Spanish (Latin America)', 'es-us'],
    ['Spanish Latin American', 'es-us'], ['Spanish (US)', 'es-us'], ['Spanish (United States)', 'es-us'], ['Spanish MX', 'es-us'],
    ['Spanish (Spain)', 'es-es'], ['Peninsular Spanish', 'es-es'], ['Spanish (Castilian)', 'es-es'], ['Spanish (European)', 'es-es'],
    ['Spanish (Spain and Mexico)', 'es'], ['Spanish (Chile)', 'es-us'],
    ['Portuguese (BR)', 'pt-br'], ['Portuguese Brazilian', 'pt-br'], ['Portuguese, European', 'pt-pt'], ['Portuguese (Angola)', 'pt'],
    ['Brazilian Portuguese (Portugal)', 'pt-br'],
  ]);
});

t('a variety names its language; another language does not', () => {
  assert.equal(findLanguage('American English')?.code, 'en');
  assert.equal(findLanguage('Swiss German')?.code, 'de');
  assert.equal(findLanguage('English (United Kingdom)')?.code, 'en');
  for (const other of ['Ancient Greek', 'Old English', 'Classical Chinese', 'Cantonese', '粤语', '廣東話', '台語', 'Malay',
    'Bahasa Melayu', 'Serbian', 'Catalan', 'Afrikaans', 'Hebrew', 'Klingon', 'Slovensko', 'bahasa',
    'Greek (Ancient)', 'Chinese (Classical)', 'English (Old)', 'Greek, Ancient', 'Middle English', 'Norwegian Nynorsk', 'Nynorsk',
    'Low German', 'Cantonese Chinese', 'Chinese (Cantonese)', 'Hokkien', 'Min Nan Chinese', 'Chinese Sign Language',
    'American Sign Language', 'French Creole', 'Jamaican Patois', 'Pidgin English', 'Koine Greek']) {
    assert.equal(findLanguage(other), null, other);
  }
  resolves([['Mandarin Chinese', 'zh-cn'], ['Chinese (Mandarin)', 'zh-cn'], ['Egyptian Arabic', 'ar'], ['Norwegian (Bokmål)', 'no'],
    ['Austrian German', 'de'], ['Canadian French', 'fr'], ['French (Canada)', 'fr']]);
});

t('two languages: the one after a word like "to", else none', () => {
  resolves([
    ['English to French', 'fr'], ['French into German', 'de'], ['English → French', 'fr'], ['English -> German', 'de'],
    ['from English to French', 'fr'], ['Spanish to English (US)', 'en'], ['Traditional Chinese to Simplified Chinese', 'zh-cn'],
    ['Simplified Chinese to Traditional Chinese', 'zh-tw'], ['Answer in English', 'en'], ['translate into German please', 'de'],
    ['English to fr', 'fr'], ['zh-TW to en', 'en'], ['fr, de', null], ['en fr', null], ['English and French', null],
    ['English French', null], ['English, French', null],
  ]);
});

t('the target after a word like "to", and the source after a word like "from"', () => {
  resolves([
    ['English to Hebrew', null], ['English to Malay', null], ['French to Klingon', null], ['French to en', 'en'], ['German to no', 'no'],
    ['Cantonese to English', 'en'], ['Ancient Greek to English', 'en'], ['English to Chinese (zh-Hant)', 'zh-tw'], ['English to (French)', 'fr'],
    ['translate to French from English', 'fr'], ['English to French from German', 'fr'], ['English to French (from English)', 'fr'],
    // the same family after "from" or "in" says which variety
    ['Portuguese from Portugal', 'pt-pt'], ['Portuguese from Brazil', 'pt-br'], ['Portuguese in Portugal', 'pt-pt'],
    ['Chinese in traditional characters', 'zh-tw'], ['Japanese in romaji', 'ja'], ['Chinese to Traditional', 'zh-tw'],
    ['English to American English', 'en'], ['Brazilian Portuguese to European Portuguese', 'pt-pt'], ['español en México', 'es-us'],
  ]);
});

t('"to", "from" and "and" in the languages requests are written in', () => {
  resolves([
    ['English to Tiếng Tây Ban Nha', 'es'], ['English to Tayvan Çincesi', 'zh-tw'], ['English to Tiếng Do Thái', null], ['از انگلیسی به فارسی', null],
    ['de francés a en', 'en'], ["de l'anglais au français", 'fr'], ["traduction de l'anglais à l'espagnol", 'es'], ['Englisch auf Deutsch', 'de'],
    ['von Deutsch auf Englisch', 'en'], ['Portugiesisch aus Portugal', 'pt-pt'], ['de inglés hacia español', 'es'], ['inglês em português', 'pt'],
    ['inglês do Reino Unido', 'en'], ["dal francese all'inglese", 'en'], ["dall'inglese al francese", 'fr'], ["all'italiano", 'it'],
    ['bahasa Inggris dalam bahasa Indonesia', 'id'], ['انگلیسی به فرانسوی', 'fr'], ['من الإنجليزية إلى العربية', 'ar'],
    ['من الانجليزية الى العربية', 'ar'], ['dịch từ tiếng Anh sang tiếng Việt', 'vi'], ['dich tu tieng Anh sang tieng Viet', 'vi'],
    ['z angielskiego na niemiecki', 'de'], ['с английского на немецкий', 'de'], ['z angličtiny do němčiny', 'de'], ['angolról németre', 'de'],
    ['अंग्रेज़ी से हिंदी में', 'hi'], ['英語から日本語へ', 'ja'],
    // Dutch "en" and Czech, Slovak, Polish and Croatian "a" also mean "and", between names written in those languages
    ['Engels en Duits', null], ['Nederlands en Engels', null], ['van Engels naar Duits', 'de'], ['angličtina a němčina', null],
    ['angielski a niemiecki', null], ['engleski a njemački', null], ['Engels en Russisch', null], ['čeština a angličtina', null],
    ['polski a angielski', null], ['Croatian a Slovenian', 'sl'],
    // Finnish "into English into German": two targets, neither of them a source
    ['englanniksi saksaksi', null], ['englannista saksaksi', 'de'],
    // a word with accents of its own is not one of these: Vietnamese "Âu" (Europe) is not French "au", "sáng" not "sang"
    ['Tây Ban Nha Châu Âu language', 'es-es'], ['Tiếng Bồ Đào Nha (Châu Âu) language', 'pt-pt'], ['tiếng Anh sáng', 'en'],
  ]);
});

t('qualifiers and tags that name another language or a variety', () => {
  resolves([
    ['Classic Chinese', null], ['Chinese (Literary)', null], ['Turkish (Ottoman)', null], ['Turkish, Ottoman', null], ['Chinese (Xiang)', null],
    ['German (Pennsylvania)', null], ['Chinesisch (klassisch)', null], ['Řečtina (klasická)', null], ['османский турецкий', null],
    ['норвежский (нюношк)', null], ['нижний немецкий', null], ['nuevo noruego', null], ['中文（粤语）', null], ['粵語（繁體）', null],
    ['zh-yue', null], ['zh-nan', null], ['no-nyn', null], ['zh-cmn', 'zh-cn'], ['zh-cmn-Hant-TW', 'zh-tw'],
    ['Chinese (zh-Hant)', 'zh-tw'], ['Spanish es-MX', 'es-us'], ['Portuguese (pt-BR)', 'pt-br'], ['Spanish (es-419)', 'es-us'],
    ['Arabic (Middle East)', 'ar'], ['Middle Eastern Arabic', 'ar'], ['Arabic (Middle-East)', 'ar'],
    ['Chinese (Simplified and Traditional)', 'zh-cn'], ['Chinese (Traditional/Simplified)', 'zh-cn'], ['Chinese (R.O.C.)', 'zh-tw'],
    ['Spanish (U.S.A.)', 'es-us'], ['Spanish (Centroamérica)', 'es-us'], ['Spanish (U.K.)', 'es'],
  ]);
});

t('two varieties named at once, and the variety a name says itself', () => {
  resolves([
    // both: the language
    ['Simplified and Traditional Chinese', 'zh-cn'], ['Traditional and Simplified Chinese', 'zh-cn'], ['Chinese, simplified and traditional', 'zh-cn'],
    ['Simplified Chinese and Traditional Chinese', 'zh-cn'], ['Brazilian and European Portuguese', 'pt'], ['Latin American and European Spanish', 'es'],
    ['pt-BR, pt-PT', 'pt'],
    // one translated from, the other into
    ['Simplified to Traditional Chinese', 'zh-tw'], ['Traditional Chinese from Simplified', 'zh-tw'], ['Simplified Chinese from Traditional', 'zh-cn'],
    ['Brazilian Portuguese from European Portuguese', 'pt-br'], ['Portuguese from Brazilian Portuguese', 'pt'], ['Portuguese from Portugal', 'pt-pt'],
    // brackets after a name that says its variety
    ['Chinese (Simplified) (TW)', 'zh-cn'], ['zh-TW (CN)', 'zh-tw'],
    // a language's own code in small letters is the language; in capitals or a tag, a region
    ['Spanish (es)', 'es'], ['Spanish (ES)', 'es-es'], ['Spanish ES', 'es-es'], ['es-Latn-ES', 'es-es'], ['Portuguese (pt)', 'pt'],
    ['Portuguese (PT)', 'pt-pt'],
    // a word that folds to a region code (Vietnamese "có", "can"), or a name that holds a country's ("португальский")
    ['bạn có thể dịch sang tiếng Tây Ban Nha không?', 'es'], ['có thể dịch sang tiếng Bồ Đào Nha', 'pt'], ['z angielskiego na portugalski', 'pt'],
    ['с английского на португальский', 'pt'], ['영어에서 포르투갈어로', 'pt'],
    ['bahasa Spanyol Kolombia', 'es-us'], ['español rioplatense', 'es-us'], ['Arjantin İspanyolcası', 'es-us'], ['extremeño', 'es'],
    ['Palatine German', 'de'], ['Palatine', null],
  ]);
});

t('a place in brackets, a code after "in", and a tag', () => {
  resolves([
    // a place that spells one of the miners' languages somewhere ("China" is Chinese in Indonesian) is still a place
    ['Tibetan (China)', null], ['Ainu (Japan)', null], ['Javanese (Indonesia)', null], ['Isan (Thailand)', null], ['Karelian (Finland)', null],
    ['Brazil (French)', 'fr'], ['Belgium (French)', 'fr'], ['India (Hindi)', 'hi'], ['Canada (French)', 'fr'], ['Mexico (Spanish)', 'es-us'],
    // after "in", "the UK" and codes of countries where another language is spoken are countries; others are languages
    ['English as spoken in the UK', 'en'], ['English in UK', 'en'], ['Spanish in AR', 'es-us'], ['Arabic in fr', 'fr'], ['English to UK', 'uk'],
    // a tag is a target when every name is a source; beside a name that is one it is not
    ['es-MX from English', 'es-us'], ['English and es-MX', 'en'], ['Translate to English, input es-MX', 'en'], ['Hebrew es-MX', null],
    ['translate it from English', null], ['fr from English', null],
  ]);
});

t('requests written in other languages', () => {
  resolves([
    ['英語に', 'en'], ['日本語に翻訳', 'ja'], ['เป็นภาษาอังกฤษ', 'en'], ['แปลเป็นภาษาไทย', 'th'], ['ภาษาจีน (ตัวเต็ม)', 'zh-tw'],
    ['ภาษาสเปน (เม็กซิโก)', 'es-us'], ['dịch sang tiếng Anh', 'en'], ['dịch sang tiếng Thổ Nhĩ Kỳ', 'tr'], ['dịch sang tiếng Do Thái', null],
    ['Tiếng Do Thái hiện đại', null], ['tiếng Quan Thoại', 'zh-cn'], ['tiếng Ả Rập Ai Cập', 'ar'], ['स्पेनिश (मेक्सिको)', 'es-us'],
    ['İspanyolca (Avrupa)', 'es-es'], ['الإسبانية (أوروبا)', 'es-es'], ['ポルトガル語 (ヨーロッパ)', 'pt-pt'],
    ['Amerikan İngilizcesi', 'en'], ['Kanada Fransızcası', 'fr'], ['Brezilya Portekizcesi', 'pt-br'], ['İsviçre Almancası', 'de'],
    ['Mısır Arapçası', 'ar'], ['Lehçe', 'pl'], ['Poloncası', 'pl'], ['Köln lehçesi', 'de'],
    ['Schweizerdeutsch', 'de'], ['Bairisch', 'de'], ['Ägyptisch-Arabisch', 'ar'], ['Vlaams', 'nl'], ['jysk', 'da'], ['Thais', 'th'],
  ]);
});

t('a place is where a language is spoken, not a target', () => {
  resolves([
    // after "in" a place is where, even when it spells a language somewhere ("Japan" is Japanese in Hungarian, "Kanada" Kannada)
    ['English in Japan', 'en'], ['English in the Czech Republic', 'en'], ['inglés en Japón', 'en'], ['Englisch in Kanada', 'en'],
    ['Französisch in Kanada', 'fr'], ['English in the UK (en-GB)', 'en'], ['English in suomi', 'fi'],
    // a place, and the language spoken there in brackets; not after a head that names languages
    ['UK (English)', 'en'], ['Wales (English)', 'en'], ['Canada (fr)', 'fr'], ['Brasil (pt)', 'pt-br'], ['Japan (French)', 'fr'],
    ['DE (Hindi)', 'hi'], ['Korean / Noors (Bokmål)', null], ['广东话（简体）', null], ['Hebrew (Israel)', null], ['French to Canada', null],
  ]);
});

t('the target marked by a word, a particle or a case', () => {
  resolves([
    // a language named first after "en" or "to" is the target, and a later one what the text is in
    ['Traduire en français le texte en anglais', 'fr'], ['Traduci in italiano il testo in inglese', 'it'],
    ['Переведи на русский текст на английском', 'ru'], ['traduzir para o português do inglês', 'pt'],
    // "a" is also an article ("a frase"), Hungarian's too
    ['Traduzir para o português a frase', 'pt'], ['Traduzir para o português a frase em inglês', 'pt'],
    ['Fordítsd le angolra a magyar szöveget', 'en'], ['Spanish a el', 'el'],
    // of several named, the one marked as the target
    ['English and French to German', 'de'], ['angličtina a němčina do češtiny', 'cs'], ['영어와 프랑스어를 한국어로', 'ko'],
    ['英語の文章を日本語に翻訳', 'ja'], ['अंग्रेज़ी हिंदी में अनुवाद करें', 'hi'], ['İngilizce metni Türkçeye çevir', 'tr'],
    ['angļu valoda latviešu valodā', 'lv'], ['inglise keel eesti keelde', 'et'], ['dịch tiếng Anh ra tiếng Việt', 'vi'],
    // "do" is "to" before Czech, Slovak, Polish, Croatian and Slovene names only
    ['z angličtiny do japonštiny', 'ja'], ['z angielskiego do polskiego', 'pl'], ['I can do it', null], ['do it now', null],
    // lists and sources only
    ['het Engels en het Duits', null], ['angielski i niemiecki', null], ['traducir del inglés', null], ['englannin kielestä käännetty', null],
  ]);
});

t('Chinese shorthand, particles and Accept-Language lists', () => {
  resolves([
    ['英译汉', 'zh-cn'], ['英譯漢', 'zh-tw'], ['汉译英', 'en'], ['英译繁中', 'zh-tw'], ['中译繁', 'zh-tw'], ['英语转中文', 'zh-cn'],
    ['简体中文转繁体中文', 'zh-tw'], ['翻译成中文吧', 'zh-cn'], ['可以翻译成中文吗', 'zh-cn'], ['香港繁體中文', 'zh-tw'],
    ['新加坡简体中文', 'zh-cn'], ['繁体字に翻訳', 'zh-tw'], ['영어로번역해줘', 'en'], ['영어를일본어로', 'ja'],
    ['แปลภาษาอังกฤษเป็นไทยให้หน่อย', 'th'],
    ['fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7', 'fr'], ['zh-TW,zh;q=0.9,en;q=0.8', 'zh-tw'], ['en;q=0', null], ['*;q=0.5', null],
  ]);
});

t('names in the cases and forms requests use', () => {
  resolves([
    ['englannin kielestä suomeksi', 'fi'], ['német nyelvről angolra', 'en'], ['на українській мові', 'uk'], ['v anglickém jazyce', 'en'],
    ['do anglického jazyka', 'en'], ['İngilizceyle yaz', 'en'], ['باللهجة المصرية', 'ar'], ['بالهندي', 'hi'],
    ['अँग्रेज़ी में अनुवाद करें', 'en'], ['इंग्लीश में', 'en'], ['slovenská', 'sk'],
    // and the periods that make them other languages
    ['starou řečtinu', null], ['ókori görög', null], ['Mycenaean Greek', null], ['Early Modern Japanese', null],
  ]);
});

t('codes that are words, and tags that are not', () => {
  resolves([
    ['no-show', null], ['de-facto', null], ['zh-en', null], ['ur-Arab-PK', null], ['the spa', null], ['the spa language', 'es'],
    ['the zh language', 'zh-cn'], ['into the en language', 'en'], ['en-language', 'en'], ['es-MX-language', 'es-us'],
    ['pt-Brazil', 'pt-br'], ['no translation', null], ['no language', null], ['NO please', 'no'], ['translate it from fr', null],
    ['tu es', null], ['est vers', null], ['és', null], ['tại sao', null], ['nhật ký', null], ['dịch sang Pháp', 'fr'],
  ]);
});

t('widely used languages the miners do not translate, apart and beside', () => {
  resolves([
    ['English and Tagalog', null], ['English and Farsi', null], ['English and Latin', null], ['Latin and Spanish', null],
    ['English - Hebrew', null], ['Englisch-Hebräisch', null], ['English, Tiếng Do Thái', null],
    // "Latin" that names Latin America is Spanish's variety
    ['Latin American Spanish', 'es-us'], ['Spanish for Latin America', 'es-us'], ['Latin American and European Spanish', 'es'],
    ['Spanish (Latin)', 'es-us'],
  ]);
});

t('varieties together, against each other, and by CLDR\'s names of their places', () => {
  resolves([
    ['Spanish (Mexico) and Spanish (Spain)', 'es'], ['Chinese (Traditional) and Chinese (Simplified)', 'zh-cn'],
    ['Traditional Chinese to Simplified', 'zh-cn'], ['Spanish (Mexico) to Spain', 'es-es'], ['Portuguese (Brazil) to Portugal', 'pt-pt'],
    ['português do Brasil (Portugal)', 'pt-br'], ['português do Brasil e de Portugal', 'pt'], ['Brazilian Portuguese and Portuguese from Portugal', 'pt'],
    ['Chinese (Taiwan and Singapore)', 'zh-cn'], ['meksykański hiszpański i europejski hiszpański', 'es'],
    ['Tiếng Tây Ban Nha (Mỹ)', 'es-us'], ['Spaans (VS)', 'es-us'], ['Ισπανικά (ΗΠΑ)', 'es-us'], ['中国語 (伝統的)', 'zh-tw'],
    ['中文（中国香港）', 'zh-tw'],
  ]);
});

t('a list of targets, each with its own word like "to", or joined by "or" in other languages', () => {
  resolves([
    ['into English or into French', null], ['traduire en anglais ou en français', null], ['al inglés o al francés', null],
    ['ins Englische oder ins Französische', null], ['переведи на английский или на немецкий', null], ['till engelska eller till franska', null],
    // articles after the word for "or", and words for "or" in Estonian, Turkish, Slovene, Polish, Ukrainian, Romanian and Korean
    ['para o inglês ou o francês', null], ['Vertaal naar het Engels en het Frans', null], ['översätt till engelska eller det franska', null],
    ['Vertaal naar het Engels of Frans', null], ['tõlgi inglise või saksa keelde', null], ['İngilizce ya da Almancaya çevir', null],
    ['prevedi v angleščino ali nemščino', null], ['tłumacz na angielski czy niemiecki', null], ['переклади на англійську чи німецьку', null],
    ['tradu în engleză și germană', null], ['영어나 프랑스어로 번역해줘', null],
    // one target, and Dutch "uit" (from)
    ['bahasa Inggris ke bahasa Indonesia', 'id'], ['uit het Engels naar het Frans', 'fr'], ['naar het Frans uit het Engels', 'fr'],
    ['vertaald uit het Frans', null], ['vanuit het Engels', null],
  ]);
});

t('a name the request excludes is not the target', () => {
  resolves([
    ['do not translate into English', null], ['anything but English', null], ['not English', null], ['other than English', null],
    ['any language except English', null], ['non-English', null], ["don't translate to French", null], ['neither English nor French', null],
    ['sans anglais', null], ['ohne Englisch', null], ['kecuali bahasa Inggris', null], ["don't reply in English", null],
    // the one left
    ['Translate to French, not English', 'fr'], ['English, not French', 'en'], ['not English but French', 'fr'], ['into English (not French)', 'en'],
    ['Do not add notes and translate into French', 'fr'], ['en français, sans anglais', 'fr'], ['English only', 'en'], ['English, not Hebrew', 'en'],
  ]);
});

t('"please", "target language" and "locale" in other languages, and a code before a particle', () => {
  resolves([
    ['fr svp', 'fr'], ['de bitte', 'de'], ["fr s'il vous plaît", 'fr'], ['es por favor', 'es'], ['it per favore', 'it'], ['pl proszę', 'pl'],
    ['tr lütfen', 'tr'], ['Zielsprache: de', 'de'], ['langue cible: fr', 'fr'], ['idioma de destino: en', 'en'], ['doeltaal: en', 'en'],
    ['целевой язык: en', 'en'], ['语言：en', 'en'], ['言語: ja', 'ja'], ['언어: en', 'en'], ['bahasa tujuan: en', 'en'],
    ['اللغة الهدف: en', 'en'], ['ภาษาเป้าหมาย: en', 'en'], ['대상 언어: en', 'en'], ['लक्ष्य भाषा: en', 'en'], ['locale: fr', 'fr'],
    ['locale: eng', 'en'], ['locale: zh', 'zh-cn'], ['target locale: fr', 'fr'],
    ['enに翻訳して', 'en'], ['en로 번역해줘', 'en'], ['en में अनुवाद करें', 'en'], ['zh-TWに翻訳', 'zh-tw'], ['en から ja に', 'ja'], ['en से hi में', 'hi'],
  ]);
});

t('codes that are articles or pronouns, names that are words, and periods', () => {
  resolves([
    // Dutch and Spanish articles, and "it" after "in", are not codes; a code after "to" at the end of its phrase is
    ['in de originele taal', null], ['en el idioma original', null], ['naar de originele taal', null], ['para el documento', null],
    ['what is in it', null], ['in it please', null],
    ['translate to de', 'de'], ['to de please', 'de'], ['to de from English', 'de'], ['into el', 'el'], ['to IT', 'it'], ['to de, please', 'de'],
    // Latvian is "Lets" in Dutch and Thai "tai" in Estonian; English "let's" and Lithuanian "tai" (this) are not
    ["let's translate this", null], ['lets go', null], ['išversk tai', null], ['tai yra tekstas', null],
    ['Lets', 'lv'], ['Vertaal naar het Lets', 'lv'], ['tõlgi tai keelde', 'th'], ['Lets taal', 'lv'],
    ['Renaissance French', null], ['Hellenistic Greek', null], ['Chagatai Turkish', null], ['Tudor English', null], ['Baroque Italian', null],
  ]);
});

t('another of the languages in brackets, and untranslated languages named like places', () => {
  resolves([
    ['English (Russian)', null], ['français (anglais)', null], ['英语（法语）', null], ['中文（英文）', null], ['English (Hindi)', null],
    // a place, a variety, an untranslated language (a qualifier) or a source in brackets is not another target
    ['English (Hebrew)', 'en'], ['English (UK)', 'en'], ['Portuguese (Brazilian)', 'pt-br'], ['English (Japan)', 'en'], ['en (UK)', 'en'],
    ['português (do inglês)', 'pt'],
    // Lao, Somali, Serbian, Filipino and Georgian are also places in some languages
    ['English and Lao', null], ['English and Somali', null], ['inglés y somalí', null], ['Inggris dan Serbia', null], ['Inggris dan Filipina', null],
    ['inglise ja gruusia', null], ['English to French and Lao', null], ['English for Serbia', 'en'],
    ['日本語とペルシャ語', null], ['英語とタガログ語', null], ['inglés y tagalo', null], ['영어와 타갈로그어', null], ['engelsk og somalisk', null],
    ['tiếng Anh và tiếng Bengal', null],
    // Chinese names of other languages that hold one of theirs: Old English, Belarusian, Afrikaans, Afar
    ['古英语', null], ['白俄罗斯语', null], ['南非荷兰语', null], ['阿法文', null],
  ]);
});

t('Chinese, Japanese, Korean, Thai, Vietnamese, Hindi and Indonesian requests', () => {
  resolves([
    // names written onto a particle or a region
    ['繁体に翻訳', 'zh-tw'], ['번체로 번역해줘', 'zh-tw'], ['영문으로 번역', 'en'], ['繁体でお願いします', 'zh-tw'], ['台湾の中国語に翻訳', 'zh-tw'],
    ['간체로 번역해줘', 'zh-cn'], ['번체자로 번역', 'zh-tw'],
    ['ภาษาสเปนเม็กซิโก', 'es-us'], ['ภาษาจีนฮ่องกง', 'zh-tw'], ['ภาษาจีนสิงคโปร์', 'zh-cn'], ['ภาษาโปรตุเกสโปรตุเกส', 'pt-pt'],
    ['แปลเป็นภาษาอังกฤษหน่อยค่า', 'en'], ['แปลเป็นภาษาญี่ปุ่นเลย', 'ja'], ['แปลเป็นภาษาอังกฤษได้ป่าว', 'en'], ['แปลเปนภาษาอังกฤษ', 'en'],
    ['ภาษาสเปน language', 'es'],
    ['dịch sang tiếng Trung Đài Loan giúp tôi', 'zh-tw'], ['tiếng Trung Đại Lục', 'zh-cn'],
    // "change into", 为, 用
    ['改成英文', 'en'], ['换成日语', 'ja'], ['改成繁体中文', 'zh-tw'], ['翻译以下内容为英文', 'en'], ['用英文回答', 'en'], ['请用英文', 'en'],
    ['中国简体中文', 'zh-cn'], ['阿根廷西班牙语', 'es-us'], ['巴西的葡萄牙语', 'pt-br'],
    ['पारम्परिक चीनी', 'zh-tw'], ['पारंपारिक चीनी में अनुवाद', 'zh-tw'],
    // Indonesian "gan" and "min" (forms of address) beside a name are not Chinese languages
    ['terjemahkan ke bahasa Jepang gan', 'ja'], ['bahasa Inggris gan', 'en'], ['terjemahkan ke bahasa Jepang min', 'ja'],
    ['Gan Chinese', null], ['Chinese (Min)', null], ['Wu Chinese', null],
  ]);
});

t('a place after "in", "au" or "ve", a tag with a script and a region, and Iberian Portuguese', () => {
  resolves([
    ['English in Japan please', 'en'], ['German in China please', 'de'], ['inglés en Japón por favor', 'en'], ['English in Japanese please', 'ja'],
    ['anglais au Japon', 'en'], ['français au Canada', 'fr'], ['au français', 'fr'], ['Traduire ce texte en italien', 'it'], ["en italien s'il vous plaît", 'it'],
    ['španělština ve Španělsku', 'es-es'], ['Spanish ve', 'es'], ['Spanish VE', 'es-us'], ['Spanisch in den Vereinigten Staaten', 'es-us'],
    ['Taiwan (Simplified Chinese)', 'zh-cn'], ['Hong Kong (简体中文)', 'zh-cn'], ['Hong Kong (Traditional)', 'zh-tw'], ['Singapore (Simplified)', 'zh-cn'],
    ['Taiwan (Simplified)', null], ['Taiwan (Chinese)', 'zh-tw'],
    // the script says which characters, whatever the region
    ['zh-Hans-TW', 'zh-cn'], ['cmn-Hant-CN', 'zh-tw'], ['zh-Hant-CN', 'zh-tw'],
    ['Portuguese (Iberian Peninsula)', 'pt-pt'], ['Continental Portuguese', 'pt-pt'], ['eurooppalainen portugali', 'pt-pt'],
    ['переклади на європейську іспанську', 'es-es'], ['μετάφρασε στα λατινοαμερικανικά ισπανικά', 'es-us'],
  ]);
});

t('names CLDR leaves out: Finnish "-kielinen", Italian "rumena", Arabic "العربي", Japanese "英訳", Hindi "मैंडरिन"', () => {
  resolves([
    ['käännä tämä englanninkieliseksi', 'en'], ['käännä tämä saksankielelle', 'de'], ['suomenkielinen', 'fi'], ['in lingua rumena', 'ro'],
    ['ترجم إلى العربي', 'ar'], ['ترجم إلى الهندي', 'hi'], ['ترجم إلى السويدي', 'sv'], ['ترجم إلى التايلاندي', 'th'],
    ['英訳', 'en'], ['和訳お願いします', 'ja'], ['仏訳', 'fr'], ['中訳', 'zh-cn'], ['この文章を英訳してください', 'en'],
    ['मैंडरिन', 'zh-cn'], ['मैंडारिन', 'zh-cn'],
  ]);
});

t('a name a clause excludes: "do not", "except", "instead of", a word after the name, and "but"', () => {
  resolves([
    ['do not translate the message into English', null], ["don't translate anything into German", null], ['do not translate English into German', null],
    ['never translate English into German', null], ['except for French', null], ['anything except for French', null], ['not English/French', null],
    ['ni anglais ni français', null], ['Never use English', null], ["au lieu de l'anglais", null], ['не переводи на английский', null],
    ['no traduzcas al inglés', null], ['ne traduisez pas en anglais', null], ['nu traduce în engleză', null], ['χωρίς αγγλικά', null],
    ['förutom engelska', null], ['statt Englisch', null], ['İngilizce hariç', null], ['英語以外', null], ['除英文外', null], ['영어 대신', null],
    ['angol nélkül', null], ['英語ではなく', null],
    // Spanish "no" is also Norwegian's code: two languages
    ['inglés, no francés', null],
    // the one left, and a "not" that is not about the language
    ['French but not English', 'fr'], ["I don't speak English translate to French", 'fr'], ['Translate to English without changing names', 'en'],
    ['non-native English', 'en'], ['Japanese (not Chinese)', 'ja'], ['Why not translate it into English', 'en'],
    ['Translate everything into French. Do not leave any English.', 'fr'], ['Do not translate names, translate to English', 'en'],
    ['Fransızcaya, İngilizce değil', 'fr'], ['İngilizce yerine Fransızca', 'fr'], ['영어 말고 프랑스어로', 'fr'], ['英語ではなくフランス語で', 'fr'],
    ['不要英文要法文', 'fr'], ['ภาษาไทยแทนภาษาอังกฤษ', 'th'], ['अंग्रेज़ी में अनुवाद करें, हिंदी नहीं', 'en'], ['non in inglese ma in francese', 'fr'],
    ['Translate to French and/or German', null],
  ]);
});

t('a code beside words like "please", "thanks", "version" and "language", in other languages too', () => {
  resolves([
    ['th ครับ', 'th'], ['zh 谢谢', 'zh-cn'], ['fr thank you', 'fr'], ['ro te rog', 'ro'], ['uk будь ласка', 'uk'], ['ja お願いします', 'ja'], ['ko 주세요', 'ko'],
    ['id terima kasih', 'id'], ['vi làm ơn', 'vi'], ['de vielen dank', 'de'], ['el ευχαριστώ', 'el'], ['de bitte und danke', 'de'],
    ['es por favor y gracias', 'es'], ['fr version', 'fr'], ['version: fr', 'fr'], ['output: fr', 'fr'], ['preferred language: fr', 'fr'],
    ['document language: fr', 'fr'], ['please use fr', 'fr'], ['ngôn ngữ đích: fr', 'fr'], ['زبان: fr', 'fr'], ['tai keeles', 'th'], ['Lets keelt', 'lv'],
    // still refused: two codes, pronouns and articles, and no code
    ['fr et de', null], ['fr and de', null], ['use it', null], ['translate it please', null], ['de la', null], ['no translation', null],
    ['language id: fr', null], ['please and thanks', null], ['fr or de please', null],
  ]);
});

t('a list of targets in other languages and scripts, and Chinese shorthand for two languages', () => {
  resolves([
    ['ke bahasa Inggris atau ke bahasa Prancis', null], ['na język angielski lub na język francuski', null],
    ['на английский язык или на французский язык', null], ['inglés o al francés', null], ['anglais ou en français', null], ['English or into French', null],
    ['翻译成英语或者法语', null], ['英語またはフランス語に翻訳', null], ['영어 또는 프랑스어로 번역', null], ['dịch sang tiếng Anh hay tiếng Pháp', null],
    ['अंग्रेज़ी अथवा फ़्रेंच में', null], ['ภาษาอังกฤษหรือภาษาฮีบรู', null], ['ภาษาอังกฤษกับฮีบรู', null],
    ['中英文', null], ['中英文对照', null], ['英日文', null],
    // one target
    ['อังกฤษครับ ช่วยแปลหน่อย', 'en'], ['จีนครับ แปลหน่อย', 'zh-cn'], ['English and French to German', 'de'], ['ke bahasa Inggris', 'en'],
    ['Inggris', 'en'], ['Inglés', 'en'], ['inglés', 'en'], ['巴西葡语', 'pt-br'], ['南非英语', 'en'],
  ]);
});

t('places: lists of them, regions the generator adds, and Czech, Slovak, Croatian and Slovene locatives', () => {
  resolves([
    ['English in the UK and Japan', 'en'], ['Englisch in Großbritannien und Japan', 'en'], ['inglés en el Reino Unido y Japón', 'en'],
    ['English in Japan, Peru and Korea', 'en'], ['Chinese in China and Taiwan', 'zh-cn'], ['Portuguese in Brazil and Portugal', 'pt'],
    ['English in Ireland and Wales', 'en'], ['Spanish (UY)', 'es-us'], ['Spanish (Uruguay)', 'es-us'], ['Peninsular Spanish', 'es-es'],
    ['English in Japan Japanese', 'ja'], ['English in Japan for Japanese speakers', null],
    ['English in Bavaria', 'en'], ['English in Catalonia', 'en'], ['English in Tibet', 'en'], ['English in Hawaii', 'en'], ['Bavarian', 'de'],
    ['bahasa Jawa', null],
    // a locative after "v" or "u" (or "na" in Slovene and for Slovakia) is a place; Polish names the language with the same letters
    ['angličtina v Japonsku', 'en'], ['angličtina v Polsku', 'en'], ['angličtina v Česku', 'en'], ['angličtina na Slovensku', 'en'],
    ['engleski u Japanu', 'en'], ['engleski na Japonskem', 'en'], ['prevedi iz angleščine v japonskem jeziku', 'ja'],
    ['po polsku', 'pl'], ['po japońsku', 'ja'], ['z angielskiego na polsku', 'pl'], ['English do polsku', 'pl'], ['Arabic na estońsku', 'et'],
    ['prevedi na češki', 'cs'], ['s engleskog na češki', 'cs'],
  ]);
});

t('Chinese, Japanese and Thai names of other languages, and old forms of the miners\' languages', () => {
  resolves([
    ['愛爾蘭語', null], ['白俄羅斯語', null], ['古希臘語', null], ['新挪威語', null], ['古法語', null], ['低地德語', null], ['中世英語', null],
    ['古期英語', null], ['古典中国語', null], ['鄂圖曼土耳其語', null], ['牙買加克里奧爾英語', null], ['ภาษาอังกฤษโบราณ', null],
    ['翻譯成愛爾蘭語', null], ['ภาษาอังกฤษและฮิบรู', null],
    ['中文', 'zh-cn'], ['英语', 'en'], ['繁體中文', 'zh-tw'], ['ภาษาอังกฤษ', 'en'], ['ภาษาไทย', 'th'],
  ]);
});

t('punctuation, quotes and overlong input', () => {
  resolves([['French?', 'fr'], ['"German"', 'de'], ['[Spanish]', 'es'], ['«Italian»', 'it'], ['¿Spanish?', 'es'], ['French!', 'fr'],
    ['English.', 'en'], ["'Dutch'", 'nl'], ['(Polish)', 'pl'], ['"덴마크어로"', 'da'], ['「영어로」', 'en'], ['«والسر»', 'de'], ['(والسر)', 'de']]);
  assert.equal(findLanguage('x'.repeat(161)), null);
  assert.equal(findLanguage(`French ${'x'.repeat(200)}`), null);
  assert.equal(findLanguage(' '.repeat(100_000)), null);
});

t('English on one side: one direct call', () => {
  assert.deepEqual(plan(findLanguage('en')!, findLanguage('fr')!).map((s) => s.system), ['en-fr']);
  assert.deepEqual(plan(findLanguage('de')!, findLanguage('en')!).map((s) => s.system), ['de-en']);
  assert.deepEqual(plan(findLanguage('en')!, findLanguage('zh-CN')!).map((s) => s.system), ['en-zh-cn']);
});

t('two non-English languages go through English', () => {
  assert.deepEqual(plan(findLanguage('fr')!, findLanguage('de')!).map((s) => s.system), ['fr-en', 'en-de']);
});

t('same language: nothing to translate', () => {
  assert.equal(plan(findLanguage('fr')!, findLanguage('French')!).length, 0);
});

t('brief is the text up to 80 characters, counting characters not bytes', () => {
  assert.equal(brief('Bonjour'), 'Bonjour');
  const long = '日'.repeat(100);
  assert.equal(Array.from(brief(long)).length, 80);
});

console.log(`\n${passed} passed`);
