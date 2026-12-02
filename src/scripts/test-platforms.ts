/**
 * Platform integration tests (no network, no spending): the spend guard, the
 * recovery of a missing answer, the tools' rules, the HTTP route's keys and
 * caps, the agent loop and its evidence check, the Coze workflows' code nodes,
 * and that the committed platform packages match the catalog.
 *
 *   npx tsx src/scripts/test-platforms.ts
 */
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import Fastify from 'fastify';
import type { IntentRanking, TypedAnswer } from '../shield/telegraph.js';
import { Desk, SpendGuard, ToolInputError, type TelegraphPort } from '../platforms/core.js';
import { aboutToken, createTools, claimStatus, paramsOf } from '../platforms/tools.js';
import { judgeClaim, judgeSupplyTelegraphOnly, supplyAgreement, tokenFlags, tokenRating, type ChainView } from '../platforms/tokenIntel.js';
import { matchKey, parsePlatformKeys, registerPlatformRoutes } from '../platforms/routes.js';
import { runAgent, verifyReport, figures, type AgentDef, type ChatFn } from '../platforms/agent.js';
import { resolveRefs, runWorkflow, type Workflow } from '../platforms/workflow.js';
import { generatedFiles, openApi } from '../platforms/specs.js';
import { TOOLS } from '../platforms/catalog.js';

let passed = 0;
const tests: Array<[string, () => void | Promise<void>]> = [];
const t = (name: string, fn: () => void | Promise<void>) => tests.push([name, fn]);

// ---------------------------------------------------------------------------
// A fake Telegraph
// ---------------------------------------------------------------------------

type Script = (intent: string, params: Record<string, unknown>, miner: string | null) => Partial<TypedAnswer>;
function fakePort(script: Script, opts: { ceiling?: number | null; ranked?: Array<{ minerId: string; priceUsd: number }> } = {}) {
  const calls: Array<{ intent: string; miner: string | null }> = [];
  const answer = (intent: string, params: Record<string, unknown>, miner: string | null): TypedAnswer => {
    calls.push({ intent, miner });
    const s = script(intent, params, miner);
    return { intent, params, ok: s.ok ?? true, fields: s.fields ?? null, fieldStatus: {}, latencyMs: 5, costUsd: s.costUsd ?? 0.01, minerId: s.minerId ?? (miner ?? 'm1'), minerName: s.minerName ?? `miner ${miner ?? 'm1'}`, signalHash: `0xsig${calls.length}`, ...(s.error ? { error: s.error } : {}), ...(s.refused ? { refused: true as const } : {}) };
  };
  const ranked = opts.ranked ?? [{ minerId: 'm1', priceUsd: 0.01 }, { minerId: '2611217', priceUsd: 0.01 }, { minerId: 'm2', priceUsd: 0.01 }, { minerId: 'm3', priceUsd: 0.05 }];
  const port: TelegraphPort = {
    routed: async (i, p) => answer(i, p, null),
    pinned: async (m, i, p) => answer(i, p, m),
    ranking: async (intent): Promise<IntentRanking> => ({ intent, epoch: 40, miners: ranked.map((r, k) => ({ ...r, slug: r.minerId, name: `miner ${r.minerId}`, rank: k + 1, score: 0.9 })) }),
    priceCeiling: async () => (opts.ceiling === undefined ? 0.01 : opts.ceiling),
    intents: async () => [{ intent: 'CRYPTO_PRICE_USD', miners: 65, state: 'active', about: 'price' }, { intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', miners: 33, state: 'active', about: 'sanctions screening' }],
    intent: async (name) => ({
      intent: name, family: null, miners: 3, params: [],
      fields: name === 'CRYPTO_PRICE_USD' ? [{ name: 'price_usd', type: 'number', scored: true, description: '' }]
        : name === 'SANCTIONS_SCREENING_MATCH_GENERAL' ? [{ name: 'matched', type: 'bool', scored: true, description: '' }]
          : name === 'CORPORATE_REGISTRY_LOOKUP_GENERAL' ? [{ name: 'active', type: 'bool', scored: true, description: '' }]
            : [],
    }),
  };
  return { port, calls };
}
const guard = (cap = 0.1, perCall = 0.05) => new SpendGuard({ capUsd: cap, perCallCapUsd: perCall });

// ---------------------------------------------------------------------------
// Spend guard
// ---------------------------------------------------------------------------

t('guard: refuses above the per-call cap and above what is left, before asking', () => {
  const g = guard(0.03, 0.02);
  assert.equal(g.reserve('x', 'A', 0.05).ok, false);
  const r1 = g.reserve('x', 'A', 0.02);
  assert.equal(r1.ok, true);
  const r2 = g.reserve('x', 'A', 0.02);
  assert.equal(r2.ok, false, 'in-flight reservations count against the cap');
  assert.match(g.refusals[1]!.reason, /only \$0\.01 of the \$0\.03 cap is left/);
  assert.equal(g.reserve('x', 'A', null).ok, false, 'an unknown price is never asked');
});

t('guard: spends what the answer was billed, numbers evidence E1, E2', () => {
  const g = guard();
  const r = g.reserve('x', 'A', 0.05);
  assert.ok(r.ok);
  const e = g.settle(r.ok ? r.amount : 0, 'x', { intent: 'A', params: {}, ok: true, fields: { a: 1 }, fieldStatus: {}, latencyMs: 1, costUsd: 0.01 }, 'routed', 'answer');
  assert.equal(e.id, 'E1');
  assert.equal(g.spentUsd, 0.01);
  assert.equal(g.remainingUsd, 0.09);
});

// ---------------------------------------------------------------------------
// Desk: recovery
// ---------------------------------------------------------------------------

t('desk: a good routed answer is used once, no second opinion', async () => {
  const { port, calls } = fakePort(() => ({ fields: { price_usd: 1700 } }));
  const a = await new Desk(port, guard()).ask('t', 'CRYPTO_PRICE_USD', { symbol: 'ETH' });
  assert.equal(a.ok, true);
  assert.equal(a.recovery, null);
  assert.equal(calls.length, 1);
});

t('desk: an answer without the scored field is recovered from the best-ranked other miner, skipping the do-not-ask miner', async () => {
  const { port, calls } = fakePort((_i, _p, miner) => (miner === null ? { minerId: 'm1', fields: { price_usd: null } } : { fields: { price_usd: 1701 } }));
  const a = await new Desk(port, guard()).ask('t', 'CRYPTO_PRICE_USD', { symbol: 'ETH' });
  assert.equal(a.ok, true);
  assert.equal(a.recovery?.outcome, 'recovered');
  assert.deepEqual(calls.map((c) => c.miner), [null, 'm2'], 'm1 answered first; 2611217 is never asked');
  assert.equal(a.used, 'E2');
  assert.equal(a.evidence[1]!.purpose, 'second-opinion');
});

t('desk: a second opinion never goes back to a miner that already answered the same question', async () => {
  const { port, calls } = fakePort((_i, _p, miner) => ({ minerId: miner ?? 'm1', fields: { price_usd: 1700 } }));
  const d = new Desk(port, guard());
  await d.ask('t', 'CRYPTO_PRICE_USD', { symbol: 'ETH' });
  const s = await d.secondOpinion('t', 'CRYPTO_PRICE_USD', { symbol: 'ETH' }, []);
  assert.equal(s.ok, true);
  assert.deepEqual(calls.map((c) => c.miner), [null, 'm2'], 'm1 answered first, so the caller need not name it');
  const byName = await new Desk(port, guard()).secondOpinion('t', 'CRYPTO_PRICE_USD', { symbol: 'BTC' }, ['miner m1', 'm2']);
  assert.equal(byName.ok, true);
  assert.equal(calls[calls.length - 1]!.miner, 'm3', 'a miner named by display name or id is excluded');
});

t('desk: a refused request is not retried on another miner', async () => {
  const { port, calls } = fakePort(() => ({ ok: false, refused: true, error: 'http 402' }));
  const a = await new Desk(port, guard()).ask('t', 'CRYPTO_PRICE_USD', { symbol: 'ETH' });
  assert.equal(a.ok, false);
  assert.equal(a.recovery?.outcome, 'not-attempted');
  assert.equal(calls.length, 1);
});

t('desk: no recovery once the platform time window has passed; the first answer is returned', async () => {
  const { port, calls } = fakePort((_i, _p, miner) => (miner === null ? { minerId: 'm1', fields: { price_usd: null } } : { fields: { price_usd: 1701 } }));
  const a = await new Desk(port, guard(), Date.now() - 1).ask('t', 'CRYPTO_PRICE_USD', { symbol: 'ETH' });
  assert.equal(a.ok, false);
  assert.equal(a.recovery?.outcome, 'not-attempted');
  assert.match(a.recovery!.detail, /time limit/);
  assert.equal(calls.length, 1);
});

t('desk: a miner slower than the platform window counts as no answer, and the call returns in time', async () => {
  const { port } = fakePort(() => ({ fields: { price_usd: 1701 } }));
  const slow: TelegraphPort = { ...port, routed: (i, p, q) => new Promise((r) => setTimeout(() => r(port.routed(i, p, q)), 300)) };
  const t0 = Date.now();
  const a = await new Desk(slow, guard(), Date.now() - 1, Date.now() + 50).ask('t', 'CRYPTO_PRICE_USD', { symbol: 'ETH' });
  assert.equal(a.ok, false);
  assert.match(a.error ?? '', /time limit/);
  assert.ok(Date.now() - t0 < 250, 'returned at the window, not when the miner answered');
});

t('desk: no recovery when the cap cannot pay for it', async () => {
  const { port, calls } = fakePort(() => ({ ok: false, error: 'timeout' }));
  const a = await new Desk(port, guard(0.015, 0.01)).ask('t', 'CRYPTO_PRICE_USD', { symbol: 'ETH' });
  assert.equal(a.recovery?.outcome, 'not-attempted');
  assert.match(a.recovery!.detail, /no other ranked miner/);
  assert.equal(calls.length, 1);
});

t('desk: the do-not-ask list holds for intents, pins and answers', async () => {
  const { port } = fakePort(() => ({ minerId: '2611217', fields: { price_usd: 1 } }));
  const d = new Desk(port, guard());
  await assert.rejects(d.ask('t', 'SLA_COMPLIANCE_GENERAL', {}), ToolInputError);
  await assert.rejects(d.ask('t', 'CRYPTO_PRICE_USD', {}, { pin: '2611217' }), ToolInputError);
  const a = await d.ask('t', 'CRYPTO_PRICE_USD', { symbol: 'ETH' }, { recover: false });
  assert.equal(a.ok, false, 'an answer that arrives from a blocked miner is discarded');
});

t('desk: an intent whose worst-case price is above the cap is refused with nothing bought', async () => {
  const { port, calls } = fakePort(() => ({ fields: { price_usd: 1 } }), { ceiling: 0.1 });
  const a = await new Desk(port, guard(0.1, 0.05)).ask('t', 'CRYPTO_PRICE_USD', { symbol: 'ETH' });
  assert.equal(a.ok, false);
  assert.match(a.refused ?? '', /above the per-call cap/);
  assert.equal(calls.length, 0);
});

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

t('tools: params as object, as JSON text, refused otherwise', () => {
  assert.deepEqual(paramsOf({ params: { symbol: 'ETH' } }), { symbol: 'ETH' });
  assert.deepEqual(paramsOf({ params_json: '{"symbol":"ETH"}' }), { symbol: 'ETH' });
  assert.throws(() => paramsOf({ params_json: 'ETH' }), ToolInputError);
  assert.throws(() => paramsOf({}), ToolInputError);
});

t('tools: fact-check verdicts map to SUPPORTED / CONTRADICTED / DISPUTED / UNVERIFIED', () => {
  assert.equal(claimStatus(['True']), 'SUPPORTED');
  assert.equal(claimStatus(['Mostly False']), 'CONTRADICTED');
  assert.equal(claimStatus(['Misleading']), 'CONTRADICTED');
  assert.equal(claimStatus(['True', 'False']), 'DISPUTED');
  assert.equal(claimStatus(['Mixed']), 'DISPUTED');
  assert.equal(claimStatus(['Unverified']), 'UNVERIFIED');
  assert.equal(claimStatus([]), 'UNVERIFIED');
});

t('tools: verify_claim retries an "Unverified" verdict on another miner', async () => {
  const { port, calls } = fakePort((_i, _p, miner) => ({ minerId: miner ?? 'm1', fields: miner === null ? { verdict: 'Unverified' } : { verdict: 'False', reasoning: 'r', sources: ['s'] } }));
  const out = await createTools(new Desk(port, guard())).verify_claim({ claim: 'USDC is issued by Tether.' });
  assert.equal(out.result.status, 'CONTRADICTED');
  assert.deepEqual(out.result.verdicts, ['Unverified', 'False']);
  assert.equal(out.evidence.length, 2);
  assert.equal(calls[1]!.miner, 'm2');
  assert.equal(out.spend.callUsd, 0.02);
});

t('tools: counterparty_check declines a sanctions match and proceeds on a clean, active registry record', async () => {
  const listed = fakePort((i) => (i === 'SANCTIONS_SCREENING_MATCH_GENERAL' ? { fields: { matched: true, matches: ['ACME LTD'], lists: ['OFAC SDN'] } } : { fields: { legal_name: 'Acme Ltd', active: true, jurisdiction: 'GB' } }));
  const a = await createTools(new Desk(listed.port, guard())).counterparty_check({ name: 'Acme Ltd', jurisdiction: 'United Kingdom' });
  assert.equal(a.result.recommendation, 'DECLINE');
  // A match on a name that shares no word with the counterparty is for a person to compare, not a decline.
  const other = fakePort((i) => (i === 'SANCTIONS_SCREENING_MATCH_GENERAL' ? { fields: { matched: true, matches: ['ACNE HOLDING'], lists: ['OFAC SDN'] } } : { fields: { legal_name: 'Acme Ltd', active: true, jurisdiction: 'GB' } }));
  const o = await createTools(new Desk(other.port, guard())).counterparty_check({ name: 'Acme Ltd', jurisdiction: 'United Kingdom' });
  assert.equal(o.result.recommendation, 'REVIEW');
  const clean = fakePort((i) => (i === 'SANCTIONS_SCREENING_MATCH_GENERAL' ? { fields: { matched: false, match_score: 0.2, lists: ['OFAC SDN'] } } : { fields: { legal_name: 'Acme Ltd', active: true, jurisdiction: 'GB' } }));
  const b = await createTools(new Desk(clean.port, guard())).counterparty_check({ name: 'Acme Ltd', jurisdiction: 'United Kingdom' });
  assert.equal(b.result.recommendation, 'PROCEED');
  assert.equal(b.evidence.length, 2);
  await assert.rejects(createTools(new Desk(clean.port, guard())).counterparty_check({ name: 'A', jurisdiction: 'UK' }), ToolInputError);
});

t('tools: list_intents is free and filters by every word', async () => {
  const { port } = fakePort(() => ({}));
  const out = await createTools(new Desk(port, guard(0, 0))).list_intents({ search: 'sanctions' });
  assert.equal(out.result.count, 1);
  assert.equal(out.spend.callUsd, 0);
});

// ---------------------------------------------------------------------------
// Token intelligence rules
// ---------------------------------------------------------------------------

const sand: ChainView = { isToken: true, symbol: 'SAND', name: 'SAND', decimals: 18, totalSupply: '3000000000', upgradeable: false, owner: null, block: '26536931' };
const tg = { supply: 3_000_000_000, holders: 200_000, priceUsd: 0.1, liquidityUsd: 2_000_000 };

t('token: supply claims are judged on the chain; Telegraph-only judgement uses the miner\'s figure', () => {
  assert.equal(judgeClaim({ field: 'total_supply', value: '3000000000' }, sand, tg).verdict, 'TRUE');
  assert.equal(judgeClaim({ field: 'total_supply', value: '3,100,000,000'.replace(/,/g, '') }, sand, tg).verdict, 'FALSE');
  assert.equal(judgeClaim({ field: 'decimals', value: '8' }, sand, tg).verdict, 'FALSE');
  assert.equal(judgeClaim({ field: 'upgradeable', value: 'false' }, sand, tg).verdict, 'TRUE');
  assert.equal(judgeClaim({ field: 'holders_count', value: '210000' }, sand, tg).verdict, 'TRUE');
  assert.equal(judgeClaim({ field: 'holders_count', value: '1' }, sand, { ...tg, holders: null }).verdict, 'UNVERIFIED');
  assert.equal(judgeSupplyTelegraphOnly({ field: 'total_supply', value: '3000000000' }, { ...tg, supply: 69_290_000_000 }), 'FALSE', 'a wrong miner figure misleads a Telegraph-only judgement');
});

t('token: an answer about another token is no evidence (USDC holders for a SAND question)', () => {
  const sandAddr = '0x3845badAde8e6dFF049820680d1F14bD3903a5d0';
  assert.match(aboutToken({ token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', token_symbol: 'USDC', holders_count: 9651466 }, sandAddr, 'SAND') ?? '', /USDC/);
  assert.equal(aboutToken({ token: sandAddr.toLowerCase(), holders_count: 1 }, sandAddr, 'SAND'), null);
  assert.equal(aboutToken({ token: null, token_symbol: null, holders_count: 1 }, sandAddr, 'SAND'), null);
  assert.match(aboutToken({ token_symbol: 'MANA' }, sandAddr, 'SAND') ?? '', /MANA/);
});

t('token: supply cross-check, flags and rating', () => {
  assert.equal(supplyAgreement(sand, tg).status, 'agrees');
  assert.equal(supplyAgreement(sand, { ...tg, supply: 2_000_000_000 }).status, 'disagrees');
  assert.equal(tokenRating(sand, tokenFlags(sand, tg, [])), 'CLEAR');
  const flags = tokenFlags({ ...sand, upgradeable: true }, { ...tg, holders: 400, liquidityUsd: 100 }, [{ address: '0x1', whole: '2000000000', pctOfSupply: 66.7 }]);
  assert.deepEqual(flags.map((f) => f.key).sort(), ['few_holders', 'thin_liquidity', 'upgradeable', 'wallet_concentration']);
  assert.equal(tokenRating(sand, flags), 'RISK');
  assert.equal(tokenRating({ ...sand, isToken: false }, []), 'NOT_A_TOKEN');
});

// ---------------------------------------------------------------------------
// HTTP route
// ---------------------------------------------------------------------------

const SECRET = 'test-secret-0123456789abcdef';
t('route: keys parse strictly and match in constant time', () => {
  const keys = parsePlatformKeys(`coze:${SECRET}:0.5, bad:short:1, adp:${SECRET}x:0`);
  assert.deepEqual(keys.map((k) => k.label), ['coze']);
  assert.equal(matchKey({ 'x-api-key': SECRET }, keys)?.label, 'coze');
  assert.equal(matchKey({ authorization: `Bearer ${SECRET}` }, keys)?.label, 'coze');
  assert.equal(matchKey({ 'x-api-key': 'nope' }, keys), null);
});

t('route: free listing, keyed paid tools, per-key daily cap, invalid input, OpenAPI', async () => {
  const { port } = fakePort(() => ({ fields: { price_usd: 1700 } }));
  const app = Fastify();
  let recorded = 0;
  registerPlatformRoutes(app, { port, keys: parsePlatformKeys(`coze:${SECRET}:0.02`), origin: 'https://example.test', recordSpend: (usd) => { recorded += usd; } });
  await app.ready();
  const list = await app.inject({ method: 'POST', url: '/api/platform/v1/list-intents', payload: {} });
  assert.equal(list.statusCode, 200);
  const noKey = await app.inject({ method: 'POST', url: '/api/platform/v1/ask-intent', payload: { intent: 'CRYPTO_PRICE_USD', params_json: '{"symbol":"ETH"}' } });
  assert.equal(noKey.statusCode, 401);
  const ask = () => app.inject({ method: 'POST', url: '/api/platform/v1/ask-intent', headers: { 'x-api-key': SECRET }, payload: { intent: 'CRYPTO_PRICE_USD', params_json: '{"symbol":"ETH"}' } });
  const a1 = await ask();
  assert.equal(a1.statusCode, 200);
  const body = a1.json();
  assert.equal(body.ok, true);
  assert.equal(body.evidence[0].signalUrl.endsWith('0xsig1'), true);
  assert.equal((await ask()).statusCode, 200);
  const a3 = await ask();
  assert.equal(a3.statusCode, 429, 'the key\'s $0.02 a day is spent');
  assert.equal(recorded, 0.02);
  const bad = await app.inject({ method: 'POST', url: '/api/platform/v1/verify-claim', headers: { 'x-api-key': SECRET }, payload: { claim: 'x' } });
  assert.ok([400, 429].includes(bad.statusCode));
  const spec = await app.inject({ method: 'GET', url: '/api/platform/v1/openapi/coze' });
  assert.equal(spec.json().servers[0].url, 'https://example.test');
  const receipts = (await app.inject({ method: 'GET', url: '/api/platform/v1/receipts' })).json();
  assert.equal(receipts.receipts.length, 2);
  assert.equal(receipts.receipts[0].params, undefined, 'the public receipts list carries no params or answers');
  assert.equal(JSON.stringify(receipts).includes(SECRET), false);
  await app.close();
});

// ---------------------------------------------------------------------------
// Agent loop and evidence check
// ---------------------------------------------------------------------------

t('agent: figures are read with commas, and a report is checked against what it cites', () => {
  assert.deepEqual(figures('TVL $26,512,000,000 and APY 3.1%'), [26512000000, 3.1]);
  const ev = [{ id: 'E1', ok: true, fields: { tvl_usd: 26512000000 } }, { id: 'E2', ok: false, fields: null }] as never;
  const v = verifyReport({ title: '', decision: '', gaps: [], next_steps: [], findings: [
    { statement: 'Aave TVL is $26,512,000,000', evidence: ['E1'] },
    { statement: 'APY is 4.2%', evidence: ['E1'] },
    { statement: 'News is calm', evidence: ['E2'] },
    { statement: 'Made up', evidence: ['E9'] },
    { statement: 'No source', evidence: [] },
  ] }, ev, 'task');
  assert.deepEqual(v.findings.map((f) => f.status), ['grounded', 'figure-not-in-evidence', 'cites-no-answer', 'unknown-evidence', 'no-citation']);
  assert.equal(v.grounded, 1);
  const paid = [{ id: 'E1', ok: true, fields: { matched: false }, costUsd: 0.01 }, { id: 'E2', ok: true, fields: { active: true }, costUsd: 0.01 }] as never;
  const s = verifyReport({ title: '', decision: '', gaps: [], next_steps: [], findings: [{ statement: 'The screening cost $0.02 of the $0.1 budget', evidence: ['E1', 'E2'] }] }, paid, 'task', [0.1]);
  assert.equal(s.grounded, 1, 'amounts that the cited receipts add up to, and the session cap, are grounded');
});

t('agent: runs tool calls under its cap and stops on the final report', async () => {
  const { port } = fakePort(() => ({ fields: { price_usd: 1663.43 } }));
  const g = new SpendGuard({ capUsd: 0.05, perCallCapUsd: 0.02 });
  const def: AgentDef = { id: 'a', name: 'a', role: 'r', task: 'ETH price?', tools: ['ask_intent'], budget: { capUsd: 0.05, perCallCapUsd: 0.02 }, maxSteps: 3 };
  const replies = [
    'Sure: {"thought":"buy it","call":{"tool":"ask_intent","args":{"intent":"CRYPTO_PRICE_USD","params_json":"{\\"symbol\\":\\"ETH\\"}"}}}',
    '{"thought":"bad","call":{"tool":"rm_rf","args":{}}}',
    '```json\n{"thought":"done","final":{"title":"ETH","decision":"hold","findings":[{"statement":"ETH is $1663.43","evidence":["E1"]}],"gaps":[],"next_steps":[]}}\n```',
  ];
  const chat: ChatFn = async () => ({ text: replies.shift()!, promptTokens: 1, completionTokens: 1, servedBy: 'test', ms: 1 });
  const tr = await runAgent(def, createTools(new Desk(port, g)), g, chat);
  assert.equal(tr.steps.length, 3);
  assert.equal(tr.steps[1]!.outcome?.error, 'unknown tool');
  assert.equal(tr.report?.decision, 'hold');
  assert.equal(tr.verification.grounded, 1);
  assert.equal(tr.spend.spentUsd, 0.01);
});

// ---------------------------------------------------------------------------
// Coze workflows
// ---------------------------------------------------------------------------

const wfDir = resolve('integrations/platforms/coze/workflows');
const workflows = readdirSync(wfDir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(resolve(wfDir, f), 'utf8')) as Workflow);

t('workflow: references resolve with their types', () => {
  const ctx = { start: { a: [1, 2], s: 'x' } };
  assert.deepEqual(resolveRefs('{{start.a}}', ctx), [1, 2]);
  assert.equal(resolveRefs('v={{start.s}}', ctx), 'v=x');
});

t('workflow: three materially different workflows, each calling the plugin and deciding in a code node', async () => {
  assert.equal(workflows.length, 3);
  const tools = new Set(workflows.flatMap((w) => w.nodes.filter((n) => n.tool).map((n) => n.tool)));
  assert.deepEqual([...tools].sort(), ['counterparty_check', 'payment_check', 'verify_claim']);
  const canned: Record<string, Record<string, unknown>> = {
    counterparty_check: { ok: true, result: { name: 'X', recommendation: 'DECLINE', findings: [{ severity: 'block', title: 'Counterparty matches a sanctions list' }] }, evidence: [{ id: 'E1', intent: 'S', costUsd: 0.01 }], spend: { callUsd: 0.01 } },
    verify_claim: { ok: true, result: { claim: 'c', status: 'CONTRADICTED', verdicts: ['False'] }, evidence: [], spend: { callUsd: 0.01 } },
    payment_check: { ok: true, result: { verdict: 'not_delivered', reasons: ['no USDC reached the payee'], telegraphCheck: { consistent: true, note: 'agrees' } }, evidence: [], spend: { callUsd: 0.01 } },
  };
  const expect: Record<string, string> = { supplier_due_diligence: 'BLOCK', ad_claim_fact_check: 'BLOCK', crypto_payment_verification: 'REJECT_PAYMENT' };
  for (const wf of workflows) {
    const out = await runWorkflow(wf, wf.example_inputs[0]!.input, async (tool) => ({ status: 200, body: canned[tool]!, ms: 1 }));
    const r = (out.output as { result: Record<string, unknown> }).result;
    const got = wf.name === 'supplier_due_diligence' ? (r.suppliers as Array<{ action: string }>)[0]!.action : wf.name === 'ad_claim_fact_check' ? r.decision : r.action;
    assert.equal(got, expect[wf.name], wf.name);
  }
});

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

t('packages: committed files match the catalog (run platforms-generate.ts after a change)', () => {
  for (const [path, text] of Object.entries(generatedFiles())) assert.equal(readFileSync(resolve(path), 'utf8'), text, `${path} is stale`);
});

t('packages: OpenAPI 3.0 with an operationId per tool, object responses, no oneOf/anyOf', () => {
  for (const flavor of ['coze', 'adp', 'minds', 'full'] as const) {
    const doc = openApi(flavor) as { openapi: string; paths: Record<string, { post: { operationId: string; responses: Record<string, { content: Record<string, { schema: { type: string } }> }> } }> };
    assert.match(doc.openapi, /^3\.0\./);
    const text = JSON.stringify(doc);
    assert.equal(/"(oneOf|anyOf|allOf)"/.test(text), false);
    for (const op of Object.values(doc.paths)) {
      assert.ok(op.post.operationId);
      for (const r of Object.values(op.post.responses)) assert.equal(r.content['application/json']!.schema.type, 'object');
    }
  }
  assert.equal(TOOLS.length, 7);
});

for (const [name, fn] of tests) {
  try {
    await fn();
    passed++;
    console.log(`ok  ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}`);
    throw err;
  }
}
console.log(`\n${passed} passed`);
