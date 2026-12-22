# NVIDIA: specialist vs general model, and a specialist miner

## Translation benchmark (30 Nov 2026)

Same 160 sentences for both models: WMT23 general test set, 40 per pair
(en-de, en-zh, en-ja, en-ru), picked deterministically, scored with sacrebleu
against the professional references. Both models were called on NVIDIA's
hosted API (`integrate.api.nvidia.com`) from the same machine at temperature 0.

| | Riva Translate 4B (`nvidia/riva-translate-4b-instruct-v2`) | Nemotron 3 Ultra 550B (`nvidia/nemotron-3-ultra-550b-a55b`) |
|---|---:|---:|
| chrF, en-de | 64.86 | 68.21 |
| chrF, en-zh | 37.29 | 39.43 |
| chrF, en-ja | 27.76 | 33.02 |
| chrF, en-ru (39 sentences both answered) | 55.40 | 56.46 |
| **mean chrF** | **46.33** | **49.28** |
| median seconds per answer | **0.97** | 4.30 |
| completion tokens per answer | **40** | 242 (incl. hidden reasoning) |

**Result:** the general 550B model translates better on every pair, narrowly
except for Japanese. The 4B specialist reaches about 94% of its chrF, answers
about 4.4 times faster and spends about 6 times fewer tokens. In Japanese it
keeps brand names in Latin script (Balenciaga, Kering) where the references and
the large model use katakana, which explains most of that gap.

So the specialist does not win on quality; it wins on speed and cost per
answer, at a small quality price. That is the trade-off a buyer chooses on.

**Prompt format matters.** Riva Translate takes the language pair as its system
message, in lowercase (`en-zh-cn`). With the casing NVIDIA's language list
uses (`en-zh-CN`, `en-es-US`) it returned unrelated Lithuanian and Czech text in
our test.

Reproduce: `sacrebleu -t wmt23 -l <pair> --echo src > src.<pair>` (and `ref`),
then `python nvidia/bench/mt_bench.py <that dir> 40`. Per-request outputs,
latency and token counts are in [`bench/results/`](bench/results/).

## Where latency is measured

The benchmark's timings were taken from our development machine. From our
servers the same API answers Riva Translate in about 13 seconds instead of
about 0.6 (30 Nov 2026, same key, same request, both servers), so the miner,
which runs on a server, answers in about 14 to 16 seconds. The quality and
token figures do not depend on where the call is made.

## The miner on Telegraph (registration 6234)

Registered on 30 Nov 2026 as a second miner, from its own wallet
(`0x72E01BA23b7403DEE97093F269fF4545C201db63`), so registration 6194 and its
grace period are untouched; the Telegraph team confirmed one operator may run
several miners.

- Transaction: `0x034db79cc61748b55c51eeceeec2be520924eec443759130d806836aef973f02`
  (Ethereum Sepolia, block 12240770), bond 1 test USDC, floor price $0.01.
- YAML: [`telegraph/truvian-nvidia-miner.yaml`](../telegraph/truvian-nvidia-miner.yaml),
  pinned at commit `dab7314` (sha256 `0b93a2dd…bab6`); node id 7676.
- Active at 02:48 UTC, `LANGUAGE_TRANSLATION_GENERAL` routable.
- First paid call through the node, pinned to node 7676: all four fields read
  (`translation`, `target_language`, `source_language`, `brief`), $0.01,
  escrow receipt `0xa8f7ea0b60165867c9ea2e04d801d2a0e06019a94269a62af44ed92bc59aeeb5`,
  21.5 s end to end.
- Code: [`src/nvidia/`](../src/nvidia/), tests `npx tsx src/scripts/test-nvidia.ts`.

## Naming the language

The three translation miners (this one, Hunyuan 6266 and Seed 6267, which run the
same code) read `target_language` and `source_language` with one matcher,
[`src/nvidia/languages.ts`](../src/nvidia/languages.ts). It was widened on
22 Dec 2026, after requests that named the target language in another language
were refused. It accepts each of the 37 languages:

- in English, in the language itself, or by code or tag: `fr`, `fra`,
  `zh-Hant-TW`, `es_419`, `cmn-Hans`;
- as 43 other languages name it: "Inggris", "inglés", "Englisch", "英語",
  "영어", "İngilizce", "tiếng Anh", "ภาษาอังกฤษ". There are about 7,100 names:
  Unicode CLDR 48's, plus common forms CLDR leaves out ("auf Englisch", "po
  angielsku", "Amerikan İngilizcesi", "بالانجليزي", "美式英语",
  "englanninkielinen", "英訳"), each checked in review
  ([`names/additions.json`](../src/nvidia/names/additions.json),
  [`names/review.json`](../src/nvidia/names/review.json));
- by code or tag, also with extensions, as a POSIX locale or an
  Accept-Language list (the entry with the highest weight):
  `en-US-u-ca-gregory`, `en_US.UTF-8`, `fr-FR,fr;q=0.9,en;q=0.8`;
- inside a phrase or a sentence: "into French", "en français", "bahasa
  Inggris", "Traduire ce texte en italien", "英語に翻訳", "改成英文",
  "用英文回答", "แปลเป็นภาษาอังกฤษหน่อยค่ะ", "İngilizceye", after a label
  ("Zielsprache: de", "语言：en", "locale: fr", "fr version") or with "please"
  or "thanks" in another language ("fr svp", "es por favor", "de bitte und
  danke", "th ครับ"). When two languages are named, the one
  after a word like "to" is the target ("English to French", "inglés al
  español", "英語から日本語へ", "从英语翻译成法语", "英译汉", "English → French"),
  and one after a word like "from" is the source ("translate to French from
  English", "İngilizceden"). Dutch "en" and Czech, Slovak, Polish, Croatian
  and Slovene "a" or "in" mean "and" between names written in those languages,
  so "Engels en Duits" names two;
- with a region or script that picks the variety: "Chinese (Hong Kong)",
  "繁體中文" and `zh-Hant` are Traditional Chinese, "Spanish (Mexico)",
  "español rioplatense" and `es-MX` Latin American Spanish, "Spanish (ES)"
  Spain's, "português do Brasil" Brazilian Portuguese, "European Portuguese"
  Portugal's. Two varieties named at once ("Brazilian and European
  Portuguese", "Simplified and Traditional Chinese") give the plain language.
  A place after "in" is where the language is spoken ("English in Japan",
  "anglais au Japon"), and so is each place of a list there ("English in the
  UK and Japan", "Englisch in Großbritannien und Japan"). A Czech, Slovak,
  Croatian or Slovene place after "v" or "u" is one too ("angličtina v
  Japonsku", "engleski u Japanu"), though Polish "po japońsku" is Japanese. A
  place with a language in brackets is that language ("Canada (fr)").

A code that is also a word counts only where a code would stand: alone, after
a label, after a word like "to" at the end of its phrase ("translate to de"),
or before a particle ("enに翻訳"). The articles in "naar de originele taal" and
"en el idioma original" are not German or Greek, and "it" in "translate it" is
not Italian.

It refuses, with the reason, a language the miners do not translate, even one
whose name contains one of theirs ("Hebrew", "Malay", "Cantonese", "Ancient
Greek", "Norwegian Nynorsk", "Ottoman Turkish", "古英语"), one named apart from
one of theirs ("English to Hebrew", "English and Hebrew", "anglais en
hébreu"), and another language with a place in brackets that spells one of
theirs somewhere ("Tibetan (China)": "China" is Chinese in Indonesian). It also
refuses a request that leaves the target open: a list of targets ("English or
French", "into English or into French", "영어나 프랑스어", "中英文"), only names
it excludes ("not English", "anything but English", "do not translate into
English", "sans anglais", "İngilizce hariç", "英語以外"), or another of its
languages in brackets ("English (Russian)"). Of a name excluded and one asked
for, the one asked for is the target ("not English but French", "영어 말고
프랑스어로"). Regional varieties are accepted as the
standard language they are written in: Arabic dialects such as Egyptian Arabic
as Arabic, Swiss German, Bavarian and Kölsch as German, Flemish as Dutch, Cajun
French and Québécois as French, Jutish as Danish, Fiji Hindi as Hindi.

The descriptors take the language as free text, so this needed no new
registration. The names file is generated: change `src/nvidia/names/` and run
`npm run build:language-names` (with `-- --check` it fails when the file is out
of date). Tests: `npm run test:nvidia`.
