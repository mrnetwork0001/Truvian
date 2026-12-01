/**
 * Mission 04 (Legal): build, version, hash and sign a five-jurisdiction
 * diligence pack, or verify one.
 *
 *   npx tsx src/scripts/legal-pack.ts [subject.json]          build a pack (default legal/subjects/kraken-payward.json)
 *   npx tsx src/scripts/legal-pack.ts --verify <pack.json>    recompute its digest, recover its signer
 *   npx tsx src/scripts/legal-pack.ts --verify <pack.json> --refetch
 *                                                             ...and re-fetch every small source to compare hashes
 *
 * Env: TELEGRAPH_API_KEY (escrow-paid asks), HUNYUAN_* (the summary; optional),
 * SHIELD_MEMO_KEY (signing; optional), LEGAL_PACK_BUDGET_USD (default 0.35),
 * LEGAL_PACK_DIR (default legal/runs). Load the env file with
 * DOTENV_CONFIG_PATH=<path>.
 */
import 'dotenv/config';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { apiKeyBalanceUsd, askTypedIntent, type TypedAnswer } from '../shield/telegraph.js';
import { canonicalJson, signAnyMemo, verifyMemo } from '../shield/memo.js';
import { chat, llmConfig, newUse, LlmUnavailableError, type LlmUse } from '../shield/commerce/llm.js';
import { fetchWithCustody, type Custody } from '../legal/custody.js';
import { JURISDICTIONS } from '../legal/jurisdictions.js';
import { screen } from '../legal/sanctionsLists.js';
import { checkCitation, fetchCompaniesHouse, fetchEdgar, fetchEsmaCasps, fetchGleif, fetchSanctionsLists, isUrl, searchCompaniesHouse, type EdgarProfile, type GleifRecord } from '../legal/sources.js';
import { fetchModelPrice, llmUsd } from '../legal/llmPrice.js';
import {
  boughtFrom, derive, diffFindings, DISCLAIMER, METHOD, normalizeSubject, packCost, packDigest,
  type Bought, type BoughtKey, type EntityEvidence, type LegalPack, type PackFinding, type PackInputs, type Subject,
} from '../legal/pack.js';

const args = process.argv.slice(2);
const dir = resolve(process.env.LEGAL_PACK_DIR ?? 'legal/runs');

// ---------------------------------------------------------------------------
// Verify mode
// ---------------------------------------------------------------------------

if (args[0] === '--verify') {
  const file = args[1];
  if (!file) throw new Error('usage: --verify <pack.json> [--refetch]');
  const env = JSON.parse(readFileSync(file, 'utf8')) as { pack: LegalPack; sha256: string; signature: `0x${string}` | null; signer: string | null };
  const digest = packDigest(env.pack);
  console.log(`digest recomputed: ${digest}`);
  console.log(`digest recorded:   ${env.sha256}  ${digest === env.sha256 ? 'MATCH' : 'MISMATCH: the pack was changed after it was hashed'}`);
  if (env.signature) {
    const v = await verifyMemo(env.pack, env.signature);
    console.log(`signature recovers ${v.recoveredSigner} (recorded signer ${env.signer}) ${v.recoveredSigner?.toLowerCase() === env.signer?.toLowerCase() ? 'MATCH' : 'MISMATCH'}`);
  } else console.log('unsigned: no memo key was configured when it was built');
  // Re-run the rules over the evidence the pack holds: the findings must come out the same
  const again = derive(env.pack.evidence);
  const recorded = { entities: env.pack.entities, group: env.pack.group, tests: env.pack.tests, recommendation: env.pack.recommendation, recommendationRule: env.pack.recommendationRule };
  const same = canonicalJson(again) === canonicalJson(recorded);
  console.log(`rules re-run over the recorded evidence: ${same ? 'SAME findings, tests and recommendation' : 'DIFFERENT: the recorded findings do not follow from the evidence under these rules'} (${again.recommendation})`);
  if (args.includes('--refetch')) {
    let same = 0, changed = 0, failed = 0;
    for (const c of env.pack.custody) {
      if (c.bytes > 3_000_000 || !c.sha256) continue; // sanctions lists change daily and are large: compare their rows, not their bytes
      const r = await fetchWithCustody(c.url, { timeoutMs: 30_000 });
      const tag = !r.custody.sha256 ? 'FAILED' : r.custody.sha256 === c.sha256 ? 'same' : 'CHANGED';
      if (tag === 'same') same++; else if (tag === 'CHANGED') changed++; else failed++;
      console.log(`  ${tag.padEnd(7)} ${c.url}`);
    }
    console.log(`refetch: ${same} identical, ${changed} changed since ${env.pack.createdAt}, ${failed} failed`);
  }
  process.exit(digest === env.sha256 && same ? 0 : 1);
}

// ---------------------------------------------------------------------------
// Build mode
// ---------------------------------------------------------------------------

const started = Date.now();
const createdAt = new Date().toISOString();
const subject: Subject = normalizeSubject(JSON.parse(readFileSync(resolve(args[0] ?? 'legal/subjects/kraken-payward.json'), 'utf8')));
const budget = Number(process.env.LEGAL_PACK_BUDGET_USD) > 0 ? Number(process.env.LEGAL_PACK_BUDGET_USD) : 0.35;
mkdirSync(dir, { recursive: true });
const log = (s: string) => console.error(s);

// The previous version of this subject's pack: its answers are reused while fresh, and the new version links to its digest
const prior = readdirSync(dir).filter((f) => /^legal-pack-.*\.json$/.test(f)).sort()
  .map((f) => { try { return JSON.parse(readFileSync(join(dir, f), 'utf8')) as { pack: LegalPack; sha256: string }; } catch { return null; } })
  .filter((x): x is { pack: LegalPack; sha256: string } => !!x && x.pack?.subject?.id === subject.id);
const prev = prior[prior.length - 1] ?? null;
const reuseHours = process.env.LEGAL_PACK_REUSE_HOURS !== undefined && Number.isFinite(Number(process.env.LEGAL_PACK_REUSE_HOURS)) ? Number(process.env.LEGAL_PACK_REUSE_HOURS) : 24;
/** Answers in a pack, whichever version of the format it was written in. */
function answersIn(p: LegalPack): Bought[] {
  const ev = p.evidence as unknown as { telegraph?: Bought[]; entities?: EntityEvidence[]; tests?: Array<{ registry: Bought | null; sanctions: Bought | null }> };
  if (Array.isArray(ev.telegraph)) return ev.telegraph;
  return [...(ev.entities ?? []).flatMap((e) => [e.registry, e.sanctions, e.filings, e.news]), ...(ev.tests ?? []).flatMap((t) => [t.registry, t.sanctions])].filter((b): b is Bought => !!b);
}
const reusable = prev ? answersIn(prev.pack).filter((b) => b.ok && Date.now() - Date.parse(b.boughtAt) < reuseHours * 3_600_000) : [];

const custody: Custody[] = [];
const keep = (c: Custody | Custody[]) => { for (const x of [c].flat()) custody.push(x); };

log(`legal pack: ${subject.group}, ${subject.entities.length} entities, ${subject.tests.length} tests, budget $${budget}`);
const escrowBefore = await apiKeyBalanceUsd();
log(`escrow before: $${escrowBefore}`);

// 1. Primary sources, fetched with custody
log('fetching primary sources (GLEIF, Companies House, EDGAR, ESMA, four sanctions lists)...');
const t1 = subject.tests.find((t) => t.kind === 'unregistered');
const t2 = subject.tests.find((t) => t.kind === 'namesake');
const [lists, esma, gleifs, chProfiles, edgars, chSearches] = await Promise.all([
  fetchSanctionsLists(),
  fetchEsmaCasps(),
  Promise.all(subject.entities.map((e) => fetchGleif(e.lei))),
  Promise.all(subject.entities.map((e) => (e.companiesHouseNumber ? fetchCompaniesHouse(e.companiesHouseNumber) : Promise.resolve(null)))),
  Promise.all(subject.entities.map((e) => (e.secCik ? fetchEdgar(e.secCik) : Promise.resolve(null)))),
  Promise.all([t1, t2].map((t) => (t && JURISDICTIONS[t.jurisdiction]?.code === 'GB' ? searchCompaniesHouse(t.name) : Promise.resolve(null)))),
]);
keep(lists.map((l) => l.custody)); keep(esma.custody); keep(gleifs.flatMap((g) => g.custody));
for (const x of [...chProfiles, ...edgars, ...chSearches]) if (x) keep(x.custody);
const parsed = lists.flatMap((l) => (l.list ? [l.list] : []));
for (const l of lists) log(`  ${l.custody.url.slice(0, 70)}: ${l.custody.httpStatus} ${l.custody.bytes} bytes, ${l.list?.entries.length ?? 0} entries`);
log(`  GLEIF: ${gleifs.filter((g) => g.record).length}/${gleifs.length} records; ESMA CASP rows ${esma.rows.length}`);

// 2. Telegraph asks, one per fact, within budget
type Ask = { ref: string; about: string; key: BoughtKey; intent: string; params: Record<string, unknown>; question: string };
const asks: Ask[] = [];
for (const e of subject.entities) {
  const j = JURISDICTIONS[e.jurisdiction]!;
  asks.push(
    { ref: `tg:${e.key}:registry`, about: e.key, key: 'registry', intent: 'CORPORATE_REGISTRY_LOOKUP_GENERAL', params: { company: e.legalName, jurisdiction: j.name }, question: `Corporate registry record of ${e.legalName} (${j.name}): legal name, registration id, active or not, jurisdiction.` },
    { ref: `tg:${e.key}:sanctions`, about: e.key, key: 'sanctions', intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', params: { name: e.legalName }, question: `Is ${e.legalName} on a sanctions list?` },
    { ref: `tg:${e.key}:filings`, about: e.key, key: 'filings', intent: 'REGULATORY_FILING_MONITOR_GENERAL', params: { entity: e.legalName, period: 'last 12 months' }, question: `Regulatory filings by or about ${e.legalName} (${j.name}) in the last 12 months` },
    { ref: `tg:${e.key}:news`, about: e.key, key: 'news', intent: 'NEWS_SEARCH_GENERAL', params: { query: `${subject.brand} ${e.legalName} ${j.name} regulator licence enforcement` }, question: `Recent news about ${subject.brand} (${e.legalName}) in ${j.name}: regulation, licences, enforcement` },
  );
}
for (const t of subject.tests) {
  if (t.kind === 'sanctions-false-positive') asks.push({ ref: `tg:${t.id}:sanctions`, about: t.id, key: 'sanctions', intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', params: { name: t.name }, question: `Is ${t.name} on a sanctions list?` });
  else asks.push({ ref: `tg:${t.id}:registry`, about: t.id, key: 'registry', intent: 'CORPORATE_REGISTRY_LOOKUP_GENERAL', params: { company: t.name, jurisdiction: t.jurisdiction }, question: `Corporate registry record of ${t.name} (${t.jurisdiction}): legal name, registration id, active or not, jurisdiction.` });
}
log(`buying ${asks.length} Telegraph answers (about $0.01 each)...`);
const bought: Bought[] = [];
for (const a of [...asks]) {
  const old = reusable.find((b) => b.ref === a.ref && b.intent === a.intent && canonicalJson(b.params) === canonicalJson(a.params));
  if (!old) continue;
  bought.push({ ...old, reusedFrom: old.reusedFrom ?? prev!.sha256 });
  asks.splice(asks.indexOf(a), 1);
}
if (bought.length) log(`reusing ${bought.length} answers bought for pack v${prev!.pack.packVersion} (${prev!.sha256.slice(0, 12)}) within ${reuseHours} h; buying ${asks.length}`);
let spent = 0, next = 0;
const worker = async () => {
  while (next < asks.length) {
    const a = asks[next++]!;
    if (spent + 0.01 > budget + 1e-9) { log(`  skip ${a.ref}: over the $${budget} budget`); continue; }
    spent += 0.01;
    const at = new Date().toISOString();
    const ans: TypedAnswer = await askTypedIntent(a.intent, a.params, a.question);
    spent += (ans.costUsd ?? (ans.refused ? 0 : 0.01)) - 0.01;
    const b = boughtFrom(a.ref, a.about, a.key, a.question, ans, at);
    bought.push(b);
    log(`  ${b.ok ? 'ok ' : 'NO '} ${a.ref.padEnd(36)} miner ${b.minerId ?? '-'} $${b.costUsd} ${b.latencyMs}ms ${b.signalHash ? b.signalHash.slice(0, 12) : ''}${b.error ? ` ${b.error.slice(0, 100)}` : ''}`);
  }
};
await Promise.all([worker(), worker(), worker()]);
const got = (ref: string) => bought.find((b) => b.ref === ref) ?? null;

// 3. Citations each filings and news answer gives (up to 3 each)
log('checking cited sources...');
const evidence: EntityEvidence[] = [];
for (let i = 0; i < subject.entities.length; i++) {
  const e = subject.entities[i]!;
  const filings = got(`tg:${e.key}:filings`), news = got(`tg:${e.key}:news`);
  const names = [e.legalName, subject.brand];
  const urlsOf = (b: Bought | null, field: string) => (b?.ok && Array.isArray(b.fields?.[field]) ? (b.fields![field] as unknown[]).map(String).filter(isUrl).slice(0, 3) : []);
  const cites = await Promise.all([
    ...urlsOf(filings, 'urls').map(async (u) => ({ ...(await checkCitation(u, names)), from: 'filings' as const })),
    ...urlsOf(news, 'sources').map(async (u) => ({ ...(await checkCitation(u, names)), from: 'news' as const })),
  ]);
  keep(cites.map((c) => c.custody));
  evidence.push({
    entity: e,
    gleif: gleifs[i]!.record,
    registry: got(`tg:${e.key}:registry`), sanctions: got(`tg:${e.key}:sanctions`), filings, news,
    companiesHouse: chProfiles[i]?.profile ?? null,
    edgar: edgars[i]?.profile ?? null,
    mica: e.jurisdiction === 'IE' ? esma.rows.filter((r) => r.lei === e.lei) : null,
    screens: parsed.map((l) => screen(l, e.legalName)),
    citations: cites,
  });
}

// 4. Rules, over the evidence alone
const usEdgar: EdgarProfile | null = evidence.find((v) => v.edgar)?.edgar ?? null;
const usGleif: GleifRecord | null = evidence.find((v) => v.entity.jurisdiction.startsWith('US'))?.gleif ?? null;
const inputs: PackInputs = {
  asOf: createdAt,
  brand: subject.brand,
  entities: evidence,
  tests: subject.tests.map((t) => ({
    test: t,
    registry: got(`tg:${t.id}:registry`),
    sanctions: got(`tg:${t.id}:sanctions`),
    screens: t.kind === 'sanctions-false-positive' ? parsed.map((l) => screen(l, t.name)) : [],
    chSearch: (t === t1 ? chSearches[0]?.search : t === t2 ? chSearches[1]?.search : null) ?? null,
    edgar: t.kind === 'jurisdiction-mismatch' ? usEdgar : null,
    gleif: t.kind === 'jurisdiction-mismatch' ? usGleif : null,
  })),
};
const derived = derive(inputs);
const { entities, tests, recommendation, recommendationRule: rule } = derived;
const allFindings: PackFinding[] = [...entities.flatMap((x) => x.findings), ...derived.group.findings];
log(`rules: ${allFindings.length} findings; ${entities.map((x) => `${x.key}=${x.status}`).join(' ')}; group=${derived.group.status}; recommendation ${recommendation}`);
for (const t of tests) log(`  test ${t.test.id}: ${t.outcome}: ${t.observed.slice(0, 200)}`);

// 5. The reviewer summary: the model writes, the rules have decided
let summary: LegalPack['summary'] = null;
let use: LlmUse | null = null;
const cfg = llmConfig();
const price = cfg ? await fetchModelPrice(cfg.model) : null;
if (price) keep(price.custody);
if (cfg) {
  use = newUse(cfg);
  const lines = allFindings.filter((x) => x.severity !== 'info' || x.rule.startsWith('gleif.no_parent')).map((x) => `[${x.id}] (${x.severity}) ${x.title}: ${x.detail.slice(0, 400)}`).join('\n');
  const testLines = tests.map((t) => `[${t.test.id}] ${t.outcome}: ${t.observed.slice(0, 300)}`).join('\n');
  const system = 'You write the summary of a cross-border diligence pack for a reviewing lawyer. The recommendation was made by fixed rules: state it, never argue against it. Use only the findings given and cite each fact with its id in brackets, e.g. [gb:registry.name_agrees]. Group by jurisdiction in one short paragraph each, then one paragraph on what is not verified. Plain words, at most 260 words, no headings, no em dashes, no legal advice.';
  try {
    const { text } = await chat(system, `Customer and decision: ${subject.purpose}\nRecommendation by the rules: ${recommendation} (${rule}).\n\nFindings:\n${lines}\n\nFailure tests:\n${testLines}`, use, 900);
    summary = { text: text.replace(/—/g, ',').trim(), model: cfg.model, servedBy: use.servedBy ?? null };
  } catch (err) {
    if (!(err instanceof LlmUnavailableError)) throw err;
    summary = { error: err.message };
  }
}

// 6. Version, hash, sign, write
const escrowAfter = await apiKeyBalanceUsd();
const cost = packCost(bought, allFindings, { usd: llmUsd(use, price), tokens: use?.totalTokens ?? null });
const pack: LegalPack = {
  version: 'truvian-legal-pack/1',
  packVersion: (prev?.pack.packVersion ?? 0) + 1,
  createdAt,
  subject,
  method: [...METHOD, `Agent model for the summary: ${cfg ? `${cfg.model}${cfg.pinProvider ? ` via OpenRouter, provider pinned to ${cfg.pinProvider}, no fallbacks, reasoning off` : ''}` : 'none configured'}; priced at OpenRouter's published per-token rate.`],
  jurisdictions: [...new Set(subject.entities.map((e) => e.jurisdiction))].map((c) => JURISDICTIONS[c]!),
  entities,
  group: derived.group,
  tests,
  recommendation,
  recommendationRule: rule,
  evidence: inputs,
  receipts: [...bought].sort((x, y) => (x.ref < y.ref ? -1 : 1)).map((x) => ({ ref: x.ref, intent: x.intent, minerId: x.minerId, ok: x.ok, costUsd: x.costUsd, receiptHash: x.receipt?.hash ?? null, signalUrl: x.signalUrl, boughtAt: x.boughtAt, latencyMs: x.latencyMs, reusedFrom: x.reusedFrom ?? null })),
  custody,
  changesSincePrevious: diffFindings(prev ? [...prev.pack.entities.flatMap((x) => x.findings), ...prev.pack.group.findings] : null, allFindings, prev?.sha256 ?? null),
  summary,
  cost: { ...cost, escrowBeforeUsd: escrowBefore, escrowAfterUsd: escrowAfter },
  latencyMs: Date.now() - started,
  network: {
    telegraphNode: process.env.TELEGRAPH_NODE_URL ?? 'https://devnode.telegraphprotocol.com',
    settlement: 'Telegraph answers: routed asks paid from the Anjoman escrow in test USDC on Ethereum Sepolia (testnet), one escrow receipt per answer. Primary sources: public, free, fetched directly.',
  },
  disclaimer: DISCLAIMER,
};
const signed = await signAnyMemo(pack);
const file = join(dir, `legal-pack-${createdAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ pack, ...signed }, null, 2));
log(`pack v${pack.packVersion} ${signed.sha256} ${signed.signer ? `signed by ${signed.signer}` : 'unsigned'}`);
log(`cost: Telegraph $${cost.telegraphUsd} new + $${cost.reusedUsd} reused (${cost.reusedAnswers}), possibly billed timeouts $${cost.possiblyBilledUsd} (${cost.answered}/${cost.telegraphAsks} answered, ${cost.receipts} receipts), model $${cost.llmUsd ?? 'n/a'} (${cost.llmTokens ?? 'n/a'} tokens), total $${cost.totalUsd}; ${cost.verifiedItems} verified items, $${cost.costPerVerifiedItemUsd ?? 'n/a'} each; escrow $${escrowBefore} -> $${escrowAfter}; ${Math.round(pack.latencyMs / 1000)} s`);
log(`-> ${file}`);
