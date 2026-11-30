/**
 * Run the autonomous advertising campaign agent (ByteDance use case #04).
 *
 *   npx tsx src/scripts/ad-campaign.ts
 *
 * 1. Research: buys the brief's facts from Telegraph (Truvian's escrow, $0.01 an answer).
 * 2. Plan: Seed 2.0 Lite (BytePlus ModelArk) writes the campaign from those facts only.
 * 3. Check the copy: numbers, competitor comparisons, required disclosure, forbidden promises.
 *    A refused plan is regenerated once with the problems named.
 * 4. Visuals: Seedream renders each accepted ad's image (ARK_IMAGE_MODEL).
 * 5. Check the image: Seed reads back the text the image shows, and the same rules apply.
 *
 * Output: campaigns/<time>/ with report.json (signed like a memo) and one JPEG per ad.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { askTypedIntent } from '../shield/telegraph.js';
import { signAnyMemo } from '../shield/memo.js';
import { AAVE_BRIEF, checkCopy, checkImageText, factFrom, PLAN_SYSTEM, planPrompt, type Ad, type CampaignReport, type Fact } from '../shield/commerce/adCampaign.js';

const ARK = (process.env.ARK_BASE_URL ?? 'https://ark.ap-southeast.bytepluses.com/api/v3').replace(/\/+$/, '');
const TEXT_MODEL = process.env.ARK_MODEL?.trim() || 'seed-2-0-lite-260428';
const IMAGE_MODEL = process.env.ARK_IMAGE_MODEL?.trim() || 'dola-seedream-5-0-flash-260915';
const IMAGE_USD = 0.018;
const key = process.env.ARK_API_KEY?.trim() ?? '';
if (!key) throw new Error('ARK_API_KEY is not set');
const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };

const startedAt = new Date().toISOString();
const dir = resolve(process.env.AD_CAMPAIGN_DIR ?? 'campaigns', startedAt.replace(/[:.]/g, '-'));
mkdirSync(dir, { recursive: true });
const models = { plan: TEXT_MODEL, image: IMAGE_MODEL, vision: TEXT_MODEL, calls: 0, tokens: 0, images: 0 };

async function chat(messages: unknown[], maxTokens: number): Promise<string> {
  const r = await fetch(`${ARK}/chat/completions`, { method: 'POST', headers, body: JSON.stringify({ model: TEXT_MODEL, max_tokens: maxTokens, temperature: 0.4, thinking: { type: 'disabled' }, messages }), signal: AbortSignal.timeout(120_000) });
  const j = (await r.json().catch(() => ({}))) as { choices?: Array<{ message?: { content?: string } }>; usage?: { total_tokens?: number }; error?: { message?: string } };
  if (!r.ok) throw new Error(`ModelArk ${TEXT_MODEL}: HTTP ${r.status} ${j.error?.message ?? ''}`);
  models.calls += 1; models.tokens += j.usage?.total_tokens ?? 0;
  return String(j.choices?.[0]?.message?.content ?? '');
}

async function image(prompt: string): Promise<{ url: string; bytes: Buffer }> {
  const r = await fetch(`${ARK}/images/generations`, { method: 'POST', headers, body: JSON.stringify({ model: IMAGE_MODEL, prompt, size: '1024x1024', response_format: 'url', watermark: false }), signal: AbortSignal.timeout(120_000) });
  const j = (await r.json().catch(() => ({}))) as { data?: Array<{ url?: string }>; error?: { message?: string } };
  if (!r.ok || !j.data?.[0]?.url) throw new Error(`Seedream ${IMAGE_MODEL}: HTTP ${r.status} ${j.error?.message ?? 'no image'}`);
  models.images += 1;
  const bytes = Buffer.from(await (await fetch(j.data[0].url, { signal: AbortSignal.timeout(60_000) })).arrayBuffer());
  return { url: j.data[0].url, bytes };
}

const json = (text: string): Record<string, unknown> | null => {
  const m = text.match(/\{[\s\S]*\}/);
  try { return m ? (JSON.parse(m[0]) as Record<string, unknown>) : null; } catch { return null; }
};

// 1. Research
const brief = AAVE_BRIEF;
const answers = await Promise.all(brief.research.map((s) => askTypedIntent(s.intent, s.params, s.label)));
const facts: Fact[] = brief.research.map((s, i) => {
  const a = answers[i]!;
  return factFrom(s, a.ok ? a.fields : null, {
    minerId: a.minerId ?? null, minerName: a.minerName ?? null, receipt: a.receipt?.hash ?? null,
    signal: a.signalHash ? `https://devnode.telegraphprotocol.com/engine/v1/signal/${a.signalHash}` : null,
    costUsd: a.costUsd ?? null, error: a.ok ? null : (a.error ?? 'no answer').slice(0, 200),
  });
});
for (const f of facts) console.error(`  research ${f.key}: ${f.display ?? (f.text ? f.text.slice(0, 80) : 'none')} ${f.note ?? ''}`);
if (!facts.find((f) => f.key === brief.priceKey)?.value) throw new Error(`no usable answer for ${brief.priceKey}: the campaign would have no price to state, so nothing was generated`);

// 2-3. Plan and check the copy
let ads: Ad[] = [];
let positioning: string | null = null;
let problems: string[] = [];
let attempts = 0;
let checked: Array<Ad & { copyCheck: ReturnType<typeof checkCopy> }> = [];
for (; attempts < 2; ) {
  attempts++;
  const plan = json(await chat([{ role: 'system', content: PLAN_SYSTEM }, { role: 'user', content: planPrompt(brief, facts, problems) }], 1500));
  positioning = typeof plan?.positioning === 'string' ? plan.positioning : null;
  ads = (Array.isArray(plan?.ads) ? plan!.ads : []).slice(0, brief.ads).map((a: any) => ({
    format: String(a?.format ?? ''), headline: String(a?.headline ?? ''), body: String(a?.body ?? ''), cta: String(a?.cta ?? ''), imagePrompt: String(a?.imagePrompt ?? '').slice(0, 600),
  }));
  checked = ads.map((a) => ({ ...a, copyCheck: checkCopy(a, brief, facts) }));
  problems = checked.flatMap((a, i) => a.copyCheck.problems.map((p) => `ad ${i + 1}: ${p}`));
  if (ads.length > 0 && problems.length === 0) break;
  if (ads.length === 0) problems = ['the reply had no ads in the JSON asked for'];
}
for (const [i, a] of checked.entries()) console.error(`  ad ${i + 1} (${a.format}): "${a.headline}" copy ${a.copyCheck.pass ? 'PASS' : `FAIL ${a.copyCheck.problems.join('; ')}`}`);

// 4-5. Visuals for the ads whose copy passed, and the check on what each image shows
const out: CampaignReport['ads'] = [];
for (const [i, a] of checked.entries()) {
  const img: CampaignReport['ads'][number]['image'] = { file: null, url: null, textShown: null, check: null, error: null };
  if (a.copyCheck.pass) {
    try {
      const { bytes } = await image(a.imagePrompt);
      const file = `ad-${i + 1}.jpg`;
      writeFileSync(join(dir, file), bytes);
      img.file = file;
      const shown = await chat([{ role: 'user', content: [
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${bytes.toString('base64')}` } },
        { type: 'text', text: 'Transcribe every piece of text visible in this image exactly as written, one item per line. If there is no text, answer NONE.' },
      ] }], 300);
      img.textShown = shown.trim();
      img.check = /^none\.?$/i.test(img.textShown) ? { pass: true, problems: [] } : checkImageText(img.textShown, facts);
    } catch (err) {
      img.error = err instanceof Error ? err.message : String(err);
    }
  }
  out.push({ ...a, image: img, accepted: a.copyCheck.pass && img.check?.pass === true });
  console.error(`  ad ${i + 1} image: ${img.file ?? img.error ?? 'not made (copy failed)'}${img.check ? ` text check ${img.check.pass ? 'PASS' : `FAIL ${img.check.problems.join('; ')}`}` : ''}`);
}

const { research: _r, ...briefView } = brief;
const report: CampaignReport = {
  version: 'truvian-ad-campaign/1', startedAt, finishedAt: new Date().toISOString(), brief: briefView, research: facts, models, positioning, ads: out, attempts,
  cost: { telegraphUsd: Number(answers.reduce((t, a) => t + (a.costUsd ?? 0), 0).toFixed(4)), answers: answers.length, answered: answers.filter((a) => a.ok).length, imageUsdEstimate: Number((models.images * IMAGE_USD).toFixed(3)) },
};
const signed = await signAnyMemo(report);
writeFileSync(join(dir, 'report.json'), JSON.stringify({ report, ...signed }, null, 2));
console.error(`campaign: ${out.filter((a) => a.accepted).length}/${out.length} ads accepted; Telegraph $${report.cost.telegraphUsd}, ${models.images} image(s) ~$${report.cost.imageUsdEstimate}, ${models.calls} Seed call(s) -> ${dir}`);
