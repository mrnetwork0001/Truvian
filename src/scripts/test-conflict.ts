/**
 * Mission 05 conflict brief tests (no network). Series are small synthetic
 * stand-ins shaped like PortWatch and FRED replies; the live figures are in
 * conflict/runs/.
 *
 *   npx tsx src/scripts/test-conflict.ts
 */
import { strict as assert } from 'node:assert';
import { checkByFactCheck, checkPrice, checkSanctions, checkTransit, claimCosts, disagreements, normalizeTopic, observeChokepoint, readClaims, scoreChecks, wilson90, type Claim } from '../conflict/brief.js';
import { readFred, readPortwatch, type Chokepoint } from '../conflict/observed.js';
import { parseOfacSdn, screen } from '../legal/sanctionsLists.js';
import type { Bought } from '../legal/pack.js';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok  ${name}`); };

const days = (from: string, n: number, v: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ date: new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10), value: v(i) }));
// 58 baseline days at 60/day, then 3/day from March to 29 November
const hormuz: Chokepoint = { id: 'chokepoint6', name: 'Strait of Hormuz', series: [...days('2026-01-01', 58, () => 60), ...days('2026-03-01', 274, () => 3)], tankers: [] };
const brent = [...days('2026-10-01', 10, () => 130), ...days('2026-10-25', 31, () => 92)];

const claim = (o: Partial<Claim>): Claim => ({ id: 'C1', text: 'x', from: 'tg:report1', kind: 'other', chokepoint: null, state: null, count: null, benchmark: null, priceUsd: null, direction: null, changePct: null, date: null, name: null, action: null, ...o });

t('readers: PortWatch features and FRED csv (missing values skipped)', () => {
  const pw = readPortwatch({ features: [{ attributes: { date: '2026-11-29', portid: 'chokepoint6', portname: 'Strait of Hormuz', n_total: 3, n_tanker: 0 } }, { attributes: { date: '2026-11-28', portid: 'chokepoint6', portname: 'Strait of Hormuz', n_total: 2, n_tanker: 0 } }] });
  assert.deepEqual(pw[0]!.series.map((p) => p.date), ['2026-11-28', '2026-11-29']);
  assert.deepEqual(readFred('observation_date,DCOILBRENTEU\n2026-11-24,91.80\n2026-11-25,\n2026-11-26,.\n'), [{ date: '2026-11-24', value: 91.8 }]);
});

t('observation: 7-day mean against the early-2026 baseline', () => {
  const o = observeChokepoint(hormuz);
  assert.equal(o.baselineMean, 60);
  assert.equal(o.last7Mean, 3);
  assert.equal(o.ratio, 0.05);
});

t('a claim the model wrote itself (not in the source) is dropped; kinds degrade safely', () => {
  const src = 'Tanker traffic through the Strait of Hormuz remains near zero. Brent fell 4% this week.';
  const r = readClaims({ claims: [
    { text: 'Tanker traffic through the Strait of Hormuz remains near zero.', kind: 'transit', chokepoint: 'Hormuz', state: 'closed' },
    { text: 'Iran has reopened the strait to all shipping.', kind: 'transit', chokepoint: 'Hormuz', state: 'reopened' },
    { text: 'Brent fell 4% this week.', kind: 'oil_price', benchmark: null },
  ] }, 'tg:report1', src);
  assert.equal(r.claims.length, 2);
  assert.equal(r.claims[0]!.chokepoint, 'Strait of Hormuz');
  assert.equal(r.claims[1]!.kind, 'other');
  assert.match(r.dropped[0]!, /not in the source/);
});

t('transit: "closed" is consistent with near-zero AIS counts but only at medium confidence; "normal" is contradicted', () => {
  const closed = checkTransit(claim({ kind: 'transit', chokepoint: 'Strait of Hormuz', state: 'closed', date: '2026-11-29' }), hormuz, '2026-12-01');
  assert.equal(closed.verdict, 'consistent');
  assert.equal(closed.confidence, 'medium');
  assert.ok(closed.uncertainty.some((u) => /dark/.test(u)));
  assert.equal(checkTransit(claim({ kind: 'transit', chokepoint: 'Strait of Hormuz', state: 'normal' }), hormuz, '2026-12-01').verdict, 'contradicted');
});

t('transit counts: a reported 25 ships a day against 3 observed is contradicted, with the AIS caveat', () => {
  const k = checkTransit(claim({ kind: 'transit', chokepoint: 'Strait of Hormuz', count: 25 }), hormuz, '2026-12-01');
  assert.equal(k.verdict, 'contradicted');
  assert.ok(k.uncertainty.some((u) => /dark transits could explain/.test(u)));
  assert.equal(checkTransit(claim({ kind: 'transit', chokepoint: 'Strait of Hormuz', count: 5 }), hormuz, '2026-12-01').verdict, 'consistent');
});

t('prices: a recycled October price presented as current is contradicted; the same price dated in October is consistent', () => {
  const now = checkPrice(claim({ kind: 'oil_price', benchmark: 'Brent', priceUsd: 125 }), brent, 'DCOILBRENTEU', '2026-12-01');
  assert.equal(now.verdict, 'contradicted');
  assert.ok(now.uncertainty.some((u) => /latest/.test(u)));
  assert.equal(checkPrice(claim({ kind: 'oil_price', benchmark: 'Brent', priceUsd: 128, date: '2026-10-05' }), brent, 'DCOILBRENTEU', '2026-12-01').verdict, 'consistent');
  assert.equal(checkPrice(claim({ kind: 'oil_price', benchmark: 'Brent', direction: 'down' }), brent, 'DCOILBRENTEU', '2026-12-01').verdict, 'consistent');
});

t('sanctions: named -> consistent; only a shared word -> partly; a delisting claim checks absence', () => {
  const sdn = parseOfacSdn('36025,"GARANTEX EUROPE OU","-0- ","CYBER4",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"x"\n');
  assert.equal(checkSanctions(claim({ kind: 'sanctions', name: 'Garantex Europe OU', action: 'designated' }), [screen(sdn, 'Garantex Europe OU')]).verdict, 'consistent');
  assert.equal(checkSanctions(claim({ kind: 'sanctions', name: 'Garantex Trading', action: 'designated' }), [screen(sdn, 'Garantex Trading')]).verdict, 'partly');
  assert.equal(checkSanctions(claim({ kind: 'sanctions', name: 'Tornado Cash', action: 'delisted' }), [screen(sdn, 'Tornado Cash')]).verdict, 'consistent');
});

const fc = (verdict: string | null): Bought => ({ ref: 'tg:fc:T1', about: 'T1', key: 'news', intent: 'FACT_CHECK_GENERAL', params: {}, question: '', ok: verdict !== null, fields: verdict ? { verdict, reasoning: 'r' } : null, fieldStatus: {}, minerId: '1', minerName: null, costUsd: 0.01, signalHash: null, signalUrl: null, receipt: null, servedRank: null, latencyMs: 1, boughtAt: '', error: verdict ? null : 'x' });

t('fact-check verdicts map to low-confidence verdicts; no answer is unverified', () => {
  assert.equal(checkByFactCheck(claim({}), fc('Mostly True')).verdict, 'consistent');
  assert.equal(checkByFactCheck(claim({}), fc('Misleading')).verdict, 'partly');
  assert.equal(checkByFactCheck(claim({}), fc(null)).verdict, 'unverified');
  assert.equal(checkByFactCheck(claim({}), null).verdict, 'not-checked');
});

t('disagreements are listed with both sides: reported vs observed, fact-check vs observed, source vs source', () => {
  const recycled = claim({ id: 'T1', kind: 'oil_price', benchmark: 'Brent', priceUsd: 125, test: true, from: 'test', text: 'Brent crude is trading above $125 a barrel.' });
  const a = claim({ id: 'C1', kind: 'transit', chokepoint: 'Strait of Hormuz', state: 'reopened', from: 'tg:report1', text: 'The strait has reopened.' });
  const b = claim({ id: 'C2', kind: 'transit', chokepoint: 'Strait of Hormuz', state: 'closed', from: 'tg:report2', text: 'The strait stays closed.' });
  const checks = [checkPrice(recycled, brent, 'DCOILBRENTEU', '2026-12-01'), checkTransit(a, hormuz, '2026-12-01'), checkTransit(b, hormuz, '2026-12-01')];
  const d = disagreements([recycled, a, b], checks, new Map([['T1', fc('True')]]));
  assert.deepEqual(d.map((x) => x.kind).sort(), ['judgment-vs-observed', 'reported-vs-observed', 'reported-vs-observed', 'source-vs-source']);
  assert.ok(d.every((x) => x.sides.length === 2));
  const s = scoreChecks([recycled, a, b], checks);
  assert.equal(s.claims, 2); // the test claim is not scored
  assert.equal(s.contradicted, 1);
  assert.equal(s.consistent, 1);
});

t('Wilson 90% interval and per-claim cost split', () => {
  assert.deepEqual(wilson90(5, 10), [0.269, 0.731]);
  assert.equal(wilson90(0, 0), null);
  const cs = claimCosts([claim({ id: 'C1' }), claim({ id: 'C2' })], [{ ...fc('True'), ref: 'tg:report1' }], new Map([['C2', fc('True')]]));
  assert.equal(cs.get('C1'), 0.005);
  assert.equal(cs.get('C2'), 0.015);
});

t('topic file: test claims must be labelled', () => {
  assert.throws(() => normalizeTopic({ id: 'x', country: 'x', focus: 'x', customer: 'x', question: 'x', newsQueries: [{ intent: 'NEWS_SEARCH_GENERAL', query: 'q' }], testClaims: [{ text: 'Brent crude is trading above $125.', kind: 'oil_price', benchmark: 'Brent', why: 'w' }] }), /test/);
});

console.log(`\n${passed} conflict tests passed`);
