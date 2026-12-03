/**
 * Case investigator tests (no network): case files, the question plan, the
 * checks that find discrepancies, the resolution reader, cost and scoring.
 * Field values are the ones the node returned in probes on 2026-11-30.
 */
import { strict as assert } from 'node:assert';
import { BLOCKED_INTENTS, BLOCKED_MINER_IDS } from '../shield/telegraph.js';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { normalizeCaseDeskRequest } from '../shield/commerce/caseDesk.js';
import {
  CaseInputError, INTENT_MENU, caseBrief, excludedMiner, MAX_ASKS_PER_CASE, MAX_FOLLOW_UPS, followUpSystem, inconclusive, questionKey, RESOLUTIONS, evidenceText, llmUsd, normalizeCase, planSystem, readPlan, readResolution, resultsTable, runCheck, same, summarize,
  type ArmResult, type BoughtFact, type CaseResult,
} from '../shield/commerce/caseInvestigator.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

const dir = resolve('cases/files');
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

t('every case file is an example case with a designed resolution its type allows', () => {
  assert.ok(files.length >= 9 && files.length <= 12, `${files.length} case files`);
  const cases = files.map((f) => normalizeCase(JSON.parse(readFileSync(join(dir, f), 'utf8'))));
  for (const c of cases) {
    assert.match(c.document, /^EXAMPLE CASE written by Truvian/);
    assert.ok(c.truthSources.length > 0, `${c.id} has no truth source`);
  }
  const want = { customer: ['OWED', 'NOT_OWED', 'NEEDS_EVIDENCE'], insurance: ['PAY', 'DENY', 'REFER'], security: ['GENUINE', 'FALSE_ALARM', 'INCOMPLETE'] } as const;
  for (const [type, set] of Object.entries(want)) for (const r of set) assert.ok(cases.some((c) => c.type === type && c.expected === r), `no ${type} case designed to end ${r}`);
});

t('a case file that is not marked as an example, or has an impossible resolution, is refused', () => {
  const base = { id: 'X', type: 'security', title: 't', document: 'd', expectedWhy: 'w', expected: 'GENUINE', example: true };
  assert.equal(normalizeCase(base).expected, 'GENUINE');
  assert.throws(() => normalizeCase({ ...base, example: false }), CaseInputError);
  assert.throws(() => normalizeCase({ ...base, expected: 'PAY' }), CaseInputError);
});

t('the plan keeps only menu intents with well-formed params, without duplicates, up to the limit', () => {
  const tx = '0x9b16ed815058951059e4d2b08674f6ed70ed0eff6e4e5a88f2cddd22e1a6c1d4';
  const plan = readPlan({ questions: [
    { intent: 'ONCHAIN_TX_LOOKUP_GENERAL', params: { tx_hash: tx, chain: 'Ethereum' }, why: 'paid?', checks: [{ field: 'to', op: 'eq', value: '0x4C6B0224c3e97a706e9f21dc7da21b380c30612a', assertedBy: 'policy' }, { field: 'x', op: 'like', value: 1 }] },
    { intent: 'ONCHAIN_TX_LOOKUP_GENERAL', params: { tx_hash: tx, chain: 'ethereum' } },
    { intent: 'ONCHAIN_TX_LOOKUP_GENERAL', params: { tx_hash: '0x1234', chain: 'ethereum' } },
    { intent: 'ONCHAIN_TX_LOOKUP_GENERAL', params: { tx_hash: tx.replace(/4$/, '5'), chain: 'solana' } },
    { intent: 'WEB_SEARCH_GENERAL', params: { q: 'x' } },
    { intent: 'CVE_LOOKUP_CVSS', params: { cve_id: 'CVE-2023-48795' } },
    { intent: 'FACT_CHECK_GENERAL', params: { claim: 'Cetus Protocol was exploited on 22 May 2025' } },
    { intent: 'NEWS_SEARCH_GENERAL', params: { query: 'Cetus exploit' } },
  ] });
  assert.equal(plan.questions.length, MAX_ASKS_PER_CASE);
  assert.deepEqual(plan.questions[0]!.params, { tx_hash: tx, chain: 'ethereum' });
  assert.equal(plan.questions[0]!.checks.length, 1, 'the check with an unknown op is dropped');
  for (const re of [/duplicate/, /tx_hash "0x1234"/, /chain "solana"/, /not on the menu/, /over the 3-ask limit/]) assert.ok(plan.dropped.some((d) => re.test(d)), re.source);
  assert.match(planSystem(), /ONCHAIN_TX_LOOKUP_GENERAL/);
  assert.ok(INTENT_MENU.every((m) => planSystem().includes(m.intent)));
});

t('checks only compare typed fields: a check on free text is dropped', () => {
  const plan = readPlan({ questions: [{ intent: 'FACT_CHECK_GENERAL', params: { claim: 'Cetus Protocol was exploited on 22 May 2025' }, checks: [
    { field: 'verdict', op: 'eq', value: 'True', assertedBy: 'claimant' },
    { field: 'reasoning', op: 'eq', value: 'an exploit during the period', assertedBy: 'policy' },
  ] }] });
  assert.deepEqual(plan.questions[0]!.checks.map((c) => c.field), ['verdict']);
  assert.ok(plan.dropped.some((d) => /check on reasoning/.test(d)));
});

t('follow-up: failed asks and Unverified or Mixed fact-checks are gaps; not_found is an answer; nothing is asked twice', () => {
  assert.match(inconclusive({ intent: 'CVE_LOOKUP_CVSS', ok: false, fields: null, error: 'http 500' })!, /ask failed \(http 500\)/);
  assert.match(inconclusive({ intent: 'FACT_CHECK_GENERAL', ok: true, fields: { verdict: 'Unverified' } })!, /Unverified/);
  assert.equal(inconclusive({ intent: 'FACT_CHECK_GENERAL', ok: true, fields: { verdict: 'True' } }), null);
  assert.equal(inconclusive({ intent: 'ONCHAIN_TX_LOOKUP_GENERAL', ok: true, fields: { status: 'not_found' } }), null);
  assert.match(inconclusive({ intent: 'MALWARE_DETECTION_HASH', ok: true, fields: { malicious: true } })!, /none of threat_level, match_count \(it has malicious\)/);
  const claim = { claim: 'Cetus Protocol was exploited on 22 May 2025' };
  const again = readPlan({ questions: [
    { intent: 'FACT_CHECK_GENERAL', params: claim },
    { intent: 'NEWS_SEARCH_GENERAL', params: { query: 'Cetus Protocol exploit May 2025' } },
    { intent: 'NEWS_SEARCH_GENERAL', params: { query: 'Cetus hack' } },
    { intent: 'FACT_CHECK_GENERAL', params: { claim: 'Cetus was hacked' } },
  ] }, MAX_FOLLOW_UPS, new Set([questionKey('FACT_CHECK_GENERAL', claim)]));
  assert.equal(again.questions.length, MAX_FOLLOW_UPS);
  assert.ok(again.dropped.some((d) => /duplicate/.test(d)));
  assert.match(followUpSystem(), /At most 2 questions/);
  const unv = runCheck({ field: 'verdict', op: 'eq', value: 'True', assertedBy: 'claimant' }, { verdict: 'Unverified' });
  assert.equal(unv.status, 'unverified', 'an Unverified verdict neither confirms nor contradicts');
});

t('checks: a recipient other than the one asserted is a discrepancy; addresses compare case-insensitively', () => {
  const fields = { status: 'confirmed', from: '0x883a4782bb328916705277cbfe1c7e5ed6bb68f3', to: '0x1753bbd218673a8e1c1b4566371a1c351047d17e', value_eth: 0.95810568 };
  assert.equal(runCheck({ field: 'to', op: 'eq', value: '0x4c6b0224c3e97a706e9f21dc7da21b380c30612a', assertedBy: 'customer' }, fields).status, 'contradicted');
  assert.equal(runCheck({ field: 'from', op: 'eq', value: '0x883A4782BB328916705277CBFE1C7E5ED6BB68F3', assertedBy: 'account' }, fields).status, 'holds');
  assert.equal(runCheck({ field: 'status', op: 'eq', value: 'confirmed', assertedBy: 'customer' }, fields).status, 'holds');
  assert.equal(runCheck({ field: 'value_eth', op: 'gte', value: 0.95, assertedBy: 'invoice' }, fields).status, 'holds');
});

t('checks: amounts compare as numbers; a ledger off by ten is a discrepancy', () => {
  const fields = { value_eth: 1.21313774 };
  assert.equal(runCheck({ field: 'value_eth', op: 'eq', value: '0.121313774', assertedBy: 'ledger' }, fields).status, 'contradicted');
  assert.equal(runCheck({ field: 'value_eth', op: 'eq', value: '1.21313774', assertedBy: 'customer' }, fields).status, 'holds');
  assert.equal(same(0.01, '0.010'), true);
  assert.equal(same('0x00ab', '0x0ab'), false, 'hex is compared as text, not as a number');
});

t('checks: a CVE scored below the alert\'s claim, booleans, and a failed ask', () => {
  const cve = { cve_id: 'CVE-2023-48795', cvss_score: 5.9, severity: 'MEDIUM' };
  assert.equal(runCheck({ field: 'severity', op: 'eq', value: 'CRITICAL', assertedBy: 'scanner' }, cve).status, 'contradicted');
  assert.equal(runCheck({ field: 'cvss_score', op: 'gte', value: 9, assertedBy: 'scanner' }, cve).status, 'contradicted');
  assert.equal(runCheck({ field: 'malicious', op: 'eq', value: true, assertedBy: 'EDR' }, { malicious: 'yes' }).status, 'holds');
  const failed = runCheck({ field: 'status', op: 'eq', value: 'confirmed', assertedBy: 'customer' }, null);
  assert.equal(failed.status, 'unverified');
  assert.equal(runCheck({ field: 'block_number', op: 'gte', value: 1, assertedBy: 'x' }, { status: 'not_found' }).status, 'unverified');
});

t('the resolution reader accepts only the case type\'s resolutions', () => {
  assert.equal(readResolution('customer', { resolution: 'owed', reasons: ['dup'] }, '').resolution, 'OWED');
  assert.equal(readResolution('security', { resolution: 'false alarm' }, '').resolution, 'FALSE_ALARM');
  const bad = readResolution('insurance', { resolution: 'OWED' }, '');
  assert.equal(bad.resolution, null);
  assert.match(bad.error!, /not one of PAY, DENY, REFER/);
  assert.deepEqual(RESOLUTIONS.insurance, ['PAY', 'DENY', 'REFER']);
  const brief = caseBrief(normalizeCase({ id: 'X', type: 'insurance', title: 't', document: 'd', expectedWhy: 'DESIGNED-REASON', expected: 'REFER', example: true }));
  for (const r of RESOLUTIONS.insurance) assert.match(brief, new RegExp(`- ${r}: `));
  assert.ok(!brief.includes('DESIGNED-REASON'), 'the designed reason never reaches the model');
});

t('evidence text says plainly when a fact was not bought', () => {
  const f: BoughtFact = { round: 1, intent: 'CVE_LOOKUP_CVSS', params: { cve_id: 'CVE-2026-78162' }, why: '', ok: false, fields: null, minerId: null, minerName: null, servedRank: null, costUsd: null, latencyMs: 1, receipt: null, signal: null, error: 'http 500', checks: [] };
  assert.match(evidenceText([f]), /NOT BOUGHT: the provider failed \(http 500\)/);
  assert.match(evidenceText([]), /No facts were bought/);
});

t('answers from a miner on the do-not-ask list are never used', () => {
  for (const id of BLOCKED_MINER_IDS) assert.equal(excludedMiner(id, 'anything'), true);
  assert.equal(excludedMiner('7377307', 'ChainWire Context-Preserving Transaction Lookup'), false);
  assert.ok(!INTENT_MENU.some((m) => BLOCKED_INTENTS.has(`${m.intent}_GENERAL`) || BLOCKED_INTENTS.has(m.intent)), 'no blocked intent is on the menu');
});

t('cost and scoring: hy4 list price, cost per resolved case, fixed and broken cases', () => {
  assert.equal(llmUsd(1_000_000, 0), 0.417);
  assert.equal(llmUsd(null, 10), null);
  const a = (correct: boolean, usd: number, tg = 0): ArmResult => ({ resolution: { resolution: null, reasons: [], discrepancies: [], evidenceNeeded: [], raw: '' }, correct, ms: 1000, llm: { calls: 1, promptTokens: 0, completionTokens: 0, usd, servedBy: 'Tencent' }, telegraphUsd: tg });
  const r = (id: string, alone: boolean, w: boolean): CaseResult => ({ id, type: 'customer', useCase: '', title: '', expected: 'OWED', alone: a(alone, 0.001), withTelegraph: { ...a(w, 0.002, 0.02), plan: { questions: [], dropped: [] }, followUp: null, facts: [], discrepanciesFound: 1, failedAsks: 0 } });
  const s = summarize([r('A', false, true), r('B', true, true), r('C', true, false)]);
  assert.deepEqual(s.changed, { fixed: ['A'], broke: ['C'] });
  assert.equal(s.alone.correct, 2);
  assert.equal(s.costPerResolvedCase.alone, 0.0015);
  assert.equal(s.costPerResolvedCase.withTelegraph, 0.033);
  assert.match(resultsTable([r('A', false, true)]), /\| A \| customer \| OWED \| none wrong \| none right \|/);
});

t('the Case Desk takes an insurance, security or customer case of 60 to 6000 characters, and titles it from the first line when no title is given', () => {
  const doc = 'Claim: our wallet lost 10 ETH in transaction 0xabc. Policy: theft to an address the insured controls is not covered.';
  const c = normalizeCaseDeskRequest({ type: 'insurance', document: doc });
  assert.equal(c.type, 'insurance');
  assert.equal(c.title, doc.slice(0, 80));
  assert.throws(() => normalizeCaseDeskRequest({ type: 'legal', document: doc }), /insurance, security or customer/);
  assert.throws(() => normalizeCaseDeskRequest({ type: 'security', document: 'too short' }), /at least 60 characters/);
  assert.throws(() => normalizeCaseDeskRequest({ type: 'security', document: 'x'.repeat(6001) }), /at most 6000/);
});

console.log(`\n${passed} passed`);
