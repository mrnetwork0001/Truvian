/**
 * Tests for exactInteger (src/config/intParam.ts): whole-number params in
 * the form the Telegraph node sends them.
 *
 *   npx tsx src/scripts/test-int-param.ts
 */
import { strict as assert } from 'node:assert';
import { exactInteger } from '../config/intParam.js';

const cases: Array<[unknown, string | null]> = [
  ['21000000', '21000000'], [21000000, '21000000'], ['  1000 ', '1000'], ['007', '7'], ['0', '0'],
  ['2.1e+07', '21000000'], ['7.3467314e+07', '73467314'], ['1e+06', '1000000'], ['1E6', '1000000'],
  ['1.2345678e+07', '12345678'], ['2.10e+01', '21'], ['2.150e+02', '215'],
  ['2.15e+00', null], ['1.5e+00', null], ['1.23456789e+07', null], ['-5', null], ['1e-3', null],
  ['12.0', null], ['0x10', null], ['', null], [null, null], ['abc', null], ['1,000', null],
];
for (const [input, want] of cases) assert.equal(exactInteger(input), want, `exactInteger(${JSON.stringify(input)})`);
assert.equal(exactInteger('1234567890123456', 15), null, 'max digits');
assert.equal(exactInteger(Number.MAX_SAFE_INTEGER), '9007199254740991');
console.log(`${cases.length + 2} passed`);
