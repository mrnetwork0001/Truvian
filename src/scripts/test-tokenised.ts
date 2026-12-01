/**
 * No-network tests for the tokenised-asset desk (Ethereum use case #52):
 * marks, figures read from issuer pages, registry answers, decisions, the
 * asset list's own consistency.
 *
 *   npx tsx src/scripts/test-tokenised.ts
 */
import { strict as assert } from 'node:assert';
import { getAddress } from 'viem';
import { TOKENISED_ASSETS } from '../tokenised/assets.js';
import { PROBE_RECIPIENT, revertReason, wholeUnits } from '../tokenised/read.js';
import { checkAgainstIssuerTotal, daysUntil, decide, parseUsdFigure, readRegistry, reconcileNumber, sameEntity, strikeMark, watchHits } from '../tokenised/rules.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

t('mark: supply x NAV to the cent; no NAV, no mark', () => {
  assert.equal(strikeMark(1_106_567.138893, 117.454761, 'oracle').markUsd, 129_971_578.83);
  assert.equal(strikeMark(45_326.803, null, 'ETF price off chain').markUsd, null);
  assert.match(strikeMark(45_326.803, null, 'ETF price off chain').basis, /off chain/);
});

t('issuer figures: $316.16M, $1.97B, 659,752,196; junk is null', () => {
  assert.equal(parseUsdFigure('316.16M'), 316_160_000);
  assert.equal(parseUsdFigure('$1.97B'), 1_970_000_000);
  assert.equal(parseUsdFigure('659,752,196'), 659_752_196);
  assert.equal(parseUsdFigure('n/a'), null);
});

t('Ethereum cannot hold more than the issuer says exists on all chains', () => {
  assert.equal(checkAgainstIssuerTotal(1.27e9, 1.97e9, 'USDY outstanding', [])!.severity, 'info');
  assert.equal(checkAgainstIssuerTotal(2.5e9, 1.97e9, 'USDY outstanding', [])!.severity, 'act');
  assert.equal(checkAgainstIssuerTotal(null, 1.97e9, 'x', []), null);
});

t('whole units are exact for 6 and 18 decimals', () => {
  assert.equal(wholeUnits(167073797547549n, 6), 167_073_797.547549);
  assert.equal(wholeUnits(45326803000001158878263n, 18), 45_326.803);
});

t('registry: the answered legal name must be the entity asked for', () => {
  assert.ok(sameEntity('Backed Assets (JE) Limited', 'BACKED ASSETS (JE) LIMITED'));
  assert.ok(!sameEntity('Ondo I LP', 'OnDosis AB'));
  assert.equal(readRegistry('Ondo I LP', { legal_name: 'OnDosis AB', active: false }).status, 'different-entity');
  assert.equal(readRegistry('Circle International Bermuda Limited', { legal_name: 'Circle International Bermuda Limited', active: 'active', registration_id: '55555' }).status, 'confirmed');
  assert.equal(readRegistry('Superstate Services LLC', { legal_name: 'Superstate Services LLC', active: 'dissolved' }).status, 'inactive');
  assert.equal(readRegistry('x', null).status, 'unanswered');
});

t('reconciliation within 0.5%, against the chain', () => {
  assert.equal(reconcileNumber({ total_supply: 167_073_797 }, 'total_supply', 167_073_797.55).status, 'agrees');
  assert.equal(reconcileNumber({ total_supply: 69_290_000_000 }, 'total_supply', 167_073_797.55).status, 'disagrees');
  assert.equal(reconcileNumber(null, 'total_supply', 1).status, 'unanswered');
});

t('decision: paused blocks, termination exits, act reviews, uncertain conditions', () => {
  const mark = strikeMark(100, 1, 'fixed');
  assert.equal(decide({ paused: true, terminationDays: null, findings: [], mark }).decision, 'DO_NOT_PROCEED');
  assert.equal(decide({ paused: false, terminationDays: 30, findings: [], mark }).decision, 'REDEEM_OR_EXIT');
  assert.equal(decide({ paused: false, terminationDays: null, findings: [{ severity: 'act', topic: 'restrictions', text: 'x', evidence: [] }], mark }).decision, 'REVIEW');
  assert.equal(decide({ paused: false, terminationDays: null, findings: [{ severity: 'uncertain', topic: 'issuer', text: 'y', evidence: [] }], mark }).decision, 'PROCEED_WITH_CONDITIONS');
  assert.equal(decide({ paused: false, terminationDays: null, findings: [{ severity: 'info', topic: 'activity', text: 'z', evidence: [] }], mark }).decision, 'PROCEED_IF_ELIGIBLE');
  assert.equal(decide({ paused: false, terminationDays: null, findings: [], mark: strikeMark(1, null, 'off chain') }).decision, 'PROCEED_WITH_CONDITIONS');
});

t('dates and watch words', () => {
  assert.equal(daysUntil('2026-12-01', '2026-12-31'), 30);
  assert.deepEqual(watchHits('Backed announces termination of all bTokens; redemptions continue'), ['terminat']);
  assert.deepEqual(watchHits(null), []);
});

t('a revert is an answer; a timeout is not', () => {
  assert.equal(revertReason(new Error('The request took too long to respond.')), null);
  assert.equal(revertReason(Object.assign(new Error('Execution reverted with reason: x'), { shortMessage: 'Execution reverted', details: 'execution reverted' })), 'reverted (no reason given)');
  assert.equal(PROBE_RECIPIENT.length, 42);
});

t('asset list: checksummed addresses, unique symbols, disclosure indexes in range, every raw quote has a marker', () => {
  const seen = new Set<string>();
  for (const a of TOKENISED_ASSETS) {
    assert.ok(!seen.has(a.symbol)); seen.add(a.symbol);
    assert.doesNotThrow(() => getAddress(a.address));
    for (const c of a.conflicts ?? []) for (const i of c.disclosures) assert.ok(a.disclosures[i], `${a.symbol} conflict index ${i}`);
    for (const e of a.expectControl ?? []) assert.ok(a.disclosures[e.disclosure], `${a.symbol} expectControl index`);
    for (const d of a.disclosures) if (d.readBy === 'raw') assert.ok(d.marker, `${a.symbol}: raw quote without a marker`);
    assert.ok(a.offChain.length > 0);
  }
  assert.equal(TOKENISED_ASSETS.length, 9);
});

console.log(`\n${passed} passed`);
