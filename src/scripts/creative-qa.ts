/**
 * Independent creative quality assurance (ByteDance use case #05).
 *
 *   npx tsx src/scripts/creative-qa.ts                 run: generate, check, correct, report
 *   npx tsx src/scripts/creative-qa.ts score <run dir> measure the run against <run dir>/labels.json
 *
 * Run:
 * 1. Facts: buys the facts the example briefs' copy depends on from Telegraph
 *    (Truvian's escrow, $0.01 an answer): the Base transfer fee, Aave v3 and
 *    Compound v3 USDC supply rates, and the ETH price. The ETH price is checked
 *    against a Uniswap pool and the Base gas price against Base's RPC.
 * 2. Generate: Seedream (ARK_IMAGE_MODEL, the ad campaign agent's model)
 *    renders each asset of each brief from the brief alone.
 * 3. Read: Seed 2.0 Lite vision (ARK_MODEL) transcribes the text, answers the
 *    brief's multiple-choice questions about the product, and compares each
 *    image with the set's reference image; ffmpeg decodes the pixels for the
 *    colour shares. The rules in creativeQa.ts decide.
 * 4. Correct: a refused image is regenerated with the named problems as
 *    instructions (and the reference image as input for product or continuity
 *    problems), at most twice; what cannot be fixed by regenerating, or is
 *    still refused, goes to a person.
 *
 * Output: creative/qa/<time>/ with every image (<asset>-try<n>.jpg) and
 * report.json, signed like a memo. CREATIVE_QA_MAX_IMAGES caps the images
 * (default 36); CREATIVE_QA_ONLY and CREATIVE_QA_ASSETS narrow a trial run.
 * The briefs are examples with invented brands.
 */
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPublicClient, formatGwei, http } from 'viem';
import { base } from 'viem/chains';
import { askPinnedIntent, askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';
import { memoDigest, signAnyMemo } from '../shield/memo.js';
import { createChainChecker } from '../monad/chainCheck.js';
import { FACTS } from '../shield/commerce/creativeWatch.js';
import {
  CHECKS, canBeReference, colourCoverage, comparePrompt, correctedPrompt, decide, describePrompt, displayFact, EXAMPLE_BRIEFS, fillHeadline, generationPrompt, judge, labelledMetrics,
  parseComparison, parseProduct, parseTranscription, pct, PRICES, runMetrics, SIZES, TRANSCRIBE_PROMPT, usd, wantsReference, yieldPercent,
  type AssetSpec, type ContinuityReading, type HandLabel, type QaAsset, type QaAttempt, type QaBrief, type QaFact, type QaReport, type Reading,
} from '../shield/commerce/creativeQa.js';

if (process.argv[2] === 'score') {
  score(resolve(process.argv[3] ?? ''));
  process.exit(0);
}

const ARK = (process.env.ARK_BASE_URL ?? 'https://ark.ap-southeast.bytepluses.com/api/v3').replace(/\/+$/, '');
const VISION_MODEL = process.env.ARK_MODEL?.trim() || 'seed-2-0-lite-260428';
const IMAGE_MODEL = process.env.ARK_IMAGE_MODEL?.trim() || 'dola-seedream-5-0-flash-260915';
const MAX_IMAGES = Math.max(1, Number(process.env.CREATIVE_QA_MAX_IMAGES) || 36);
const MAX_RETRIES = 2;
const key = process.env.ARK_API_KEY?.trim() ?? '';
if (!key) throw new Error('ARK_API_KEY is not set');
const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };

const startedAt = new Date().toISOString();
const dir = resolve(process.env.CREATIVE_QA_DIR ?? 'creative/qa', startedAt.replace(/[:.]/g, '-'));
mkdirSync(dir, { recursive: true });
// CREATIVE_QA_ONLY (brief ids, comma list) and CREATIVE_QA_ASSETS (assets per brief) narrow a trial run
const only = (process.env.CREATIVE_QA_ONLY ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const perBrief = Math.max(1, Number(process.env.CREATIVE_QA_ASSETS) || 99);
const BRIEFS: QaBrief[] = EXAMPLE_BRIEFS.filter((b) => !only.length || only.includes(b.id)).map((b) => ({ ...b, assets: b.assets.slice(0, perBrief) }));
const models: QaReport['models'] = { image: IMAGE_MODEL, vision: VISION_MODEL, calls: 0, promptTokens: 0, completionTokens: 0, images: 0, imageErrors: 0 };

// At most four ModelArk calls in flight
let inFlight = 0;
const waiting: Array<() => void> = [];
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (inFlight >= 4) await new Promise<void>((r) => waiting.push(r));
  inFlight++;
  try { return await fn(); } finally { inFlight--; waiting.shift()?.(); }
}

const mime = (b: Buffer) => (b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : 'image/jpeg');
const dataUri = (b: Buffer) => `data:${mime(b)};base64,${b.toString('base64')}`;

async function vision(images: Buffer[], prompt: string, maxTokens: number): Promise<string> {
  return limited(async () => {
    const r = await fetch(`${ARK}/chat/completions`, {
      method: 'POST', headers, signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({ model: VISION_MODEL, max_tokens: maxTokens, temperature: 0, thinking: { type: 'disabled' }, messages: [{ role: 'user', content: [...images.map((b) => ({ type: 'image_url', image_url: { url: dataUri(b) } })), { type: 'text', text: prompt }] }] }),
    });
    const j = (await r.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string } };
    if (!r.ok) throw new Error(`ModelArk ${VISION_MODEL}: HTTP ${r.status} ${j.error?.message ?? ''}`.trim());
    models.calls += 1; models.promptTokens += j.usage?.prompt_tokens ?? 0; models.completionTokens += j.usage?.completion_tokens ?? 0;
    return String(j.choices?.[0]?.message?.content ?? '');
  });
}

/** A vision answer read by `parse`, asked a second time if the first answer cannot be read. */
async function read<T>(images: Buffer[], prompt: string, maxTokens: number, parse: (raw: string) => T | null): Promise<T | null> {
  for (let i = 0; i < 2; i++) {
    const v = parse(await vision(images, prompt, maxTokens));
    if (v !== null) return v;
  }
  return null;
}

async function generate(prompt: string, size: string, reference: Buffer | null): Promise<Buffer> {
  return limited(async () => {
    const body: Record<string, unknown> = { model: IMAGE_MODEL, prompt, size, response_format: 'url', watermark: false };
    if (reference) body.image = dataUri(reference);
    const r = await fetch(`${ARK}/images/generations`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) });
    const j = (await r.json().catch(() => ({}))) as { data?: Array<{ url?: string }>; error?: { message?: string } };
    if (!r.ok || !j.data?.[0]?.url) { models.imageErrors += 1; throw new Error(`Seedream ${IMAGE_MODEL}: HTTP ${r.status} ${j.error?.message ?? 'no image'}`); }
    models.images += 1;
    return Buffer.from(await (await fetch(j.data[0].url, { signal: AbortSignal.timeout(60_000) })).arrayBuffer());
  });
}

/** The image's pixels, decoded by ffmpeg to 128 x 128 RGB (area resampling). */
function pixels(file: string): Uint8Array {
  return new Uint8Array(execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=128:128:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 22 }));
}

// 1. Facts
const neededKeys = [...new Set(BRIEFS.flatMap((b) => b.facts))];
const specs = FACTS.filter((f) => neededKeys.includes(f.key) || (f.key === 'base-gas-gwei' && neededKeys.includes('base-transfer-usd')));
const askKey = (i: string, p: Record<string, unknown>) => `${i} ${JSON.stringify(p)}`;
const distinct = [...new Map(specs.map((f) => [askKey(f.intent, f.params), f])).values()];
// CREATIVE_QA_FACTS_FROM=<report.json>: reuse the usable facts an earlier run bought (with their receipts);
// CREATIVE_QA_PIN=<fact>=<registration id>,...: ask a missing fact of that miner alone (askPinnedIntent, the do-not-ask list applies)
const reused = new Map<string, QaFact>();
if (process.env.CREATIVE_QA_FACTS_FROM) {
  const { report: earlier } = JSON.parse(readFileSync(resolve(process.env.CREATIVE_QA_FACTS_FROM), 'utf8')) as { report: QaReport };
  for (const f of earlier.facts) if (f.value !== null && neededKeys.includes(f.key)) reused.set(f.key, { ...f, note: [f.note, `bought by the run of ${earlier.startedAt} and reused`].filter(Boolean).join('; ') });
}
const pins = new Map((process.env.CREATIVE_QA_PIN ?? '').split(',').map((x) => x.split('=').map((y) => y.trim())).filter((x): x is [string, string] => x.length === 2 && !!x[0] && !!x[1]));
const toBuy = distinct.filter((f) => !specs.filter((s) => askKey(s.intent, s.params) === askKey(f.intent, f.params) && neededKeys.includes(s.key)).every((s) => reused.has(s.key)));
const answers = await Promise.all(toBuy.map((f) => (pins.get(f.key) ? askPinnedIntent(pins.get(f.key)!, f.intent, f.params) : askTypedIntent(f.intent, f.params, f.question))));
console.error(`bought ${toBuy.length} fact answer(s) from Telegraph, reused ${reused.size}`);
const answerFor = new Map(toBuy.map((f, i) => [askKey(f.intent, f.params), answers[i]!]));
const ethCheck = createChainChecker();
let baseGasGwei: string | null = null;
try { baseGasGwei = formatGwei(await createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL ?? 'https://mainnet.base.org') }).getGasPrice()); } catch { baseGasGwei = null; }

const evidence = (a: TypedAnswer | undefined): QaFact['evidence'] => ({
  minerId: a?.minerId ?? null, minerName: a?.minerName ?? null, receipt: a?.receipt?.hash ?? null,
  signal: a?.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${a.signalHash}` : null,
  costMicroUsd: a?.receipt ? Math.round(a.receipt.amountUsd * 1e6) : a?.costUsd !== undefined ? Math.round(a.costUsd * 1e6) : null,
  error: a && !a.ok ? (a.error ?? 'no answer').slice(0, 200) : null,
});

const facts: QaFact[] = [];
for (const s of specs.filter((f) => neededKeys.includes(f.key))) {
  if (reused.has(s.key)) { facts.push(reused.get(s.key)!); continue; }
  const a = answerFor.get(askKey(s.intent, s.params));
  const raw = a?.ok ? a.fields?.[s.field] : undefined;
  const rawText = typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '') ? String(raw).trim() : null;
  const unit = s.unit === 'pct' ? 'pct' : 'usd';
  let value: string | null = rawText;
  let note: string | null = rawText === null ? 'no usable answer' : null;
  if (rawText !== null && unit === 'pct') { const y = yieldPercent(rawText); value = y?.pct ?? null; note = y ? y.note : `unusable value ${rawText}`; }
  let display = value === null ? null : displayFact(unit, value);
  if (value !== null && display === null) { note = `unusable value ${value}`; value = null; }
  let check: QaFact['check'] = { status: 'unchecked', note: 'no chain read for this fact' };
  if (value !== null && s.key === 'eth-usd') {
    const c = await ethCheck({ method: 'univ3-usdc-weth-price', pool: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640', tolerancePct: 1 }, Number(value), a?.fields ?? null);
    check = { status: c.status, note: `Uniswap v3 USDC/WETH 0.05% pool on Ethereum: ${c.note}` };
  }
  if (value !== null && s.key === 'base-transfer-usd') {
    // The fee is the answer's gas price times a transfer's gas; the gas price must be within a factor of 3 of eth_gasPrice on Base now
    const g = a?.fields?.gas_price_gwei;
    const answeredGwei = typeof g === 'number' || typeof g === 'string' ? Number(g) : NaN;
    if (baseGasGwei === null || !Number.isFinite(answeredGwei)) check = { status: 'unchecked', note: baseGasGwei === null ? 'Base RPC did not answer' : 'the answer has no gas_price_gwei' };
    else {
      const chain = Number(baseGasGwei);
      const ok = answeredGwei <= chain * 3 && answeredGwei >= chain / 3;
      check = { status: ok ? 'agrees' : 'disagrees', note: `the answer's gas price is ${g} gwei; eth_gasPrice on Base is ${baseGasGwei} gwei (${ok ? 'within' : 'beyond'} a factor of 3)` };
    }
  }
  if (check.status === 'disagrees') { note = `rejected: ${check.note}`; value = null; display = null; }
  facts.push({ key: s.key, label: s.question, unit, value, display, answered: raw ?? null, note, check, evidence: evidence(a) });
}
for (const f of facts) console.error(`  ${f.key}: ${f.display ?? 'none'} ${f.note ?? ''} [${f.check.status}]`);
const factMap = new Map(facts.map((f) => [f.key, f]));

// 2-4. Generate, read, judge, correct
const assets: QaAsset[] = [];
const references: Record<string, string | null> = {};
const bytesOf = new Map<string, Buffer>();
let budgetNote: string | null = null;

async function attemptOnce(brief: QaBrief, spec: AssetSpec, headline: string, n: number, prompt: string, reference: { file: string; bytes: Buffer } | null): Promise<QaAttempt> {
  const att: QaAttempt = { n, file: null, prompt, reference: reference?.file ?? null, error: null, reading: null, continuity: null, verdicts: [], decision: 'person' };
  let bytes: Buffer;
  try {
    bytes = await generate(prompt, SIZES[spec.format], reference?.bytes ?? null);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!reference) { att.error = msg; return att; }
    // The reference input was refused: record why, and correct from the prompt alone
    att.error = `reference input refused (${msg}); generated from the corrected prompt alone`;
    att.reference = null;
    try { bytes = await generate(prompt, SIZES[spec.format], null); } catch (e2) { att.error += `; then ${e2 instanceof Error ? e2.message : String(e2)}`; return att; }
  }
  const file = `${spec.id}-try${n}.jpg`;
  writeFileSync(join(dir, file), bytes);
  bytesOf.set(file, bytes);
  att.file = file;
  const [text, product] = await Promise.all([
    read([bytes], TRANSCRIBE_PROMPT, 400, (raw) => parseTranscription(raw)),
    read([bytes], describePrompt(brief), 200, (raw) => parseProduct(raw, brief)),
  ]);
  let colours: Reading['colours'] = null;
  try { colours = colourCoverage(pixels(join(dir, file)), brief.brand.colours); } catch (err) { att.error = `ffmpeg could not decode the image: ${err instanceof Error ? err.message : String(err)}`; }
  att.reading = { text, product, colours };
  return att;
}

async function compareWith(brief: QaBrief, att: QaAttempt, refFile: string): Promise<void> {
  if (!att.file) return;
  if (att.file === refFile) { att.continuity = 'reference'; return; }
  att.continuity = await read([bytesOf.get(refFile)!, bytesOf.get(att.file)!], comparePrompt(brief), 120, (raw) => parseComparison(raw, brief, refFile));
}

function settle(brief: QaBrief, spec: AssetSpec, att: QaAttempt): void {
  if (!att.reading) { att.decision = 'person'; return; }
  att.verdicts = judge(brief, spec, factMap, att.reading, att.continuity);
  att.decision = decide(att.verdicts);
}

const mayBeReference = (brief: QaBrief, spec: AssetSpec, att: QaAttempt) => !!att.reading && canBeReference(judge(brief, spec, factMap, att.reading, 'reference'));

for (const brief of BRIEFS) {
  console.error(`brief ${brief.id}: ${brief.assets.length} asset(s)`);
  const rows = brief.assets.map((spec) => {
    const filled = fillHeadline(spec, factMap);
    const row: QaAsset = { brief: brief.id, id: spec.id, format: spec.format, headline: filled.text ?? spec.headline, attempts: [], status: 'needs-person', reason: null };
    if (filled.text === null) row.reason = `the headline quotes ${filled.missing.join(', ')}, which had no usable answer: nothing was generated`;
    return { spec, row, headline: filled.text };
  });
  // First pass, from the brief alone
  await Promise.all(rows.filter((r) => r.headline).map(async (r) => {
    r.row.attempts.push(await attemptOnce(brief, r.spec, r.headline!, 1, generationPrompt(brief, r.spec, r.headline!), null));
  }));
  let reference: string | null = null;
  const pickReference = () => {
    if (reference) return;
    for (const r of rows) { const last = r.row.attempts[r.row.attempts.length - 1]; if (last?.file && mayBeReference(brief, r.spec, last)) { reference = last.file; return; } }
  };
  pickReference();
  await Promise.all(rows.map(async (r) => {
    const last = r.row.attempts[r.row.attempts.length - 1];
    if (!last) return;
    if (reference) await compareWith(brief, last, reference); else last.continuity = 'no-reference';
    settle(brief, r.spec, last);
  }));
  // Corrections
  for (let round = 1; round <= MAX_RETRIES; round++) {
    const todo = rows.filter((r) => r.row.attempts[r.row.attempts.length - 1]?.decision === 'regenerate' || (r.row.attempts.length && !r.row.attempts[r.row.attempts.length - 1]!.file && r.row.attempts[r.row.attempts.length - 1]!.error && round === 1));
    if (!todo.length) break;
    await Promise.all(todo.map(async (r) => {
      if (models.images + models.imageErrors >= MAX_IMAGES) { budgetNote = `the image cap (${MAX_IMAGES}) was reached`; return; }
      const last = r.row.attempts[r.row.attempts.length - 1]!;
      const problems = last.verdicts.flatMap((v) => v.problems);
      const ref = reference && wantsReference(problems) && reference !== last.file ? { file: reference, bytes: bytesOf.get(reference)! } : null;
      r.row.attempts.push(await attemptOnce(brief, r.spec, r.headline!, last.n + 1, correctedPrompt(generationPrompt(brief, r.spec, r.headline!), problems), ref));
    }));
    pickReference();
    await Promise.all(todo.map(async (r) => {
      const last = r.row.attempts[r.row.attempts.length - 1]!;
      if (last.n !== round + 1) return;
      if (reference) await compareWith(brief, last, reference); else last.continuity = 'no-reference';
      settle(brief, r.spec, last);
    }));
  }
  for (const r of rows) {
    const last = r.row.attempts[r.row.attempts.length - 1];
    if (last?.decision === 'accept') { r.row.status = 'accepted'; r.row.reason = null; }
    else if (last) {
      r.row.status = 'needs-person';
      const unfixable = last.verdicts.flatMap((v) => v.problems).filter((p) => p.fix === null);
      r.row.reason = !last.file ? `no image: ${last.error}`
        : unfixable.length ? `regenerating cannot fix: ${unfixable.map((p) => p.detail).join('; ')}`
        : last.n > MAX_RETRIES ? `still refused after ${MAX_RETRIES} corrections`
        : budgetNote ?? 'refused';
    }
    assets.push(r.row);
  }
  references[brief.id] = reference;
  console.error(`  ${rows.reduce((t, r) => t + r.row.attempts.length, 0)} image attempt(s); images so far ${models.images}`);
}

const seedNanoUsd = models.promptTokens * PRICES.seedInNanoUsdPerToken + models.completionTokens * PRICES.seedOutNanoUsdPerToken;
const report: QaReport = {
  version: 'truvian-creative-qa/1', startedAt, finishedAt: new Date().toISOString(),
  note: 'EXAMPLE briefs with invented brands (Nimbrel, Corvalo, Tessaly), written for this run; no advertiser commissioned them and no ad was placed. The facts are real answers bought from Telegraph this run.',
  models,
  video: { model: 'seedance-1-0-pro-fast-251015', result: 'not activated on this ModelArk key: one task request on 2026-12-04 was answered HTTP 404 ModelNotOpen ("has not activated the model"); no video was generated or checked' },
  facts,
  briefs: BRIEFS.map((b) => ({ id: b.id, label: b.label, advertiser: b.advertiser, product: b.product, brand: b.brand, facts: b.facts, reference: references[b.id] ?? null })),
  assets,
  cost: { telegraphMicroUsd: answers.reduce((t, a) => t + (a.receipt ? Math.round(a.receipt.amountUsd * 1e6) : a.costUsd !== undefined ? Math.round(a.costUsd * 1e6) : 0), 0), telegraphAnswers: answers.length, telegraphReusedMicroUsd: [...new Map([...reused.values()].map((f) => [f.evidence.receipt, f.evidence.costMicroUsd ?? 0])).values()].reduce((t, c) => t + c, 0), imageNanoUsd: models.images * PRICES.imageNanoUsd, seedNanoUsd, prices: PRICES },
  metrics: runMetrics(assets),
};
const signed = await signAnyMemo(report);
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report, ...signed }, null, 2));
const m = report.metrics;
console.error(`done: ${m.assets} asset(s), ${models.images} image(s) (${models.imageErrors} error(s)), ${models.calls} Seed call(s); Telegraph ${usd(report.cost.telegraphMicroUsd * 1000)}, images ${usd(report.cost.imageNanoUsd)}, Seed ${usd(seedNanoUsd)} -> ${dir}`);

/** Measure a run against its hand labels and print the tables for the README. */
function score(runDir: string): void {
  const reportFile = join(runDir, 'report.json');
  const labelFile = join(runDir, 'labels.json');
  if (!existsSync(reportFile) || !existsSync(labelFile)) throw new Error(`need ${reportFile} and ${labelFile}`);
  const { report: r } = JSON.parse(readFileSync(reportFile, 'utf8')) as { report: QaReport };
  const { labels } = JSON.parse(readFileSync(labelFile, 'utf8')) as { labels: HandLabel[] };
  const lm = labelledMetrics(r, labels);
  writeFileSync(join(runDir, 'scored.json'), JSON.stringify({ report: { file: 'report.json', sha256: memoDigest(r) }, labels: { file: 'labels.json', sha256: memoDigest(labels) }, metrics: lm }, null, 2));
  const m = r.metrics;
  const rows: Array<[string, string]> = [
    ['Assets (3 EXAMPLE briefs)', String(m.assets)],
    ['Rejected on the first pass', `${m.firstPass.rejected} of ${m.assets} (${pct(m.firstPass.rejectBp)})`],
    ...CHECKS.map((c): [string, string] => [`  failing ${c}`, String(m.firstPass.byCheck[c])]),
    ['Regenerations (at most 2 per asset)', String(m.afterCorrection.regenerations)],
    ['Accepted after correction', `${m.afterCorrection.accepted} (${m.afterCorrection.corrected} of them corrected)`],
    ['Rejected after correction', `${m.afterCorrection.rejected} of ${m.assets} (${pct(m.afterCorrection.rejectBp)})`],
    ['Needing a person', String(m.needsPerson)],
    ['QA agrees with the hand label', `${lm.agreement.agree} of ${lm.labelled} images (${pct(lm.agreement.bp)})`],
    ['  accepted, label usable / unusable', `${lm.agreement.trueAccept} / ${lm.agreement.falseAccept}`],
    ['  refused, label unusable / usable', `${lm.agreement.trueReject} / ${lm.agreement.falseReject}`],
    ...CHECKS.map((c): [string, string] => [`  ${c} check agrees`, `${lm.byCheck[c].agree} of ${lm.byCheck[c].of}`]),
  ];
  console.log('| Measure | Value |\n|---|---|');
  for (const [k, v] of rows) console.log(`| ${k} | ${v} |`);
  console.log('\n| | Without QA | With QA |\n|---|---|---|');
  console.log(`| Images generated | ${lm.withoutQa.images} | ${lm.withQa.images} |`);
  console.log(`| Usable assets (hand label) | ${lm.withoutQa.usable} | ${lm.withQa.usableDelivered} delivered (${lm.withQa.unusableDelivered} unusable delivered) |`);
  console.log(`| Images a person reviews | ${lm.withoutQa.reviews} | ${lm.withQa.reviews} |`);
  console.log(`| Generation and model cost | ${usd(lm.withoutQa.costNanoUsd)} | ${usd(lm.withQa.costNanoUsd)} |`);
  console.log(`| Cost per usable asset | ${usd(lm.withoutQa.perUsableNanoUsd)} | ${usd(lm.withQa.perUsableNanoUsd)} |`);
}
