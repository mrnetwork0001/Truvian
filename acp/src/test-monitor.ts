/**
 * Offline tests of the monitoring desk (#56), the books, and the orchestrator's
 * pure parts (#55): a stand-in Buyer answers instead of Telegraph, nothing is
 * signed or paid.   npx tsx src/test-monitor.ts
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { marginOf, modelCost, summarize, type BookLine } from './books.js';
import { assess } from './discover.js';
import { fulfil, loadState, monitorRequestOf, plan, saveState, type Buyer } from './monitor.js';
import type { IntelligenceAnswer } from './shield.js';
import { buildRequirement, checkOfacScreen, checkAddressRisk, planSubtasks } from './supplyChain.js';

let pass = 0;
const test = async (name: string, f: () => unknown | Promise<unknown>) => {
  await f();
  pass++;
  console.log(`ok  ${name}`);
};

const answer = (intent: string, fields: Record<string, unknown> | null): IntelligenceAnswer => ({
  intent, params: {}, ok: fields !== null, answer: fields, fieldStatus: {}, error: fields ? null : 'timeout',
  telegraph: { minerId: '1', minerName: 'm', servedRank: 1, costUsd: 0.01, receipt: { hash: '0xr' }, signalHash: '0xs', signal: 'https://node/signal/0xs', latencyMs: 5 },
});

function fakeBuyer(world: { sanctioned: Record<string, boolean>; active: Record<string, boolean> }, calls: string[]): Buyer {
  return {
    async ask(intent, params) {
      calls.push(intent);
      const name = String(params.name ?? params.company);
      if (intent.startsWith('SANCTIONS')) return answer(intent, { matched: world.sanctioned[name] ?? false, matches: world.sanctioned[name] ? [name.toUpperCase()] : [] });
      return answer(intent, { legal_name: name, active: world.active[name] ?? true });
    },
    async investigate() {
      calls.push('INVESTIGATE');
      return { id: 'memo0001', sha256: 'x', signature: '0x', signer: '0x', url: '/api/work/memo0001', memo: { kind: 'investigation', recommendation: 'DECLINE', recommendationRule: 'r', findings: [], case: null, llm: { provider: 'tencent-hunyuan', model: 'tencent/hy4', calls: 2, promptTokens: 1000, completionTokens: 500, totalTokens: 1500 }, cost: { telegraphUsd: 0.02, paidRequests: 2, failedRequests: 0, llmTokens: 1500 } } };
    },
    memoUrl: (id) => `https://truvian.xyz/api/work/${id}`,
  };
}

const STATE = '/tmp/truvian-acp-test-monitor.json';

await test('requirement: valid, and what is wrong when not', () => {
  const ok = monitorRequestOf({ subscriptionId: 'a:b', period: 1, watch: [{ entity: 'Acme Ltd', jurisdiction: 'GB' }] });
  assert.ok(ok && typeof ok !== 'string' && ok.watch[0]!.role === 'counterparty');
  assert.equal(monitorRequestOf({ entity: 'x' }), null);
  assert.match(String(monitorRequestOf({ subscriptionId: 'a:b', period: 0, watch: [{ entity: 'Acme', jurisdiction: 'GB' }] })), /period/);
  assert.match(String(monitorRequestOf({ subscriptionId: 'a:b', period: 1, watch: [] })), /watch/);
});

await test('baseline reports only what already needs action, and investigates it once', async () => {
  rmSync(STATE, { force: true });
  const calls: string[] = [];
  const buyer = fakeBuyer({ sanctioned: { 'Bad Exchange OU': true }, active: {} }, calls);
  const state = loadState(STATE);
  const d = await fulfil(buyer, state, '0xC', 'j1', { subscriptionId: 's1', period: 1, watch: [{ company: 'Bad Exchange OU', jurisdiction: 'Estonia', role: 'counterparty' }, { company: 'Good Corp', jurisdiction: 'US', role: 'supplier' }] });
  saveState(STATE, state);
  assert.equal(d.baseline, true);
  assert.deepEqual(d.materialChanges.map((c) => c.kind), ['sanctioned']);
  assert.equal(d.materialChanges[0]!.investigation?.memoId, 'memo0001');
  assert.deepEqual(d.noChange, ['Good Corp']);
  assert.equal(calls.filter((c) => c === 'INVESTIGATE').length, 1);
  assert.equal(d.cost.telegraphAnswers, 4 + 2);
  assert.equal(d.cost.telegraphUsd, 0.06);
  assert.equal(d.cost.modelUsd, modelCost('tencent/hy4', 1000, 500));
});

await test('a second subscriber in the same period shares the answers and the investigation', async () => {
  const calls: string[] = [];
  const buyer = fakeBuyer({ sanctioned: { 'Bad Exchange OU': true }, active: {} }, calls);
  const state = loadState(STATE);
  const first = await fulfil(buyer, state, '0xC', 'j1', { subscriptionId: 's1', period: 1, watch: [{ company: 'Bad Exchange OU', jurisdiction: 'Estonia', role: 'counterparty' }] });
  const d = await fulfil(buyer, state, '0xC', 'j2', { subscriptionId: 's2', period: 1, watch: [{ company: 'Bad Exchange OU', jurisdiction: 'Estonia', role: 'counterparty' }] });
  saveState(STATE, state);
  assert.equal(first.cost.telegraphAnswers, 0, 'bought in the previous test, within the sharing window');
  assert.equal(d.cost.telegraphUsd, 0);
  assert.equal(d.materialChanges[0]!.investigation?.reused, true);
  assert.ok(d.evidence.every((e) => !e.boughtByThisJob));
  assert.equal(calls.length, 0);
});

await test('next period: nothing changed, nothing reported, and the registry is not bought again', async () => {
  const state = loadState(STATE);
  // age the facts past the sharing window
  for (const s of Object.values(state.subjects)) { if (s.sanctions) s.sanctions.at -= 3_600_000; if (s.registry) s.registry.at -= 3_600_000; }
  const calls: string[] = [];
  const world = { sanctioned: { 'Bad Exchange OU': true } as Record<string, boolean>, active: { 'Good Corp': false } as Record<string, boolean> };
  const buyer = fakeBuyer(world, calls);
  saveState(STATE, state);
  const d = await fulfil(buyer, state, '0xC', 'j3', { subscriptionId: 's1', period: 2, watch: [{ company: 'Bad Exchange OU', jurisdiction: 'Estonia', role: 'counterparty' }, { company: 'Good Corp', jurisdiction: 'US', role: 'supplier' }] });
  saveState(STATE, state);
  assert.equal(d.baseline, false);
  assert.equal(d.comparedWithPeriod, 1);
  assert.deepEqual(calls.filter((c) => c.startsWith('CORPORATE')).length, 0, 'registry is younger than 24 h: not bought again');
  assert.deepEqual(d.materialChanges.map((c) => `${c.company}:${c.kind}`), []);
  assert.deepEqual(d.noChange.sort(), ['Bad Exchange OU', 'Good Corp']);
  assert.equal(d.cost.telegraphAnswers, 2, 'two sanctions screens');
});

await test('a material change is reported and investigated', async () => {
  const state = loadState(STATE);
  for (const s of Object.values(state.subjects)) { if (s.sanctions) s.sanctions.at -= 86_400_000 * 2; if (s.registry) s.registry.at -= 86_400_000 * 2; }
  const calls: string[] = [];
  const buyer = fakeBuyer({ sanctioned: { 'Bad Exchange OU': true }, active: { 'Good Corp': false } }, calls);
  const d = await fulfil(buyer, state, '0xC', 'j4', { subscriptionId: 's1', period: 3, watch: [{ company: 'Bad Exchange OU', jurisdiction: 'Estonia', role: 'counterparty' }, { company: 'Good Corp', jurisdiction: 'US', role: 'supplier' }] });
  assert.deepEqual(d.materialChanges.map((c) => `${c.company}:${c.kind}`), ['Good Corp:registry-inactive']);
  assert.equal(d.materialChanges[0]!.investigation?.reused, false);
  assert.deepEqual(d.noChange, ['Bad Exchange OU']);
  assert.equal(d.cost.telegraphAnswers, 4 + 2);
  saveState(STATE, state);
});

await test('plan: what is due', () => {
  const state = loadState(STATE);
  const p = plan(state, { company: 'Bad Exchange OU', jurisdiction: 'Estonia', role: 'counterparty' }, Date.now());
  assert.deepEqual(p, { sanctions: false, registry: false });
  assert.deepEqual(plan(state, { company: 'New Co', jurisdiction: 'US', role: 'supplier' }, Date.now()), { sanctions: true, registry: true });
});

await test('books: margin and summary', () => {
  const l = { outcome: 'completed' as const, priceUsd: 0.02, receivedUsd: 0.019, passThroughUsd: 0, returnedUsd: 0, telegraphUsd: 0.01, telegraphAnswers: 1, modelTokens: 0, modelUsd: 0, model: null, subcontractUsd: 0 };
  assert.equal(marginOf(l), 0.009);
  assert.equal(marginOf({ ...l, outcome: 'rejected' }), -0.01);
  const pass = { ...l, priceUsd: 0.05, receivedUsd: 0.045, passThroughUsd: 0.2, returnedUsd: 0.05, subcontractUsd: 0.15 };
  assert.equal(marginOf(pass), 0.035, 'pass-through spent on specialists is not margin');
  const line = (o: Partial<BookLine>): BookLine => ({ useCase: '#56', offering: 'x', jobId: '1', customer: 'c', provider: 'p', labels: { customer: 'c', provider: 'p' }, fundedUsd: 0.02, acpFeeUsd: 0.001, deliveryMs: 1000, settleMs: 2000, marginUsd: 0.009, txs: [], note: '', at: '', ...l, ...o });
  const s = summarize([line({}), line({ outcome: 'rejected', marginUsd: -0.01, deliveryMs: 3000 })]);
  assert.equal(s.reliabilityPct, 50);
  assert.equal(s.customerSpendUsd, 0.02);
  assert.equal(s.meanDeliveryMs, 2000);
});

await test('discovery: only fixed fees within the cap', () => {
  const o = { name: 'x', description: '', deliverable: '', requirements: {}, slaMinutes: 5, priceType: 'fixed', priceValue: 0.1, requiredFunds: false, isHidden: false, isPrivate: false };
  assert.equal(assess(o, 0.25).eligible, true);
  assert.equal(assess({ ...o, priceValue: 0.3 }, 0.25).eligible, false);
  assert.equal(assess({ ...o, requiredFunds: true }, 0.25).eligible, false);
  assert.equal(assess({ ...o, priceType: 'percentage' }, 0.25).eligible, false);
});

await test('orchestrator: subtasks from the requirement', () => {
  const p = planSubtasks({ entity: 'Acme Ltd', jurisdiction: 'GB', domain: 'acme.com', wallets: [{ chain: 'base', address: '0x' + '1'.repeat(40) }] });
  assert.deepEqual(p.map((s) => s.skill).sort(), ['address-risk', 'corporate-footprint', 'sanctions-address']);
  assert.deepEqual(planSubtasks({ entity: 'Acme Ltd', jurisdiction: 'GB' }), []);
});

await test('orchestrator: an OFAC address screen is checked against Telegraph', () => {
  const clean = { matched: false, entries: [] };
  assert.equal(checkOfacScreen(clean, { listed: false, matches: [] }).status, 'consistent');
  assert.equal(checkOfacScreen({ matched: true, entries: [{ name: 'GARANTEX EUROPE OU' }] }, { listed: true, matches: ['GARANTEX EUROPE OU'] }).status, 'consistent');
  assert.equal(checkOfacScreen({ matched: false }, { listed: true, matches: ['GARANTEX EUROPE OU'] }).status, 'contradicted');
  assert.equal(checkOfacScreen('no json here', null).status, 'unverifiable');
});

await test('orchestrator: an address risk claim is checked against the chain', () => {
  assert.equal(checkAddressRisk({ verdict: 'low', reasons: ['an EOA'] }, { isContract: false }).status, 'consistent');
  assert.equal(checkAddressRisk({ verdict: 'low', isContract: true }, { isContract: false }).status, 'contradicted');
  assert.equal(checkAddressRisk({}, { isContract: true }).status, 'unverifiable');
});

await test('orchestrator: a requirement is filled from each offering\'s own schema', () => {
  const i = { entity: 'Coinbase, Inc.', domain: 'coinbase.com' };
  assert.deepEqual(buildRequirement('corporate-footprint', { required: ['q'], properties: { q: { type: 'string' } } }, i), { q: '"Coinbase, Inc." coinbase.com' });
  assert.deepEqual(buildRequirement('corporate-footprint', '{"required":["domain"],"properties":{"domain":{}}}', i), { domain: 'coinbase.com' });
  assert.deepEqual(buildRequirement('address-risk', { required: ['chain', 'address'], properties: { chain: { enum: ['base', 'ethereum'] }, address: {} } }, { chain: 'ethereum', address: '0xabc' }), { chain: 'ethereum', address: '0xabc' });
  assert.equal(buildRequirement('address-risk', { required: ['chain', 'address'], properties: { chain: { enum: ['solana'] }, address: {} } }, { chain: 'ethereum', address: '0xabc' }), null);
  assert.equal(buildRequirement('sanctions-address', { required: ['ticker'], properties: { ticker: {} } }, { address: '0xabc' }), null);
});

rmSync(STATE, { force: true });
console.log(`\n${pass} passed`);
