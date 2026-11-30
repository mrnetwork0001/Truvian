/**
 * Builds the benchmark's fixed workload from FLORES-200 devtest.
 *
 *   curl -O https://dl.fbaipublicfiles.com/nllb/flores200_dataset.tar.gz
 *   tar -xzf flores200_dataset.tar.gz
 *   npx tsx src/econ/build-workload.ts <path to flores200_dataset> [n=40]
 *
 * Picks n English sentences deterministically (every k-th devtest line of at
 * most 256 UTF-8 bytes, Telegraph's on-chain limit for the `text` param) and
 * writes them with their German, Spanish, Simplified Chinese and Japanese
 * references to nvidia/econ/data/flores200-devtest-40.jsonl.
 *
 * FLORES-200 is licensed CC BY-SA 4.0 (github.com/facebookresearch/flores,
 * README "Licenses"); the sample is redistributed under the same licence with
 * attribution, see nvidia/econ/data/LICENSE.md.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: npx tsx src/econ/build-workload.ts <flores200_dataset dir> [n]');
const n = Number(process.argv[3] ?? 40);
const read = (code: string) => readFileSync(join(dir, 'devtest', `${code}.devtest`), 'utf8').split('\n').filter((l, i, a) => i < a.length - 1 || l !== '');
const en = read('eng_Latn');
const refs = { de: read('deu_Latn'), es: read('spa_Latn'), zh: read('zho_Hans'), ja: read('jpn_Jpan') };
for (const [k, v] of Object.entries(refs)) if (v.length !== en.length) throw new Error(`${k} has ${v.length} lines, English ${en.length}`);

const ok = en.map((s, i) => ({ s, i })).filter(({ s }) => s.length >= 40 && Buffer.byteLength(s, 'utf8') <= 256);
const step = Math.floor(ok.length / n);
const picked = ok.filter((_, j) => j % step === 0).slice(0, n);

const out = resolve('nvidia/econ/data');
mkdirSync(out, { recursive: true });
const lines = picked.map(({ s, i }) => JSON.stringify({ id: `flores200-devtest-${i + 1}`, line: i + 1, en: s, de: refs.de[i], es: refs.es[i], zh: refs.zh[i], ja: refs.ja[i] }));
writeFileSync(join(out, 'flores200-devtest-40.jsonl'), lines.join('\n') + '\n');
console.log(`${picked.length} sentences of ${ok.length} eligible (every ${step}th) -> nvidia/econ/data/flores200-devtest-40.jsonl`);
