/**
 * Continuous creative intelligence tests (no network): yield units, claims
 * against facts, and the fixed check on generated copy. The fact values are
 * the answers bought on 2026-11-30.
 */
import { strict as assert } from 'node:assert';
import { claimsFor, display, EXAMPLE_CAMPAIGNS, factsFor, judgeClaims, numbersIn, qaCheck, verdictFor, yieldPercent, type FactKey, type FactReading } from '../shield/commerce/creativeWatch.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

const fact = (key: FactKey, value: number | null, unit: 'pct' | 'usd' | 'gwei'): FactReading => ({
  key, value, display: value === null ? null : display(unit, value), answered: value, note: null,
  check: { status: 'unchecked', note: '', chainValue: null },
  evidence: { minerId: null, minerName: null, receipt: null, signal: null, costUsd: 0.01, latencyMs: null, error: null },
});
const facts = [fact('aave-usdc-apy', 3.04, 'pct'), fact('compound-usdc-apy', 2.97, 'pct'), fact('eth-usd', 1658.16, 'usd'), fact('base-gas-gwei', 0.006004, 'gwei'), fact('base-transfer-usd', 0.0002, 'usd')];
const byKey = new Map(facts.map((f) => [f.key, f]));
const campaign = (id: string) => EXAMPLE_CAMPAIGNS.find((c) => c.id === id)!;

t('a yield answered in percent or in basis points reads the same', () => {
  assert.equal(yieldPercent(3.04).pct, 3.04);
  assert.equal(yieldPercent(297).pct, 2.97);
  assert.equal(display('pct', 2.97), '2.97%');
  assert.equal(display('usd', 1658.16), '$1,658');
  assert.equal(display('usd', 0.0002), '$0.0002');
});

t('claims against the 30 Nov facts: stale yield and a reversed comparison are outdated; the price and fee claims hold', () => {
  assert.equal(verdictFor(judgeClaims(campaign('savings-aave').creative, byKey)), 'outdated');
  assert.equal(verdictFor(judgeClaims(campaign('compare-compound').creative, byKey)), 'outdated');
  assert.equal(verdictFor(judgeClaims(campaign('exchange-eth').creative, byKey)), 'current');
  assert.equal(verdictFor(judgeClaims(campaign('wallet-base').creative, byKey)), 'current');
});

t('a fact with no usable answer leaves the ad unverified, never outdated or current', () => {
  const missing = new Map(byKey); missing.set('aave-usdc-apy', fact('aave-usdc-apy', null, 'pct'));
  assert.equal(verdictFor(judgeClaims(campaign('savings-aave').creative, missing)), 'unverified');
  assert.equal(verdictFor(judgeClaims(campaign('compare-compound').creative, missing)), 'unverified');
});

t('numbers in copy: prices, percents and fees count; digits in a name do not', () => {
  assert.deepEqual(numbersIn('Earn 3.04% on Aave v3, ETH at $1,658, fees $0.0002.'), [3.04, 1658, 0.0002]);
  assert.deepEqual(numbersIn('Aave v3 and Compound v3'), []);
});

t('the copy check: only bought facts, no forbidden promise', () => {
  const good = qaCheck({ headline: 'Earn 3.04% on your USDC with Aave v3', body: 'Aave v3 pays 3.04% a year on USDC today; Compound pays 2.97%.', cta: 'Start earning' }, facts);
  assert.equal(good.pass, true);
  assert.deepEqual(good.cites.sort(), ['aave-usdc-apy', 'compound-usdc-apy']);
  const invented = qaCheck({ headline: 'Earn 3.1% on USDC', body: 'Up to 5% for new users.', cta: 'Join' }, facts);
  assert.equal(invented.pass, false);
  assert.equal(invented.problems.filter((p) => /not one of the facts/.test(p)).length, 2);
  const promise = qaCheck({ headline: 'Guaranteed 3.04% on USDC', body: 'Risk-free savings.', cta: 'Join' }, facts);
  assert.equal(promise.pass, false);
});

t('accepted copy carries claims at the values it quotes, so the next cycle can judge it', () => {
  assert.deepEqual(claimsFor(['aave-usdc-apy'], byKey), [{ kind: 'equals', fact: 'aave-usdc-apy', stated: 3.04 }]);
  const moved = new Map(byKey); moved.set('aave-usdc-apy', fact('aave-usdc-apy', 3.5, 'pct'));
  assert.equal(verdictFor(judgeClaims({ headline: '', body: '', cta: '', claims: claimsFor(['aave-usdc-apy'], byKey) }, moved)), 'outdated');
});

t('a campaign is given only its own facts: a lending ad cannot quote Base gas', () => {
  assert.deepEqual(factsFor(campaign('compare-compound'), facts).map((f) => f.key).sort(), ['aave-usdc-apy', 'compound-usdc-apy']);
  assert.equal(qaCheck({ headline: 'Compound pays 2.97%', body: 'Base gas is 0.00601 gwei.', cta: 'Deposit' }, factsFor(campaign('compare-compound'), facts)).pass, false);
});

console.log(`\n${passed} passed`);
