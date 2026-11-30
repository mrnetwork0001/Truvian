/**
 * No-network tests for the benchmark's metric, checks and summary.
 *
 *   npx tsx src/econ/test-econ.ts
 *
 * The chrF expectations were computed with sacrebleu 2.6.0 (CHRF() defaults)
 * on 2026-11-30, so the TypeScript metric is checked against the reference
 * implementation, not against itself.
 */
import assert from 'node:assert/strict';
import { anchors, checkOutput, corpusChrf, fulfilled, numbers, percentile, rightScript, sentenceChrf } from './metrics.js';
import { callCostUsd } from './providers.js';
import { summarize, type BenchRecord } from './report.js';
import { selectBackend } from '../nvidia/backends.js';

let passed = 0;
const test = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

const DE_H = 'Die Besprechung beginnt um 9:30 Uhr in Raum 12B.', DE_R = 'Das Meeting beginnt um 9:30 Uhr im Raum 12B.';
const ZH_H = '我们现在有4个月大的老鼠。', ZH_R = '他补充道：“我们现在有 4 个月大没有糖尿病的老鼠。”';

test('sentence chrF matches sacrebleu 2.6.0 (German)', () => close(sentenceChrf(DE_H, DE_R), 66.53205489537272));
test('sentence chrF matches sacrebleu 2.6.0 (Chinese)', () => close(sentenceChrf(ZH_H, ZH_R), 39.60257806410918));
test('corpus chrF matches sacrebleu 2.6.0', () => close(corpusChrf([{ hyp: DE_H, ref: DE_R }, { hyp: ZH_H, ref: ZH_R }]), 56.60357811020299));
test('chrF of identical text is 100, of empty text 0', () => {
  close(sentenceChrf(DE_R, DE_R), 100);
  assert.equal(sentenceChrf('', DE_R), 0);
});

test('numbers drop separators', () => assert.deepEqual(numbers('It cost 1,200.50 in 2023'), ['120050', '2023']));
test('anchors keep only what the reference keeps verbatim', () => {
  const a = anchors('The NASA probe launched in 2021 from Florida.', 'NASAの探査機は2021年にフロリダから打ち上げられた。');
  assert.deepEqual(a, { numbers: ['2021'], names: ['NASA'] }); // Florida is transliterated by the reference, so not required
  assert.deepEqual(anchors('The NASA probe launched in 2021 from Florida.', 'NASAの探査機は2021年にフロリダから打ち上げられた。', 'ja').names, [], 'names are not required in Japanese');
});
test('script checks', () => {
  assert.ok(rightScript('Das ist gut.', 'de', 'That is good.'));
  assert.ok(!rightScript('That is good.', 'de', 'That is good.'), 'English handed back is not German');
  assert.ok(rightScript('这很好。', 'zh', 'x'));
  assert.ok(!rightScript('これは良い。', 'zh', 'x'), 'kana is not Chinese');
  assert.ok(rightScript('これは良い。', 'ja', 'x'));
  assert.ok(!rightScript('这很好。', 'ja', 'x'), 'no kana is not Japanese');
});
test('checkOutput flags a dropped number and an empty answer', () => {
  const src = 'The meeting starts at 9:30 in Room 12B.';
  const good = checkOutput(DE_H, src, DE_R, 'de');
  assert.ok(fulfilled(good), JSON.stringify(good));
  const bad = checkOutput('Die Besprechung beginnt morgens in Raum 12B.', src, DE_R, 'de');
  assert.ok(!bad.numbersKept && !fulfilled(bad));
  assert.deepEqual(bad.missing, ['number 9', 'number 30']);
  assert.ok(!fulfilled(checkOutput('', src, DE_R, 'de')));
  assert.ok(!checkOutput(`${DE_H} Note: I translated "meeting" as Besprechung because it is more formal in German business usage.`, src, DE_R, 'de').saneLength);
});
test('percentile is nearest-rank', () => {
  assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], 95), 19);
  assert.equal(percentile([], 50), null);
});
test('cost: billed cost wins, else tokens x list price, else unknown', () => {
  const price = { inUsdPerM: 1, outUsdPerM: 2, source: 't', billed: false };
  close(callCostUsd({ price }, { billedUsd: 0.5, promptTokens: 1, completionTokens: 1 })!, 0.5);
  close(callCostUsd({ price }, { billedUsd: null, promptTokens: 100, completionTokens: 50 })!, 200 / 1e6);
  assert.equal(callCostUsd({ price: null }, { billedUsd: null, promptTokens: 100, completionTokens: 50 }), null);
});
test('summary: failure rate, fulfilled, cost per fulfilled', () => {
  const rec = (over: Partial<BenchRecord>): BenchRecord => ({ system: 's', id: 'x', target: 'de', source: 'a', reference: DE_R, output: DE_H, error: null, chrf: 66.5, checks: null, fulfilled: true, latencyMs: 1000, promptTokens: 10, completionTokens: 5, costUsd: 0.001, costBilled: true, servedBy: null, attempts: 1, ...over });
  const [row] = summarize([rec({}), rec({ fulfilled: false, latencyMs: 3000 }), rec({ output: null, error: 'HTTP 500', costUsd: null, latencyMs: null, fulfilled: false })]);
  assert.equal(row!.tasks, 3);
  assert.equal(row!.failed, 1);
  assert.equal(row!.fulfilled, 1);
  close(row!.totalCostUsd!, 0.002);
  close(row!.costPerFulfilledUsd!, 0.002);
  assert.equal(row!.p50Ms, 1000);
  close(row!.chrf.de!, 66.53, 0.01);
});

test('miner backend: default is NIM, unknown names are refused', () => {
  assert.equal(selectBackend(undefined).id, 'nim');
  assert.equal(selectBackend('').id, 'nim');
  assert.equal(selectBackend('hunyuan').id, 'hunyuan');
  assert.equal(selectBackend('SEED').id, 'seed');
  assert.throws(() => selectBackend('gpt'), /TRANSLATE_BACKEND/);
});

console.log(`\n${passed} tests passed`);
