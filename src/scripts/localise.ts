/**
 * Localise the accepted Aave campaign and a product listing for three markets
 * (ByteDance use cases #36 and #35).
 *
 *   npx tsx src/scripts/localise.ts [campaigns/<accepted run>]
 *
 * 1. Research (#35): buys the product's facts from Telegraph: Aave v3, Compound
 *    v3 and Spark USDC supply rates (competitor pricing) and what 1,000 USD is
 *    in EUR, JPY and BRL (local market). $0.01 an answer from Truvian's escrow.
 * 2. Listing: Seed 2.0 Lite writes an English product listing from those facts
 *    only; the campaign agent's copy check refuses invented numbers, false
 *    competitor comparisons, a missing disclosure or a forbidden promise.
 * 3. Translate: each accepted ad and the listing go to Telegraph's
 *    LANGUAGE_TRANSLATION_GENERAL for Spanish (Spain), Japanese and Portuguese
 *    (Brazil); the receipt and the miner that answered are recorded.
 * 4. Verify: numbers, names, disclosure and forbidden promises in the local
 *    language; Seed back-translates without the source; Seed's own translation
 *    is compared with Telegraph's. A failed text is re-translated once by a
 *    different Telegraph miner (pinned).
 * 5. Images: Seedream renders each localised asset, Seed vision reads its text
 *    back and the same rules apply; a failed image is regenerated once.
 *
 * Output: campaigns/localised/<time>/report.json (with its sha256) and the images.
 * No ad is placed anywhere; Aave did not commission any of this.
 */
import 'dotenv/config';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { askPinnedIntent, askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';
import { memoDigest } from '../shield/memo.js';
import { AAVE_BRIEF, checkCopy, factFrom, numbersIn, type Brief, type Fact } from '../shield/commerce/adCampaign.js';
import {
  BACK_SYSTEM, byteLength, FALLBACK_CORRECTION_MINER, fieldsMatch, SPLIT_SYSTEM, checkBackTranslation, checkLocalImage, checkLocalised, formatLocal, fxLine, fxPer1000, JUDGE_SYSTEM, MARKETS, MAX_SOURCE_BYTES,
  metricsFor, SEED_TRANSLATE_SYSTEM, sourceNumbers, splitFields, type LocalisedAsset, type LocaliseReport, type Market, type StatedFact, type TelegraphEvidence,
} from '../shield/commerce/localise.js';

const ARK = (process.env.ARK_BASE_URL ?? 'https://ark.ap-southeast.bytepluses.com/api/v3').replace(/\/+$/, '');
const TEXT_MODEL = process.env.ARK_MODEL?.trim() || 'seed-2-0-lite-260428';
const IMAGE_MODEL = process.env.ARK_IMAGE_MODEL?.trim() || 'dola-seedream-5-0-flash-260915';
const IMAGE_USD = 0.018;
const key = process.env.ARK_API_KEY?.trim() ?? '';
if (!key) throw new Error('ARK_API_KEY is not set');
const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };

const campaignDir = resolve(process.argv[2] ?? 'campaigns/2026-11-30T13-57-49-938Z');
const startedAt = new Date().toISOString();
const dir = resolve(process.env.LOCALISE_DIR ?? 'campaigns/localised', startedAt.replace(/[:.]/g, '-'));
mkdirSync(dir, { recursive: true });
const models = { text: TEXT_MODEL, image: IMAGE_MODEL, calls: 0, tokens: 0, images: 0 };
const answers: TypedAnswer[] = [];

// At most two Telegraph asks in flight (the escrow is shared)
let inFlight = 0;
const waiting: Array<() => void> = [];
async function telegraph<T extends TypedAnswer>(fn: () => Promise<T>): Promise<T> {
  if (inFlight >= 2) await new Promise<void>((r) => waiting.push(r));
  inFlight++;
  try { const a = await fn(); answers.push(a); return a; } finally { inFlight--; waiting.shift()?.(); }
}

async function chat(messages: unknown[], maxTokens: number, temperature = 0.2): Promise<string> {
  const r = await fetch(`${ARK}/chat/completions`, { method: 'POST', headers, body: JSON.stringify({ model: TEXT_MODEL, max_tokens: maxTokens, temperature, thinking: { type: 'disabled' }, messages }), signal: AbortSignal.timeout(120_000) });
  const j = (await r.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: string } }>; usage?: { total_tokens?: number }; error?: { message?: string } };
  if (!r.ok) throw new Error(`ModelArk ${TEXT_MODEL}: HTTP ${r.status} ${j.error?.message ?? ''}`);
  models.calls += 1; models.tokens += j.usage?.total_tokens ?? 0;
  return String(j.choices?.[0]?.message?.content ?? '').trim();
}

async function image(prompt: string): Promise<Buffer> {
  const r = await fetch(`${ARK}/images/generations`, { method: 'POST', headers, body: JSON.stringify({ model: IMAGE_MODEL, prompt, size: '1024x1024', response_format: 'url', watermark: false }), signal: AbortSignal.timeout(120_000) });
  const j = (await r.json().catch(() => ({}))) as { data?: Array<{ url?: string }>; error?: { message?: string } };
  if (!r.ok || !j.data?.[0]?.url) throw new Error(`Seedream ${IMAGE_MODEL}: HTTP ${r.status} ${j.error?.message ?? 'no image'}`);
  models.images += 1;
  return Buffer.from(await (await fetch(j.data[0].url, { signal: AbortSignal.timeout(60_000) })).arrayBuffer());
}

const json = (text: string): Record<string, unknown> | null => {
  const m = text.match(/\{[\s\S]*\}/);
  try { return m ? (JSON.parse(m[0]) as Record<string, unknown>) : null; } catch { return null; }
};

const evidenceOf = (a: TypedAnswer, pinned: string | null): TelegraphEvidence => ({
  minerId: a.minerId ?? null, minerName: a.minerName ?? null, receipt: a.receipt?.hash ?? null,
  signal: a.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${a.signalHash}` : null,
  costUsd: a.costUsd ?? null, latencyMs: a.latencyMs ?? null, pinned, error: a.ok ? null : (a.error ?? 'no answer').slice(0, 300),
});

// ---------------------------------------------------------------------------
// 0. The accepted campaign
// ---------------------------------------------------------------------------
const campaign = JSON.parse(readFileSync(join(campaignDir, 'report.json'), 'utf8')) as { report: { research: Fact[]; ads: Array<{ format: string; headline: string; body: string; cta: string; accepted: boolean }> }; sha256: string };
const campaignFacts = campaign.report.research;
const acceptedAds = campaign.report.ads.map((a, i) => ({ ...a, n: i + 1 })).filter((a) => a.accepted);
console.error(`campaign ${campaignDir}: ${acceptedAds.length} accepted ad(s)`);

// ---------------------------------------------------------------------------
// 1. Research for the listing (#35)
// ---------------------------------------------------------------------------
const yieldSpecs = AAVE_BRIEF.research.filter((s) => s.unit === 'pct');
const fxSpecs = MARKETS.map((m) => ({ key: `fx-usd-${m.currency.toLowerCase()}`, currency: m.currency, params: { from_currency: 'USD', to_currency: m.currency, amount: 1000 } }));
const yieldAnswers = await Promise.all(yieldSpecs.map((s) => telegraph(() => askTypedIntent(s.intent, s.params, s.label))));
const fxAnswers = await Promise.all(fxSpecs.map((s) => telegraph(() => askTypedIntent('CURRENCY_EXCHANGE_CONVERT', s.params, `1000 USD in ${s.currency}`))));
const listingFacts: Fact[] = yieldSpecs.map((s, i) => factFrom(s, yieldAnswers[i]!.ok ? yieldAnswers[i]!.fields : null, { ...evidenceOf(yieldAnswers[i]!, null) }));
const fx = fxSpecs.map((s, i) => {
  const a = fxAnswers[i]!;
  const r = a.ok ? fxPer1000(s.currency, a.fields?.converted_amount) : { value: null, note: a.error ?? 'no answer' };
  return { key: s.key, currency: s.currency, per1000: r.value, note: r.note, answered: a.fields?.converted_amount ?? null, evidence: evidenceOf(a, null) };
});
for (const f of listingFacts) console.error(`  research ${f.key}: ${f.display ?? 'none'} ${f.note ?? ''} (${f.evidence.minerName ?? f.evidence.error})`);
for (const f of fx) console.error(`  research ${f.key}: ${f.per1000 ?? 'none'} ${f.note ?? ''} (${f.evidence.minerName ?? f.evidence.error})`);

// ---------------------------------------------------------------------------
// 2. The English listing master, from those facts only
// ---------------------------------------------------------------------------
const LISTING_BRIEF: Brief = { ...AAVE_BRIEF, research: yieldSpecs, ads: 1 };
const LISTING_SYSTEM = `You write a short product listing for a crypto app's catalogue from researched facts.
Use only the facts given and copy every number exactly as written (for example "3.04%"). Name the competitors' rates if you mention them; never say the product pays more than a competitor that pays more. Never promise returns or safety ("guaranteed", "risk-free", "no risk", "fixed rate", "always").
The body must contain the words "Rates are variable." The title, body and cta together must stay under 230 characters.
Answer with JSON only: {"headline":"<the listing title, at most 70 characters>","body":"<at most 150 characters>","cta":"<2 to 3 words>"}`;
let listing: { headline: string; body: string; cta: string } | null = null;
const listingDrafts: unknown[] = [];
let listingProblems: string[] = [];
if (listingFacts.find((f) => f.key === 'aave-usdc-apy')?.value) {
  for (let i = 0; i < 2 && !listing; i++) {
    const facts = listingFacts.filter((f) => f.display).map((f) => `- ${f.label}: ${f.display}`).join('\n');
    const j = json(await chat([{ role: 'system', content: LISTING_SYSTEM }, { role: 'user', content: `Product: ${AAVE_BRIEF.product}\nBrand: Aave\nFacts:\n${facts}${listingProblems.length ? `\nYour last draft was refused: ${listingProblems.join('; ')}. Fix exactly these problems.` : ''}` }], 400, 0.4));
    const d = { headline: String(j?.headline ?? ''), body: String(j?.body ?? ''), cta: String(j?.cta ?? '') };
    const check = checkCopy(d, LISTING_BRIEF, listingFacts);
    const bytes = byteLength(`${d.headline}\n${d.body}\n${d.cta}`);
    listingProblems = [...check.problems, ...(bytes > MAX_SOURCE_BYTES ? [`title, body and cta are ${bytes} bytes; Telegraph's translation request takes ${MAX_SOURCE_BYTES}`] : [])];
    listingDrafts.push({ ...d, problems: listingProblems });
    if (listingProblems.length === 0) listing = d;
  }
}
console.error(`  listing master: ${listing ? `"${listing.headline}"` : `not accepted (${listingProblems.join('; ') || 'no Aave rate researched'})`}`);

// ---------------------------------------------------------------------------
// 3-4. Translate through Telegraph and verify
// ---------------------------------------------------------------------------
interface Source { id: string; kind: 'ad' | 'listing'; text: string; facts: Fact[] }
const sources: Source[] = [
  ...acceptedAds.map((a) => ({ id: `ad-${a.n}`, kind: 'ad' as const, text: `${a.headline}\n${a.body}\n${a.cta}`, facts: campaignFacts })),
  ...(listing ? [{ id: 'listing', kind: 'listing' as const, text: `${listing.headline}\n${listing.body}\n${listing.cta}`, facts: listingFacts }] : []),
];
const NAMES = ['Aave', 'USDC', 'Ethereum', 'Compound', 'Spark'];

/** The figures a text states, tied to the facts they were copied from. */
function statedFrom(text: string, facts: Fact[]): StatedFact[] {
  const out: StatedFact[] = [];
  for (const n of numbersIn(text)) {
    const f = facts.find((x) => x.display && numbersIn(x.display).some((m) => Math.abs(m - n) < 1e-9));
    if (f && !out.some((o) => o.key === f.key)) out.push({ key: f.key, stated: n, tolerance: { kind: 'pct', value: 0.25 } });
  }
  return out;
}

async function localiseOne(src: Source, m: Market): Promise<LocalisedAsset> {
  const asset: LocalisedAsset = { id: `${src.id}-${m.code}`, kind: src.kind, market: m.code, source: src.text, attempts: [], final: null, fields: null, seedTranslation: null, comparison: null, stated: statedFrom(src.text, src.facts), image: null, corrected: false, accepted: false };
  const fxFact = fx.find((f) => f.currency === m.currency);
  const fxAdd = src.kind === 'listing' && fxFact?.per1000 ? fxLine(m, fxFact.per1000) : null;
  const params = { text: src.text, target_language: m.language };
  let pinned: string | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const a = await telegraph(() => (pinned ? askPinnedIntent(pinned, 'LANGUAGE_TRANSLATION_GENERAL', params) : askTypedIntent('LANGUAGE_TRANSLATION_GENERAL', params, `Translate into ${m.language}`)));
    const translation = a.ok && typeof a.fields?.translation === 'string' ? (a.fields.translation as string).trim() : null;
    const check = translation ? checkLocalised(src.text, translation, m, NAMES) : { pass: false, problems: [a.error ?? 'no translation field in the answer'] };
    let backTranslation: string | null = null;
    let backCheck = null;
    let meaning = null;
    if (translation) {
      backTranslation = await chat([{ role: 'system', content: BACK_SYSTEM }, { role: 'user', content: translation }], 400);
      backCheck = checkBackTranslation(src.text, backTranslation);
    }
    asset.attempts.push({ translation, evidence: evidenceOf(a, pinned), check, backTranslation, backCheck, meaning });
    const row = asset.attempts[asset.attempts.length - 1]!;
    if (translation) {
      asset.seedTranslation = await chat([{ role: 'system', content: SEED_TRANSLATE_SYSTEM(m.language) }, { role: 'user', content: src.text }], 400);
      const j = json(await chat([{ role: 'system', content: JUDGE_SYSTEM }, { role: 'user', content: `English source:\n${src.text}\n\nBack-translation:\n${backTranslation}\n\nLocalised (${m.language}, translation provider):\n${translation}\n\nSecond translation (${m.language}, another model):\n${asset.seedTranslation}` }], 500, 0));
      const score = Number(j?.meaningScore);
      row.meaning = { score: Number.isFinite(score) ? score : null, issues: Array.isArray(j?.meaningIssues) ? (j!.meaningIssues as unknown[]).map(String) : [] };
      asset.comparison = { agree: typeof j?.agree === 'boolean' ? j.agree : null, disagreements: Array.isArray(j?.disagreements) ? (j!.disagreements as unknown[]).map(String) : [] };
      if (row.meaning.score !== null && row.meaning.score < 4) row.check = { pass: false, problems: [...row.check.problems, `the back-translation scores ${row.meaning.score} of 5 for meaning: ${row.meaning.issues.join('; ')}`] };
    }
    const pass = row.check.pass && (row.backCheck?.pass ?? false);
    console.error(`  ${asset.id} try ${attempt + 1} via ${row.evidence.minerName ?? row.evidence.minerId ?? 'none'}${pinned ? ` (pinned ${pinned})` : ''}: ${pass ? 'PASS' : `FAIL ${[...row.check.problems, ...(row.backCheck?.problems ?? [])].join('; ')}`}`);
    if (pass) {
      asset.final = fxAdd ? `${translation}\n${fxAdd.text}` : translation;
      const lines = splitFields(translation!);
      if (!lines.merged) asset.fields = { headline: lines.headline, body: lines.body, cta: lines.cta, how: 'line breaks kept' };
      else {
        // The translation came back as one line: Seed splits it into the source's fields, and the split must be the translation word for word
        const [h, ...rest] = src.text.split('\n');
        const j = json(await chat([{ role: 'system', content: SPLIT_SYSTEM }, { role: 'user', content: `Headline: ${h}\nBody: ${rest.slice(0, -1).join(' ')}\nCall to action: ${rest.at(-1)}\n\nTranslation (${m.language}): ${translation}` }], 500, 0));
        const f = { headline: String(j?.headline ?? ''), body: String(j?.body ?? ''), cta: String(j?.cta ?? '') };
        asset.fields = fieldsMatch(translation!, f) ? { ...f, how: 'split by Seed, verified word for word' } : { headline: '', body: translation!, cta: '', how: 'not recovered' };
      }
      if (fxAdd && fxFact) asset.stated.push({ key: fxFact.key, stated: fxFact.per1000!, tolerance: { kind: 'rel', value: 0.02 } });
      break;
    }
    if (a.refused && !translation && /balance|escrow|insufficient|rate limit/i.test(a.error ?? '')) break;
    // One correction: a different translation miner, pinned
    asset.corrected = true;
    pinned = a.minerId && a.minerId === m.correctionMiner ? FALLBACK_CORRECTION_MINER : m.correctionMiner;
  }
  return asset;
}

const jobs = sources.flatMap((s) => MARKETS.map((m) => ({ s, m })));
const assets: LocalisedAsset[] = new Array(jobs.length);
let next = 0;
await Promise.all([0, 1].map(async () => { while (next < jobs.length) { const i = next++; const { s, m } = jobs[i]!; assets[i] = await localiseOne(s, m); } }));

// ---------------------------------------------------------------------------
// 5. Localised images, read back and checked
// ---------------------------------------------------------------------------
async function renderOne(asset: LocalisedAsset): Promise<void> {
  if (!asset.final) return;
  const m = MARKETS.find((x) => x.code === asset.market)!;
  const src = sources.find((s) => asset.id.startsWith(`${s.id}-`))!;
  // The rate as the ads state it (the fact's display, "3.04"), not its raw answer (3.03948)
  const rate = numbersIn(src.facts.find((f) => f.key === 'aave-usdc-apy')!.display!)[0]!;
  const rateText = `${formatLocal(rate, 2, m)}%`;
  const headline = asset.fields?.how !== 'not recovered' ? asset.fields?.headline ?? '' : '';
  const allowed = [...sourceNumbers(src.text), ...(asset.stated.filter((s) => s.key.startsWith('fx-')).map((s) => s.stated))];
  asset.image = { attempts: [], accepted: false };
  const prompts = [
    `A clean, brand-safe ${src.kind === 'ad' ? 'social media ad' : 'app store product card'} for Aave v3 USDC deposits, for ${m.country}. Calm blue and white palette, a stylised USDC coin and a phone showing a savings screen. The only text in the image: the name "Aave" and "${rateText}"${headline ? `, and this ${m.language} headline exactly: "${headline}"` : ''}. No other words or numbers.`,
    `A clean, brand-safe minimalist card for Aave v3 USDC deposits. Calm blue and white palette, a stylised USDC coin. The image shows exactly two pieces of text, large and legible: "Aave" and "${rateText}". No other text, words or numbers anywhere.`,
  ];
  for (const [i, prompt] of prompts.entries()) {
    const row: NonNullable<LocalisedAsset['image']>['attempts'][number] = { file: null, prompt, textShown: null, check: null, error: null };
    asset.image.attempts.push(row);
    try {
      const bytes = await image(prompt);
      row.file = `${asset.id}${i ? `-retry` : ''}.jpg`;
      writeFileSync(join(dir, row.file), bytes);
      row.textShown = await chat([{ role: 'user', content: [
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${bytes.toString('base64')}` } },
        { type: 'text', text: 'Transcribe every piece of text visible in this image exactly as written, in its own script, one item per line. If there is no text, answer NONE.' },
      ] }], 300, 0);
      row.check = checkLocalImage(row.textShown, m, 'Aave', [rate], allowed, NAMES);
    } catch (err) {
      row.error = err instanceof Error ? err.message : String(err);
    }
    console.error(`  ${asset.id} image ${i + 1}: ${row.file ?? row.error} ${row.check ? (row.check.pass ? 'PASS' : `FAIL ${row.check.problems.join('; ')}`) : ''}`);
    if (row.check?.pass) { asset.image.accepted = true; break; }
  }
}
const toRender = assets.filter((a) => a.final);
let ri = 0;
await Promise.all([0, 1, 2].map(async () => { while (ri < toRender.length) await renderOne(toRender[ri++]!); }));
for (const a of assets) a.accepted = a.final !== null && a.image?.accepted === true;

// ---------------------------------------------------------------------------
// The record
// ---------------------------------------------------------------------------
const telegraphUsd = answers.reduce((t, a) => t + (a.costUsd ?? 0), 0);
const report: LocaliseReport = {
  version: 'truvian-localise/1', startedAt, finishedAt: new Date().toISOString(),
  note: 'Localised from the accepted Aave campaign (Truvian\'s own example: Aave did not commission it). No ad or listing was placed anywhere. The "Rates are variable" disclosure in each language is Truvian\'s own rule, not a sourced legal requirement.',
  sourceCampaign: `${campaignDir.split('/').slice(-2).join('/')} (sha256 ${campaign.sha256})`,
  markets: MARKETS.map((m) => ({ code: m.code, country: m.country, language: m.language })),
  research: [...listingFacts, ...fx],
  listingMaster: { accepted: listing, drafts: listingDrafts },
  assets,
  models,
  metrics: metricsFor(assets, { telegraphUsd, telegraphAsks: answers.length, images: models.images, imageUsd: IMAGE_USD, seedTokens: models.tokens }),
};
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report, sha256: memoDigest(report) }, null, 2));
const mt = report.metrics;
console.error(`localise: ${mt.accepted}/${mt.assets} assets accepted, ${mt.corrected} corrected (rate ${mt.correctionRate}), numbers kept ${mt.factualAccuracy.numbersKept}/${mt.factualAccuracy.numbersChecked}, meaning ${mt.meanMeaningScore}, ${mt.telegraphVsSeedDisagreements} Telegraph/Seed disagreement(s); Telegraph $${mt.cost.telegraphUsd} over ${mt.cost.telegraphAsks} asks, ${models.images} image(s) ~$${mt.cost.imageUsdEstimate}, ${models.calls} Seed call(s) ${models.tokens} tokens; per usable asset $${mt.cost.perUsableAssetUsd} -> ${dir}`);
