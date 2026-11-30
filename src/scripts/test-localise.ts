/**
 * Localisation tests (no network): number formats per market, the localised
 * text check, the back-translation check, the image-text check, FX reading,
 * the catalogue monitor's rule and the metrics.
 */
import { strict as assert } from 'node:assert';
import {
  assetVerdict, checkBackTranslation, fieldsMatch, misspellings, checkLocalImage, checkLocalised, fxLine, fxPer1000, judgeStated, localNumbers, MARKETS, metricsFor, splitFields, type LocalisedAsset,
} from '../shield/commerce/localise.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };
const es = MARKETS.find((m) => m.code === 'es-ES')!;
const ja = MARKETS.find((m) => m.code === 'ja-JP')!;
const pt = MARKETS.find((m) => m.code === 'pt-BR')!;
const NAMES = ['Aave', 'USDC', 'Ethereum'];
const SRC = 'Your idle USDC could be earning 3.04% APY\nIf you hold USDC in your self-custody wallet without putting it to use, deposit it on Aave v3 Ethereum to earn the variable supply rate. Rates are variable.\nLearn More';

t('decimal comma markets read 3,04 as 3.04 and 1.000 as 1000', () => {
  assert.deepEqual(localNumbers('gana 3,04 % en Aave v3', true), [[304, 3.04]]);
  assert.ok(localNumbers('1.000 USDC', true)[0]!.includes(1000));
  assert.deepEqual(localNumbers('年率3.04％', false), [[3.04]]);
});

t('a faithful Spanish translation passes', () => {
  const r = checkLocalised(SRC, 'Tu USDC inactivo podría ganar un 3,04 % APY\nSi tienes USDC en tu monedero de autocustodia sin usarlo, deposítalo en Aave v3 Ethereum para obtener la tasa variable de suministro. Las tasas son variables.\nMás información', es, NAMES);
  assert.equal(r.pass, true, r.problems.join('; '));
});

t('a lost number, an added number and a lost disclosure fail', () => {
  const r = checkLocalised(SRC, 'Tu USDC podría ganar un 3,4 % APY durante 12 meses en Aave Ethereum.\nMás información', es, NAMES);
  assert.equal(r.pass, false);
  assert.ok(r.problems.some((p) => p.includes('3.04')));
  assert.ok(r.problems.some((p) => p.includes('12')));
  assert.ok(r.problems.some((p) => p.includes('Rates are variable')));
});

t('a forbidden promise in the local language fails', () => {
  const r = checkLocalised(SRC, 'Seu USDC rende 3,04% garantido na Aave Ethereum. As taxas são variáveis.', pt, NAMES);
  assert.ok(r.problems.some((p) => p.includes('garantido')));
});

t('Japanese accepts the katakana spelling of Ethereum and needs 変動', () => {
  const ok = checkLocalised(SRC, '眠っているUSDCで3.04%のAPYを\nセルフカストディウォレットのUSDCをAave v3イーサリアムに預けて変動供給金利を得ましょう。金利は変動します。\n詳しく見る', ja, NAMES);
  assert.equal(ok.pass, true, ok.problems.join('; '));
  const bad = checkLocalised(SRC, '眠っているUSDCで3.04%のAPYを。Aave v3イーサリアム。', ja, NAMES);
  assert.ok(bad.problems.some((p) => p.includes('disclosure')));
  // Run 2's Japanese listing, refused by the narrower rule
  assert.equal(checkLocalised('Aave v3 USDC supply APY: 3.02%. Rates are variable.', 'Aave v3のイーサリアムUSDC供給APYは3.02％です。金利は可変です。', ja, NAMES).pass, true);
});

t('an untranslated text fails', () => {
  assert.ok(checkLocalised(SRC, SRC, es, NAMES).problems.includes('the text came back untranslated'));
});

t('the back-translation must keep the numbers', () => {
  assert.equal(checkBackTranslation(SRC, 'Your idle USDC could earn 3.04% APY on Aave v3.').pass, true);
  assert.equal(checkBackTranslation(SRC, 'Your idle USDC could earn 3% APY.').pass, false);
});

t('the image must show the brand and the rate, and nothing else numeric', () => {
  assert.equal(checkLocalImage('Aave\n3,04%', es, 'Aave', [3.04], [3.04]).pass, true);
  assert.equal(checkLocalImage('Aave\n3,40%', es, 'Aave', [3.04], [3.04]).pass, false);
  assert.equal(checkLocalImage('NONE', es, 'Aave', [3.04], [3.04]).pass, false);
  assert.ok(checkLocalImage('アーベ 3.04% 元本保証', ja, 'Aave', [3.04], [3.04]).problems.some((p) => p.includes('保証')));
});

t('the image check catches a misspelt product name', () => {
  assert.deepEqual(misspellings('Ganhe com depósitos de USDC no Etheroum', 'Ethereum'), ['Etheroum']);
  assert.deepEqual(misspellings('Aave Ethereum', 'Ethereum'), []);
  const r = checkLocalImage('Aave 3,02% Etheroum', pt, 'Aave', [3.02], [3.02], ['Ethereum']);
  assert.ok(r.problems.some((p) => p.includes('Etheroum')));
});

t('a split of a one-line translation must be that translation word for word', () => {
  const tr = 'Aave v3: Gana 3,04 % APY en USDC de Ethereum Deja de mantener tu USDC inactivo. Las tasas son variables. Comenzar a depositar';
  assert.equal(fieldsMatch(tr, { headline: 'Aave v3: Gana 3,04 % APY en USDC de Ethereum', body: 'Deja de mantener tu USDC inactivo. Las tasas son variables.', cta: 'Comenzar a depositar' }), true);
  assert.equal(fieldsMatch(tr, { headline: 'Aave v3: Gana 3,04 % APY en USDC', body: 'Deja de mantener tu USDC inactivo. Las tasas son variables.', cta: 'Comenzar a depositar' }), false);
  assert.equal(fieldsMatch(tr, { headline: '', body: tr, cta: '' }), false);
});

t('FX answers are read at the right scale or refused', () => {
  assert.equal(fxPer1000('EUR', 921.4).value, 921.4);
  assert.equal(Math.round(fxPer1000('JPY', 155.36).value!), 155360);
  assert.equal(Math.round(fxPer1000('EUR', 0.9214).value! * 10) / 10, 921.4);
  assert.equal(fxPer1000('BRL', 92140).value, null);
  assert.equal(fxLine(es, 921.437).text, '1.000 USDC ≈ 921,44 € al cambio de hoy.');
  assert.ok(fxLine(ja, 155360.4).text.includes('155,360'));
});

t('the catalogue monitor flags a figure that drifted', () => {
  const r = judgeStated([{ key: 'aave-usdc-apy', stated: 3.04, tolerance: { kind: 'pct', value: 0.25 } }, { key: 'fx-usd-eur', stated: 921.44, tolerance: { kind: 'rel', value: 0.02 } }], new Map([['aave-usdc-apy', 3.4], ['fx-usd-eur', 925]]));
  assert.deepEqual(r.map((x) => x.status), ['outdated', 'holds']);
  assert.equal(assetVerdict(r), 'outdated');
  assert.equal(assetVerdict(judgeStated([{ key: 'x', stated: 1, tolerance: { kind: 'rel', value: 0.02 } }], new Map())), 'unverified');
});

t('fields split back out of a translated block', () => {
  assert.deepEqual(splitFields('A\nB\nC\nD'), { headline: 'A', body: 'B C', cta: 'D', merged: false });
  assert.equal(splitFields('only one line').merged, true);
});

t('metrics count corrections, kept numbers and cost per usable asset', () => {
  const base = { kind: 'ad' as const, source: SRC, seedTranslation: null, comparison: { agree: false, disagreements: ['x'] }, stated: [], final: 'x', fields: null };
  const ok = (tr: string) => ({ translation: tr, evidence: {} as never, check: { pass: true, problems: [] }, backTranslation: null, backCheck: null, meaning: { score: 5, issues: [] } });
  const assets: LocalisedAsset[] = [
    { ...base, id: 'a', market: 'es-ES', attempts: [ok('3,04 %')], image: { attempts: [{ file: 'a.jpg', prompt: '', textShown: null, check: null, error: null }], accepted: true }, corrected: false, accepted: true },
    { ...base, id: 'b', market: 'ja-JP', attempts: [ok('3%'), ok('3.04%')], image: null, corrected: true, accepted: false },
  ];
  const m = metricsFor(assets, { telegraphUsd: 0.03, telegraphAsks: 3, images: 1, imageUsd: 0.018, seedTokens: 1000 });
  assert.equal(m.accepted, 1);
  assert.equal(m.correctionRate, 0.5);
  assert.deepEqual(m.factualAccuracy, { numbersChecked: 2, numbersKept: 1, rate: 0.5 });
  assert.equal(m.cost.perUsableAssetUsd, 0.048);
  assert.equal(m.telegraphVsSeedDisagreements, 2);
});

console.log(`\n${passed} localisation tests passed`);
