/**
 * NVIDIA translation miner tests (no network): language names to Riva codes,
 * the call plan (direct with English on one side, through English otherwise),
 * and the intent's 80-character brief.
 */
import { strict as assert } from 'node:assert';
import { brief, findLanguage, LANGUAGES, plan } from '../nvidia/languages.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

t('37 language entries, codes lowercase and unique', () => {
  const base = new Set(LANGUAGES.map((l) => l.code.split('-')[0]));
  assert.ok(base.size >= 34);
  for (const l of LANGUAGES) assert.equal(l.code, l.code.toLowerCase());
  assert.equal(new Set(LANGUAGES.map((l) => l.code)).size, LANGUAGES.length);
});

t('names, codes and phrasing resolve', () => {
  assert.equal(findLanguage('French')?.code, 'fr');
  assert.equal(findLanguage(' into French ')?.code, 'fr');
  assert.equal(findLanguage('zh-CN')?.code, 'zh-cn');
  assert.equal(findLanguage('zh_TW')?.code, 'zh-tw');
  assert.equal(findLanguage('Simplified Chinese')?.code, 'zh-cn');
  assert.equal(findLanguage('Chinese')?.code, 'zh-cn');
  assert.equal(findLanguage('pt-BR')?.code, 'pt-br');
  assert.equal(findLanguage('nb')?.code, 'no');
  assert.equal(findLanguage('Klingon'), null);
  assert.equal(findLanguage(''), null);
  assert.equal(findLanguage(42), null);
});

t('English on one side: one direct call', () => {
  assert.deepEqual(plan(findLanguage('en')!, findLanguage('fr')!).map((s) => s.system), ['en-fr']);
  assert.deepEqual(plan(findLanguage('de')!, findLanguage('en')!).map((s) => s.system), ['de-en']);
  assert.deepEqual(plan(findLanguage('en')!, findLanguage('zh-CN')!).map((s) => s.system), ['en-zh-cn']);
});

t('two non-English languages go through English', () => {
  assert.deepEqual(plan(findLanguage('fr')!, findLanguage('de')!).map((s) => s.system), ['fr-en', 'en-de']);
});

t('same language: nothing to translate', () => {
  assert.equal(plan(findLanguage('fr')!, findLanguage('French')!).length, 0);
});

t('brief is the text up to 80 characters, counting characters not bytes', () => {
  assert.equal(brief('Bonjour'), 'Bonjour');
  const long = '日'.repeat(100);
  assert.equal(Array.from(brief(long)).length, 80);
});

console.log(`\n${passed} passed`);
