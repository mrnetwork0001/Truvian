/**
 * Creative QA tests (no network): decimals without floats, fact display, and
 * each of the five checks, the decision and the measurements.
 */
import { strict as assert } from 'node:assert';
import {
  canBeReference, checkBrand, checkContinuity, checkFactual, checkProduct, checkText, colourCoverage, correctedPrompt, decide, displayFact, EXAMPLE_BRIEFS, fillHeadline, formatDecimal, judge,
  labelledMetrics, levenshtein, numbersIn, parseComparison, parseDecimal, parseProduct, parseTranscription, pct, runMetrics, usd, wantsReference, yieldPercent,
  type QaAsset, type QaFact, type Reading,
} from '../shield/commerce/creativeQa.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

const fact = (key: string, unit: 'pct' | 'usd', value: string | null): QaFact => ({
  key, label: key, unit, value, display: value === null ? null : displayFact(unit, value), answered: value, note: null,
  check: { status: 'unchecked', note: '' }, evidence: { minerId: null, minerName: null, receipt: null, signal: null, costMicroUsd: 10_000, error: null },
});
const facts = new Map([fact('aave-usdc-apy', 'pct', '3.03948'), fact('compound-usdc-apy', 'pct', '2.97008'), fact('eth-usd', 'usd', '1657.4'), fact('base-transfer-usd', 'usd', '0.000213')].map((f) => [f.key, f]));
const brief = (id: string) => EXAMPLE_BRIEFS.find((b) => b.id === id)!;
const asset = (b: string, id: string) => brief(b).assets.find((a) => a.id === id)!;
const navy = [{ name: 'navy', hex: '#14213D', minBp: 300, bp: 4000 }, { name: 'orange', hex: '#F26A1B', minBp: 20, bp: 60 }];

t('decimals are scaled integers: parse, format and compare without floats', () => {
  assert.equal(parseDecimal('3.04'), 3_040_000_000_000_000_000n);
  assert.equal(parseDecimal('$1,657'), parseDecimal('1657.000'));
  assert.equal(parseDecimal('2e-4'), parseDecimal('0.0002'));
  assert.equal(parseDecimal('abc'), null);
  assert.equal(formatDecimal(parseDecimal('1657.5')!, 0, true), '1,658');
  assert.deepEqual(numbersIn('Aave v3 pays 3.04%, ETH $1,657 and 0.1+0.2').map((n) => formatDecimal(n, 2)), ['3.04', '1657.00', '0.10', '0.20']);
});

t('facts: yields in either unit, dollars by size', () => {
  assert.deepEqual(yieldPercent('304'), { pct: '3.04', note: null });
  assert.equal(yieldPercent('3.03948')!.pct, '3.03948');
  assert.equal(displayFact('pct', '3.03948'), '3.04%');
  assert.equal(displayFact('usd', '1657.4'), '$1,657');
  assert.equal(displayFact('usd', '12.345'), '$12.35');
  assert.equal(displayFact('usd', '0.000213'), '$0.00021');
  assert.equal(fillHeadline(asset('corvalo', 'b1'), facts).text, 'Earn 3.04% on USDC');
  assert.deepEqual(fillHeadline(asset('corvalo', 'b1'), new Map()).missing, ['aave-usdc-apy']);
});

t('factual: a bound that holds and the quoted fact pass; an invented number and a banned word fail with fixes', () => {
  assert.equal(checkFactual(brief('nimbrel'), asset('nimbrel', 'a1'), facts, ['Nimbrel', 'Send USDC on Base for under $0.01', 'Network fees vary']).pass, true);
  assert.equal(checkFactual(brief('tessaly'), asset('tessaly', 'c1'), facts, ['ETH today: $1,657']).pass, true);
  const bad = checkFactual(brief('nimbrel'), asset('nimbrel', 'a2'), facts, ['Your keys. Your USDC.', 'Free transfers', '24 words']);
  assert.deepEqual(bad.problems.map((p) => p.code).sort(), ['banned-claim', 'number-not-a-fact']);
  assert.ok(bad.problems.every((p) => p.fix));
});

t('factual: a comparison the facts do not support cannot be fixed by regenerating', () => {
  const flipped = new Map(facts);
  flipped.set('compound-usdc-apy', fact('compound-usdc-apy', 'pct', '3.5'));
  const v = checkFactual(brief('corvalo'), asset('corvalo', 'b3'), flipped, ['Corvalo', 'Pays more than Compound']);
  assert.equal(v.problems[0]!.code, 'claim-false');
  assert.equal(v.problems[0]!.fix, null);
  assert.equal(checkFactual(brief('corvalo'), asset('corvalo', 'b3'), facts, ['Pays more than Compound']).pass, true);
});

t('text: the headline exactly, case and misreads named, stray words refused', () => {
  const b = brief('nimbrel');
  assert.equal(checkText(b, 'Your keys. Your USDC.', ['NIMBREL', 'Your keys. Your USDC.', 'Network fees vary']).pass, true);
  assert.equal(checkText(b, 'Your keys. Your USDC.', ['YOUR KEYS. YOUR USDC.']).problems[0]!.code, 'headline-case');
  const wrong = checkText(b, 'Send USDC on Base for under $0.01', ['Send USDC on Base for under $0.10', 'Wallet connected', 'Balance']);
  assert.deepEqual(wrong.problems.map((p) => p.code), ['headline-wrong', 'unapproved-text']);
  assert.match(wrong.problems[0]!.detail, /closest line read: "Send USDC on Base for under \$0.10"/);
  assert.match(wrong.problems[1]!.detail, /"wallet", "connected", "balance"/);
});

t('brand: approved spellings pass; a misspelling, a missing disclosure and a short colour fail', () => {
  const b = brief('nimbrel');
  assert.equal(checkBrand(b, ['NIMBREL', 'Network fees vary'], navy).pass, true);
  const v = checkBrand(b, ['Nimbral', 'Network fee vary'], [navy[0]!, { ...navy[1]!, bp: 5 }]);
  assert.deepEqual(v.problems.map((p) => p.code), ['name-missing', 'name-misspelled', 'disclosure-missing', 'colour-short']);
  assert.match(v.problems[1]!.fix!, /N-I-M-B-R-E-L/);
});

t('colour shares are counted in integer basis points', () => {
  const px = new Uint8Array([0x14, 0x21, 0x3d, 0x20, 0x2a, 0x40, 0xff, 0xff, 0xff, 0xf2, 0x6a, 0x1b]);
  assert.deepEqual(colourCoverage(px, brief('nimbrel').brand.colours).map((c) => c.bp), [5000, 2500]);
});

t('product and continuity: answers off the brief and a differing part are named', () => {
  const b = brief('tessaly');
  assert.deepEqual(parseProduct('{"count": 1, "card": "black", "stripe": "yes", "chip": "gold"}', b), { count: 1, answers: { card: 'black', stripe: 'yes', chip: 'gold' } });
  assert.equal(checkProduct(b, parseProduct('{"count": 1, "card": "black", "stripe": "yes", "chip": "gold"}', b)!).pass, true);
  const p = checkProduct(b, parseProduct('```json\n{"count": 2, "card": "purple", "stripe": "yes", "chip": "chrome"}\n```', b)!);
  assert.deepEqual(p.problems.map((x) => x.code), ['count', 'attribute-card', 'attribute-chip']);
  const c = parseComparison('{"same": "no", "differences": ["stripe", "background"]}', b, 'c1-try1.jpg')!;
  assert.deepEqual(c.differences, ['stripe']);
  assert.equal(checkContinuity(b, c).pass, false);
  assert.equal(checkContinuity(b, 'reference').pass, true);
  assert.equal(parseComparison('not json', b, 'x'), null);
});

t('decision: all pass accepts, fixable problems regenerate, an unread answer or a false claim goes to a person', () => {
  const b = brief('nimbrel');
  const good: Reading = { text: ['Nimbrel', 'Your keys. Your USDC.', 'Network fees vary'], product: { count: 1, answers: { body: 'white', button: 'one', screen: 'yes' } }, colours: navy };
  assert.equal(decide(judge(b, asset('nimbrel', 'a2'), facts, good, 'reference')), 'accept');
  const off = judge(b, asset('nimbrel', 'a2'), facts, { ...good, product: { count: 1, answers: { body: 'black', button: 'one', screen: 'yes' } } }, 'reference');
  assert.equal(decide(off), 'regenerate');
  const problems = off.flatMap((v) => v.problems);
  assert.equal(wantsReference(problems), true);
  assert.match(correctedPrompt('base', problems), /^base\nCorrections, because the previous image was refused: The hardware wallet body must be matte white\.$/);
  assert.equal(decide(judge(b, asset('nimbrel', 'a2'), facts, { ...good, text: null }, 'reference')), 'person');
  assert.deepEqual(parseTranscription('NONE'), []);
  assert.deepEqual(parseTranscription('- Nimbrel\n\nNetwork fees vary'), ['Nimbrel', 'Network fees vary']);
  assert.equal(levenshtein('Nimbral', 'Nimbrel'), 1);
});

t('a reference must pass the text, brand and product checks, not only the product', () => {
  const b = brief('tessaly');
  const misspelt: Reading = { text: ['Tessaly', 'Spend your ETH anywhere', 'TESSALY', 'TESSAL', 'Crypto prices are volatile'], product: { count: 1, answers: { card: 'black', stripe: 'yes', chip: 'gold' } }, colours: [{ name: 'purple', hex: '#6B3FD4', minBp: 30, bp: 60 }, { name: 'black', hex: '#111111', minBp: 500, bp: 7000 }] };
  assert.equal(canBeReference(judge(b, asset('tessaly', 'c2'), facts, misspelt, 'reference')), false);
  assert.equal(canBeReference(judge(b, asset('tessaly', 'c2'), facts, { ...misspelt, text: misspelt.text!.filter((l) => l !== 'TESSAL') }, 'reference')), true);
});

t('measurements: first-pass rejects, corrections, agreement and cost per usable asset', () => {
  const att = (file: string, decision: 'accept' | 'regenerate' | 'person', failing: Array<'text' | 'brand'> = []) => ({
    n: 1, file, prompt: '', reference: null, error: null, reading: null, continuity: null, decision,
    verdicts: (['factual', 'text', 'brand', 'product', 'continuity'] as const).map((check) => ({ check, pass: !(failing as string[]).includes(check), problems: (failing as string[]).includes(check) ? [{ check, code: 'x', detail: '', fix: 'f' }] : [] })),
  });
  const assets: QaAsset[] = [
    { brief: 'x', id: 'a', format: 'feed', headline: '', attempts: [att('a-try1.jpg', 'accept')], status: 'accepted', reason: null },
    { brief: 'x', id: 'b', format: 'feed', headline: '', attempts: [att('b-try1.jpg', 'regenerate', ['text']), { ...att('b-try2.jpg', 'accept'), n: 2 }], status: 'accepted', reason: null },
    { brief: 'x', id: 'c', format: 'feed', headline: '', attempts: [att('c-try1.jpg', 'regenerate', ['brand']), { ...att('c-try2.jpg', 'regenerate', ['brand']), n: 2 }, { ...att('c-try3.jpg', 'regenerate', ['brand']), n: 3 }], status: 'needs-person', reason: null },
  ];
  const m = runMetrics(assets);
  assert.deepEqual([m.firstPass.rejected, m.firstPass.rejectBp, m.firstPass.byCheck.text, m.firstPass.byCheck.brand, m.afterCorrection.rejected, m.afterCorrection.corrected, m.afterCorrection.regenerations, m.needsPerson], [2, 6666, 1, 1, 1, 1, 3, 1]);
  const labels = [
    { file: 'a-try1.jpg', usable: true, failing: [], note: '' }, { file: 'b-try1.jpg', usable: false, failing: ['text' as const], note: '' }, { file: 'b-try2.jpg', usable: true, failing: [], note: '' },
    { file: 'c-try1.jpg', usable: true, failing: [], note: '' }, { file: 'c-try2.jpg', usable: false, failing: ['brand' as const], note: '' }, { file: 'c-try3.jpg', usable: false, failing: ['brand' as const], note: '' },
  ];
  const lm = labelledMetrics({ assets, cost: { telegraphMicroUsd: 30_000, telegraphAnswers: 3, telegraphReusedMicroUsd: 10_000, imageNanoUsd: 6 * 18_000_000, seedNanoUsd: 2_000_000, prices: { imageNanoUsd: 18_000_000, seedInNanoUsdPerToken: 250, seedOutNanoUsdPerToken: 2_000 } } }, labels);
  assert.deepEqual(lm.agreement, { agree: 5, bp: 8333, trueAccept: 2, falseAccept: 0, trueReject: 3, falseReject: 1 });
  assert.deepEqual([lm.withoutQa.usable, lm.withoutQa.perUsableNanoUsd, lm.withQa.usableDelivered, lm.withQa.costNanoUsd, lm.withQa.perUsableNanoUsd, lm.withQa.reviews], [2, 27_000_000, 2, 150_000_000, 75_000_000, 1]);
  assert.equal(usd(27_000_000), '$0.0270');
  assert.equal(pct(6666), '66.6%');
});

console.log(`\n${passed} passed`);
