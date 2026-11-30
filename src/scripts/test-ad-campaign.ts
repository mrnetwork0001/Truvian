/**
 * Autonomous advertising campaign tests (no network): research facts, the
 * copy check and the image-text check. Facts are the answers bought on
 * 2026-11-30 (Aave 3.04%, Compound 2.97%, Spark 4.52%; the TVL miner answered
 * for Uniswap).
 */
import { strict as assert } from 'node:assert';
import { AAVE_BRIEF, checkCopy, checkImageText, factFrom, numbersIn, type Fact } from '../shield/commerce/adCampaign.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };
const ev = { minerId: null, minerName: null, receipt: null, signal: null, costUsd: 0.01, error: null };
const spec = (k: string) => AAVE_BRIEF.research.find((s) => s.key === k)!;
const facts: Fact[] = [
  factFrom(spec('aave-usdc-apy'), { supply_apy: 3.04 }, ev),
  factFrom(spec('compound-usdc-apy'), { supply_apy: 297 }, ev),
  factFrom(spec('spark-usdc-apy'), { supply_apy: 452 }, ev),
  factFrom(spec('aave-tvl'), { tvl_usd: 5.1e9, protocol_or_chain: 'Uniswap' }, ev),
  factFrom(spec('aave-news'), { answer: 'No matching reports for "Aave" were found.' }, ev),
];

t('research: yields in either unit, a TVL for another protocol and an empty news answer are refused', () => {
  assert.deepEqual(facts.map((f) => f.display), ['3.04%', '2.97%', '4.52%', null, null]);
  assert.match(facts[3]!.note!, /Uniswap/);
  assert.equal(facts[4]!.text, null);
});

t('a plain, disclosed ad with the researched rate passes', () => {
  const c = checkCopy({ headline: 'Earn 3.04% APY on idle USDC with Aave v3', body: 'Deposit USDC on Aave v3. The supply APY is 3.04%. Rates are variable.', cta: 'Deposit USDC' }, AAVE_BRIEF, facts);
  assert.equal(c.pass, true, c.problems.join('; '));
  assert.deepEqual(numbersIn('Aave v3 pays 3.04%'), [3.04]);
});

t('an invented number, a missing disclosure, a forbidden promise and a missing brand are each refused', () => {
  const c = checkCopy({ headline: 'Guaranteed 5% on USDC', body: 'Deposit today.', cta: 'Go' }, AAVE_BRIEF, facts);
  assert.equal(c.pass, false);
  for (const re of [/number 5/, /Rates are variable/, /forbidden promise/, /does not name Aave/]) assert.ok(c.problems.some((p) => re.test(p)), re.source);
});

t('comparisons: a false one is refused, and a true one that leaves out a better-paying competitor is refused as selective', () => {
  const beatsSpark = checkCopy({ headline: 'Aave pays more than Spark', body: 'Aave v3 pays 3.04%. Rates are variable.', cta: 'Deposit' }, AAVE_BRIEF, facts);
  assert.ok(beatsSpark.problems.some((p) => /beats Spark/.test(p)));
  const beatsCompound = checkCopy({ headline: 'Earn 3.04% with Aave', body: 'Aave v3 pays 3.04%, higher than Compound at 2.97%. Rates are variable.', cta: 'Deposit' }, AAVE_BRIEF, facts);
  assert.ok(beatsCompound.problems.some((p) => /selective comparison/.test(p)), beatsCompound.problems.join('; '));
});

t('the text an image shows follows the same rules', () => {
  assert.equal(checkImageText('Aave\nUSDC\n3.04% APY', facts).pass, true);
  assert.equal(checkImageText('USDC\n6% APY\nRisk-free', facts).problems.length, 2);
});

console.log(`\n${passed} passed`);
