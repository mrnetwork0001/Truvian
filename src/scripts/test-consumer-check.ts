/**
 * No-network tests for the Mission 07 consumer check: what counts as
 * evidence, the claim, link and product verdicts, the widget data and the
 * local API's input rules.
 *
 *   npx tsx src/scripts/test-consumer-check.ts
 */
import { strict as assert } from 'node:assert';
import type { Bought } from '../treasury/buyer.js';
import { createBuyer } from '../treasury/buyer.js';
import type { TypedAnswer } from '../shield/telegraph.js';
import { authUsable, evidenceFrom, factUsable, linkFinding, priceUsable, readLinkCheck, runCheck, urlUsable, verdictClaim, verdictProduct, verdictUrl, type Independent } from '../consumerCheck/check.js';
import type { UrlScanAnswer } from '../live/urlscan.js';
import { knownIssue } from '../consumerCheck/trust.js';
import { newestPerInput } from '../consumerCheck/widgetData.js';

let passed = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); passed++; console.log(`ok  ${name}`); };
const b = (intent: string, fields: Record<string, unknown> | null, minerId = '9002'): Bought => ({ key: `${intent}-${minerId}`, label: '', intent, params: {}, ok: !!fields, fields, minerId, minerName: null, servedRank: null, receipt: '0xr', signal: 's', costUsd: 0.01, latencyMs: 1, error: fields ? null : 'no answer' });
const fact = (verdict: string, sources: unknown, reasoning = 'checked', miner = '9002') => evidenceFrom(b('FACT_CHECK_GENERAL', { verdict, sources, reasoning }, miner), factUsable);

await t('claims: an answer counts only with a side, a source URL and reasoning that does not say it could not decide', () => {
  assert.equal(fact('False', ['https://politifact.com/x']).usable, true);
  assert.match(fact('False', ['WTAE', 'KCRA']).notUsable!, /no source URL/); // as miner 9002 answered on 1 Dec
  assert.match(fact('Unverified', ['https://a.b']).notUsable!, /takes no side/);
  assert.match(fact('True', ['https://a.b'], 'ProofPack cannot determine whether X is supported because the evidence contract was not satisfied.').notUsable!, /contradicts its own reasoning/);
});

await t('claim verdicts: none usable -> unknown; one -> tentative; two agreeing -> confident; two opposing -> disputed', () => {
  const f = fact('False', ['https://a.b']);
  assert.equal(verdictClaim([fact('Unverified', null)]).confidence, 'unknown');
  assert.equal(verdictClaim([f]).confidence, 'tentative');
  assert.equal(verdictClaim([f, fact('Mostly False', ['https://c.d'], 'x', '7420')]).label, 'Likely false');
  assert.equal(verdictClaim([f, fact('True', ['https://c.d'], 'x', '7420')]).confidence, 'disputed');
});

const feed = (listed: boolean): Independent => ({ name: 'Truvian link lookup', url: 'u', readAt: 't', ok: true, finding: listed ? 'flagged by Phishing.Database ACTIVE phishing links (1 of 6 sources checked)' : 'not flagged (6 sources checked)' });
const scan = (safe: boolean, miner = '11') => evidenceFrom(b('URL_SCAN_VERDICT', { safe }, miner), urlUsable);
const safeG = (verdict: string) => evidenceFrom(b('URL_SAFE_GENERAL', { verdict }, '20260828'), urlUsable);

await t('links: a lookup flag is confident even when a miner says safe; no warning is never "safe"; disagreement is disputed', () => {
  assert.equal(verdictUrl([scan(true), safeG('Malicious')], feed(true)).label, 'Dangerous: a known phishing or malware link');
  assert.equal(verdictUrl([scan(true)], { ...feed(true), ok: false, finding: 'could not be read: x' }).confidence, 'tentative');
  const clean = verdictUrl([scan(true), safeG('Safe')], feed(false));
  assert.equal(clean.confidence, 'tentative'); assert.match(clean.label, /not a guarantee/);
  assert.equal(verdictUrl([scan(true), safeG('Malicious')], feed(false)).confidence, 'disputed');
  assert.equal(verdictUrl([evidenceFrom(b('URL_SAFE_GENERAL', null), urlUsable)], null).confidence, 'unknown');
});

const answer = (safe: boolean): UrlScanAnswer => ({ answer: '', brief: '', safe, url: 'https://x.example/', input: 'x.example', host: 'x.example', sources_checked: 6, sources_flagged: safe ? 0 : 2,
  flags: safe ? [] : [{ source: 'quad9', name: 'Quad9 protective DNS', kind: 'protective_dns_block', summary: '', details: {} }, { source: 'cloudflare', name: 'Cloudflare protective DNS', kind: 'protective_dns_block', summary: '', details: {} }],
  observations: [], limits: [], dns: { resolves: true, addresses: [], cname: [] }, sources: [], method: '', read_at: '2026-12-24T00:00:00.000Z' });

await t('link lookup (the 7068 code, run locally): a flag names its sources; no flag is "not flagged"; a failed read is not ok and never a flag', async () => {
  assert.deepEqual(linkFinding(answer(false)), { flagged: true, finding: 'flagged by Quad9 protective DNS, Cloudflare protective DNS (2 of 6 sources checked)' });
  assert.deepEqual(linkFinding(answer(true)), { flagged: false, finding: 'not flagged (6 sources checked)' });
  const ok = await readLinkCheck('https://x.example/', async () => answer(false));
  assert.equal(ok.ok, true); assert.equal(ok.readAt, '2026-12-24T00:00:00.000Z');
  const bad = await readLinkCheck('https://x.example/', async () => { throw new Error('none of the sources could be read'); });
  assert.equal(bad.ok, false); assert.equal(bad.flagged, false); assert.match(bad.finding, /^could not be read: none of the sources/);
  assert.equal(verdictUrl([], { name: 'n', url: 'u', readAt: bad.readAt, ok: bad.ok, finding: bad.finding }).confidence, 'unknown');
});

await t('known issues: miner 5001 on URL_SCAN_VERDICT (our run) and 302 on SKU_IN_STOCK (bounties#240) are not counted', () => {
  assert.equal(scan(true, '5001').usable, false);
  assert.ok(knownIssue('302', 'SKU_IN_STOCK_GENERAL'));
  assert.equal(knownIssue('302', 'FACT_CHECK_GENERAL'), null);
});

await t('products: store page and a counted price -> confident; a known-issue price leaves one source -> tentative; no price -> unknown', () => {
  const input = { kind: 'product' as const, id: 'p', listing: 'Pi 5 8GB', price: 168, currency: 'GBP' };
  const store = { ok: true, url: 'u', productTitle: 'Pi 5', variant: { id: '1', title: '8GB', sku: null, price: 168, available: true }, readAt: 't', latencyMs: 1, error: null };
  const pr = (miner: string, p = 168) => evidenceFrom(b('LIVE_SHELF_PRICE_GENERAL', { price: p }, miner), priceUsable);
  assert.equal(verdictProduct(input, [pr('7310457')], store).confidence, 'confident');
  assert.equal(verdictProduct(input, [pr('20260828')], store).confidence, 'tentative');
  assert.equal(verdictProduct(input, [pr('7310457', 43.2)], store).confidence, 'disputed');
  assert.match(verdictProduct({ ...input, price: 99 }, [pr('7310457')], store).label, /does not match/);
  assert.equal(verdictProduct({ kind: 'product', id: 'p', listing: 'x' }, [], null).confidence, 'unknown');
  assert.match(evidenceFrom(b('PRODUCT_AUTHENTICITY_GENERAL', { verdict: 'Inconclusive' }), authUsable).notUsable!, /no side/);
});

await t('runCheck on a link: two routed asks plus the lookup; price is the receipts; widget keeps the newest result per input', async () => {
  const ans = (intent: string, fields: Record<string, unknown>): TypedAnswer => ({ intent, params: {}, ok: true, fields, fieldStatus: {}, minerId: '11', costUsd: 0.01, latencyMs: 1 });
  const buyer = createBuyer({ budgetUsd: 1, askFn: async (intent) => (intent === 'URL_SCAN_VERDICT' ? ans(intent, { safe: false }) : ans(intent, { verdict: 'Malicious' })) });
  const r = await runCheck({ kind: 'url', id: 'u', url: 'https://bad.example/x' }, buyer, { readLinkCheck: async () => ({ readAt: 't', ok: true, flagged: true, finding: 'flagged by Quad9 (1 of 6 sources checked)' }) });
  assert.equal(r.verdict.confidence, 'confident'); assert.equal(r.priceUsd, 0.02); assert.equal(r.asks, 2);
  const cards = newestPerInput([
    { file: 'a', body: { report: { results: [{ ...r, checkedAt: '2026-12-01T18:00:00Z' }] } } },
    { file: 'b', body: { report: { results: [{ ...r, checkedAt: '2026-12-01T19:00:00Z' }] } } },
  ]);
  assert.equal(cards.length, 1); assert.equal(cards[0]!.runFile, 'b');
});

await t('budget: a check past the budget is not asked and comes out unknown', async () => {
  const buyer = createBuyer({ budgetUsd: 0, askFn: async () => { throw new Error('must not be called'); } });
  const r = await runCheck({ kind: 'claim', id: 'c', text: 'A claim to check' }, buyer, { factSecond: [] });
  assert.equal(r.verdict.confidence, 'unknown'); assert.equal(r.asks, 0); assert.equal(r.priceUsd, 0);
});

console.log(`\n${passed} passed`);
