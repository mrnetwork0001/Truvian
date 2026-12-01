/**
 * No-network tests for the trade desk (Alibaba use case #58): tariff parsing,
 * duty per origin, rules of origin, FX and freight-index parsing, landed cost,
 * the decision, the brief's number check and the order monitor.
 *
 *   npx tsx src/scripts/test-trade.ts
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { BLOCKED_INTENTS } from '../shield/telegraph.js';
import { CASES, REQUIREMENTS, type SourcingOption, type TradeCase } from '../trade/cases.js';
import { fxAnswer, isoFromDayMonth, portAudit, slackDays, waitHours } from '../trade/desk.js';
import { cross, fxRange, parseEcb, parseWci } from '../trade/market.js';
import { decide, landedCost, naiveLanded, numbersNotInFacts, orderChanges, requirementGaps, shelfCheck, type OptionFacts } from '../trade/rules.js';
import { checkRule, dutyFor, originVerdict, parseCommodity, parseOrigin, pctOf, schemeForPreference, type Making } from '../trade/tariff.js';
import type { Bought } from '../treasury/buyer.js';

let passed = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); passed++; console.log(`ok  ${name}`); };

// A JSON:API commodity document shaped like HMRC's (8712003020, read 1 Dec 2026), cut down
const area = (id: string, description: string, children: string[] = []) => ({ type: 'geographical_area', id, attributes: { description }, relationships: { children_geographical_areas: { data: children.map((c) => ({ type: 'geographical_area', id: c })) } } });
const measure = (id: string, typeId: string, areaId: string, dutyId: string | null, extra: { ac?: string; start?: string; end?: string | null; imp?: boolean } = {}) => ({
  type: 'measure', id, attributes: { effective_start_date: extra.start ?? '2021-01-01T00:00:00.000Z', effective_end_date: extra.end ?? null, import: extra.imp ?? true },
  relationships: { measure_type: { data: { type: 'measure_type', id: typeId } }, geographical_area: { data: { type: 'geographical_area', id: areaId } }, ...(dutyId ? { duty_expression: { data: { type: 'duty_expression', id: dutyId } } } : {}), ...(extra.ac ? { additional_code: { data: { type: 'additional_code', id: extra.ac } } } : {}) },
});
const doc = {
  data: { attributes: { description: 'Consigned from Cambodia, Pakistan or the Philippines' } },
  included: [
    { type: 'measure_type', id: '103', attributes: { description: 'Third country duty' } },
    { type: 'measure_type', id: '142', attributes: { description: 'Tariff preference' } },
    { type: 'measure_type', id: '552', attributes: { description: 'Definitive anti-dumping duty' } },
    { type: 'measure_type', id: '305', attributes: { description: 'Value added tax' } },
    { type: 'measure_type', id: '277', attributes: { description: 'Import prohibition' } },
    area('1011', 'ERGA OMNES'), area('1062', 'Developing Countries Trading Scheme (DCTS) - Comprehensive Preferences', ['KH', 'BD']), area('KH', 'Cambodia'), area('1400', 'Areas subject to VAT or Excise'), area('KP', 'North Korea'),
    { type: 'duty_expression', id: 'd14', attributes: { base: '14.00 %' } },
    { type: 'duty_expression', id: 'd0', attributes: { base: '0.00 %' } },
    { type: 'duty_expression', id: 'd485', attributes: { base: '48.50 %' } },
    { type: 'duty_expression', id: 'dnone', attributes: { base: '' } },
    { type: 'duty_expression', id: 'd20', attributes: { base: '20.00 %' } },
    { type: 'additional_code', id: 'a35', attributes: { code: 'C035', description: 'A and J (Cambodia) Co., Ltd' } },
    { type: 'additional_code', id: 'a999', attributes: { code: 'C999', description: 'All Other Overseas Exporters (Residual Rate)' } },
    measure('1', '103', '1011', 'd14'),
    measure('2', '142', '1062', 'd0'),
    measure('3', '552', '1011', 'd485'),
    measure('4', '552', 'KH', 'dnone', { ac: 'a35', end: '2029-08-30T00:00:00.000Z' }),
    measure('5', '552', 'KH', 'd485', { ac: 'a999', end: '2029-08-30T00:00:00.000Z' }),
    measure('6', '305', '1400', 'd20'),
    measure('7', '277', 'KP', null),
    measure('8', '552', '1011', 'd485', { imp: false }),
  ],
};
const kh = parseCommodity('uk', '8712003020', doc, 'x', '2026-12-01T00:00:00Z');

await t('tariff: measures parsed with percent, additional codes and dates', () => {
  assert.equal(kh.measures.length, 8);
  assert.equal(pctOf('48.50 %'), 48.5);
  assert.equal(pctOf('2.00 EUR'), null);
  const m5 = kh.measures.find((m) => m.id === '5')!;
  assert.equal(m5.additionalCode, 'C999');
  assert.equal(m5.end, '2029-08-30');
  assert.equal(kh.page, 'https://www.trade-tariff.service.gov.uk/commodities/8712003020');
});

await t('tariff: Cambodia pays one 48.5% anti-dumping duty (origin residual over erga omnes), DCTS 0% via its group, named exporter listed', () => {
  const v = dutyFor(kh, 'KH');
  assert.equal(v.thirdCountry?.pct, 14);
  assert.equal(v.preference?.pct, 0);
  assert.equal(v.preference?.area, '1062');
  assert.equal(v.remedies.length, 1);
  assert.equal(v.remedies[0]!.pct, 48.5);
  assert.equal(v.remedies[0]!.area, 'KH');
  assert.deepEqual(v.namedExporters.map((n) => [n.code, n.duty]), [['C035', 'no duty component']]);
  assert.equal(v.vatPct, 20);
  assert.equal(v.controls.length, 0); // North Korea's prohibition does not apply to Cambodia
});

await t('tariff: another origin gets the erga omnes duty and no group preference; a prohibition applies to its own origin', () => {
  const v = dutyFor(kh, 'TW');
  assert.equal(v.preference, null);
  assert.deepEqual(v.remedies.map((r) => [r.area, r.pct]), [['1011', 48.5]]);
  assert.equal(dutyFor(kh, 'KP').controls[0]!.type, 'Import prohibition');
});

const mk = (o: Partial<Making>): Making => ({ construction: 'cut-and-sewn', nonOriginatingHeadings: [], nonOriginatingPct: 0, allMaterialsPct: 60, ...o });

await t('origin rules: the wordings HMRC publishes (read 1 Dec 2026) are read correctly', () => {
  const chinaFabric = mk({ nonOriginatingHeadings: ['6006'], nonOriginatingPct: 41 });
  assert.equal(checkRule('Knitting and making-up (including cutting).', '6109', chinaFabric).met, false);
  assert.equal(checkRule('Knitting and making-up (including cutting).', '6109', mk({})).met, true);
  assert.equal(checkRule('Manufacture from fabric.', '6109', chinaFabric).met, true);
  assert.equal(checkRule('The maximum value of non-originating materials (MaxNOM) cannot exceed 75% of the ex-works price (EXW) of the good.', '8712', mk({ nonOriginatingPct: 58 })).met, true);
  assert.equal(checkRule('Manufacture in which the value of all the materials used does not exceed 45% of the ex-works price of the product.', '8712', mk({ allMaterialsPct: 74 })).met, false);
  assert.equal(checkRule('CTH: All non-originating materials used in the production of the good have undergone a change in tariff classification at the 4-digit level (tariff heading).', '6109', chinaFabric).met, true);
  assert.equal(checkRule('CC: All non-originating materials used in the production of the good have undergone a change in tariff classification at the 2-digit level (chapter).', '6109', mk({ nonOriginatingHeadings: ['6117'] })).met, false);
  const cptpp = 'A change to a good of heading 6101 to heading 6109 from any other chapter, except from heading 5106 to heading 5113, heading 5204 to heading 5212 or 5401 to 5402, 5606 or 6001 to 6006, provided the good is cut or knit to shape, or both, and sewn or otherwise assembled in the territory of one or more of the Parties.';
  assert.equal(checkRule(cptpp, '6109', chinaFabric).met, false);
  assert.equal(checkRule(cptpp, '6109', mk({ nonOriginatingHeadings: ['3926'] })).met, true);
  assert.equal(checkRule('A change to a good of heading 8712 from any other heading, except from heading 8714.', '8712', mk({ nonOriginatingHeadings: ['8714'] })).met, false);
  assert.equal(checkRule('- b) 45% under the build-down method.', '8712', mk({ nonOriginatingPct: 52 })).met, true);
  assert.equal(checkRule('- b) 45% under the build-down method.', '8712', mk({ nonOriginatingPct: 58 })).met, false);
  assert.equal(checkRule('Some new wording the desk has never seen.', '6109', mk({})).met, null);
});

const roDoc = {
  data: [
    { id: 'vietnam', attributes: { title: 'UK-Vietnam Free Trade Agreement', countries: ['VN'], unilateral: null }, relationships: { rule_sets: { data: [{ type: 'rules_of_origin_rule_set', id: 's1' }, { type: 'rules_of_origin_rule_set', id: 's2' }] }, proofs: { data: [{ type: 'rules_of_origin_proof', id: 'p1' }] } } },
    { id: 'dcts-ldcs', attributes: { title: 'Developing Countries Trading Scheme (DCTS) - Comprehensive Preferences', countries: ['BD', 'KH'], unilateral: true }, relationships: { rule_sets: { data: [{ type: 'rules_of_origin_rule_set', id: 's3' }] }, proofs: { data: [] } } },
  ],
  included: [
    { type: 'rules_of_origin_rule_set', id: 's1', attributes: { heading: 'Chapter 61', subdivision: 'Articles of apparel ▸ Obtained by sewing together or otherwise assembling, two or more pieces of knitted or crocheted fabric' }, relationships: { rules: { data: [{ type: 'rules_of_origin_v2_rule', id: 'r1' }] } } },
    { type: 'rules_of_origin_rule_set', id: 's2', attributes: { heading: 'Chapter 61', subdivision: 'Articles of apparel ▸ Other' }, relationships: { rules: { data: [{ type: 'rules_of_origin_v2_rule', id: 'r2' }] } } },
    { type: 'rules_of_origin_rule_set', id: 's3', attributes: { heading: '6101 to 6117', subdivision: 'Obtained by together or otherwise assembling, two or more pieces of knitted or crocheted fabric' }, relationships: { rules: { data: [{ type: 'rules_of_origin_v2_rule', id: 'r3' }] } } },
    { type: 'rules_of_origin_v2_rule', id: 'r1', attributes: { rule: 'Knitting and making-up (including cutting).' } },
    { type: 'rules_of_origin_v2_rule', id: 'r2', attributes: { rule: 'Spinning of natural or man-made staple fibres ... accompanied by knitting (knitted to shape products).' } },
    { type: 'rules_of_origin_v2_rule', id: 'r3', attributes: { rule: '**Manufacture** from fabric.' } },
    { type: 'rules_of_origin_proof', id: 'p1', attributes: { summary: 'EUR.1 movement certificate' } },
  ],
};

await t('origin verdicts: Chinese fabric fails UKVFTA (double transformation) and passes DCTS (single); knitted-to-shape rule sets are skipped for cut-and-sewn', () => {
  const schemes = parseOrigin(roDoc);
  assert.equal(schemes[1]!.ruleSets[0]!.rules[0], 'Manufacture from fabric.');
  const fabric = mk({ nonOriginatingHeadings: ['6006'], nonOriginatingPct: 44 });
  const vn = originVerdict(schemes[0]!, '6109', fabric);
  assert.equal(vn.qualifies, false);
  assert.equal(vn.checks.length, 1);
  assert.deepEqual(vn.proofs, ['EUR.1 movement certificate']);
  assert.equal(originVerdict(schemes[1]!, '6109', fabric).qualifies, true);
  assert.equal(originVerdict({ ...schemes[0]!, ruleSets: [] }, '6109', fabric).qualifies, null);
});

await t('preferences are matched to their own scheme (group by name, one-country by bilateral scheme)', () => {
  const schemes = parseOrigin(roDoc);
  const verdicts = schemes.map((s) => originVerdict(s, '6109', mk({ nonOriginatingHeadings: ['6006'] })));
  const line = (area: string, areaName: string) => ({ kind: 'preference' as const, pct: 0, measureId: 'm', area, areaName, label: '', end: null });
  assert.equal(schemeForPreference(line('1062', 'Developing Countries Trading Scheme (DCTS) - Comprehensive Preferences'), 'BD', verdicts, schemes)?.scheme, 'dcts-ldcs');
  assert.equal(schemeForPreference(line('VN', 'Viet Nam'), 'VN', verdicts, schemes)?.scheme, 'vietnam');
  assert.equal(schemeForPreference(line('2051', 'CPTPP All Members'), 'VN', verdicts, schemes), null);
});

await t('ECB: parse, cross through the euro, 90-day range', () => {
  const xml = `<Cube><Cube time='2026-12-01'><Cube currency='USD' rate='1.0907'/><Cube currency='GBP' rate='0.83543'/></Cube><Cube time='2026-11-30'><Cube currency='USD' rate='1.08'/><Cube currency='GBP' rate='0.84'/></Cube></Cube>`;
  const days = parseEcb(xml);
  assert.equal(days[0]!.date, '2026-12-01');
  assert.equal(cross(days[0]!, 'USD', 'GBP')!.toFixed(6), (0.83543 / 1.0907).toFixed(6));
  assert.equal(cross(days[0]!, 'USD', 'EUR')!.toFixed(6), (1 / 1.0907).toFixed(6));
  const r = fxRange(days, 'USD', 'GBP')!;
  assert.equal(r.maxDate, '2026-11-30');
  assert.equal(r.days, 2);
});

await t('Drewry WCI: the figures in the 26 Nov 2026 text', () => {
  const html = '<p>Our detailed assessment for Thursday, 26 Nov 2026</p><p>The Drewry World Container Index (WCI), the benchmark widely referenced by procurement teams, decreased 3% to $4,032 per 40ft container this week.</p><p>On the Asia-Europe/Med trade route, spot rates from Shanghai to Genoa increased 8% to $4,802 per 40ft container, while Shanghai to Rotterdam rates remained the same for the second consecutive week at $3,485 per 40ft container.</p><p>many carriers have announced PSS of $1,000&ndash;$1,500 per 40ft container on the Asia&ndash;Europe trade route, along with higher FAK rates, effective 1 December.</p>';
  const w = parseWci(html);
  assert.equal(w.assessedOn, '2026-11-26');
  assert.equal(w.compositeUsd40, 4032);
  assert.equal(w.shanghaiRotterdamUsd40, 3485);
  assert.equal(w.shanghaiGenoaUsd40, 4802);
  assert.deepEqual(w.pssAsiaEuropeUsd40, [1000, 1500]);
  assert.equal(isoFromDayMonth(w.pssEffective, '2026'), '2026-12-01');
});

// A small case with hand-checkable numbers
const base: TradeCase = { ...CASES[0]!, id: 'test', quantity: 1000, plannedRetail: 12, vatPct: 20, minMarginPct: 40, haulagePer40: 500, brokerPerEntry: 100, insurancePct: 0, needBy: '2027-03-01', options: [] };
const opt = (o: Partial<SourcingOption>): SourcingOption => ({ ...CASES[0]!.options[0]!, id: 'A', fobUsd: 2, productionDays: 30, claimedDutyPct: 12, freight: { usdPer40: 2000, quotedOn: '2026-11-14', includesPss: false, transitDays: 30, unitsPer40: 1000 }, spec: {}, ...o });
const tc = (pct: number) => ({ kind: 'third-country' as const, pct, measureId: 't', area: '1011', areaName: 'ERGA OMNES', label: 'Third country duty', end: null });
const facts = (o: Partial<OptionFacts> = {}): OptionFacts => ({ fx: 0.8, duty: { origin: 'CN', thirdCountry: tc(12), preference: null, preferences: [], remedies: [], namedExporters: [], controls: [], otherCharges: [], vatPct: 20 }, origin: [], pss: { range: [1000, 1500], effective: '2026-12-01' }, originWaitHours: null, destWaitHours: null, ...o });

await t('landed cost: FOB + freight with PSS midpoint, duty on CIF, haulage, broker; ETA; naive view', () => {
  const l = landedCost(base, opt({}), facts(), '2026-12-01', REQUIREMENTS);
  // freight 2000 + 1250 PSS = 3250 USD per 1000 units = 3.25 USD -> 2.6 GBP; FOB 1.6 GBP; CIF 4.2 GBP
  assert.equal(l.pssAddedUsdPer40, 1250);
  assert.equal(l.perUnit.customsValue, 1.6 + 2.6);
  assert.equal(l.perUnit.duty, 0.504);
  assert.equal(l.perUnit.landed, 4.2 + 0.504 + 0.5 + 0.1);
  assert.equal(l.orderTotal, 5304);
  assert.deepEqual(l.landedLowHigh, [5.08, 5.528]); // PSS $1,000 and $1,500
  assert.equal(l.eta, '2027-02-02'); // 1 Dec + 30 + 30 + 3 days
  assert.equal(naiveLanded(base, opt({}), 0.8), 1.6 * 1.12 + 1.6 * 1.12 + 0.6); // FOB + 2000/1000 USD freight, no PSS, claimed 12%
});

await t('landed cost: port waiting from Telegraph moves the ETA; a quote made after the PSS carries none', () => {
  const l = landedCost(base, opt({ freight: { usdPer40: 2000, quotedOn: '2026-12-01', includesPss: false, transitDays: 30, unitsPer40: 1000 } }), facts({ originWaitHours: 96, destWaitHours: 24 }), '2026-12-01', REQUIREMENTS);
  assert.equal(l.pssAddedUsdPer40, 0);
  assert.equal(l.delayDays, 5);
  assert.equal(l.eta, '2027-02-07');
});

await t('decide: the cheapest on-time option wins; late options are named; a market price under the plan forces renegotiation', () => {
  const a = landedCost(base, opt({ id: 'A' }), facts(), '2026-12-01', REQUIREMENTS);
  const b = landedCost(base, opt({ id: 'B', fobUsd: 1.5 }), facts({ originWaitHours: 24 * 60 }), '2026-12-01', REQUIREMENTS);
  const d = decide(base, [a, b], shelfCheck(base, null, null));
  assert.equal(b.onTime, false);
  assert.equal(d.pick, 'A');
  assert.equal(d.action, 'order');
  assert.ok(d.reasons.some((r) => r.startsWith('B arrives')));
  const market = decide(base, [a], shelfCheck(base, 8, 'GBP'));
  assert.equal(market.retailUsed, 8);
  assert.equal(market.action, 'renegotiate');
  assert.equal(shelfCheck(base, 8, 'USD').usable, false);
  assert.equal(shelfCheck(base, 500, 'GBP').usable, false);
});

await t('requirements: UK brake rule, missing fibre label, Machinery Regulation after 20 Jan 2027', () => {
  const bikes = CASES.find((c) => c.id === 'uk-bicycles')!;
  const vn = bikes.options.find((o) => o.id === 'VN')!;
  assert.equal(requirementGaps(bikes, vn, '2027-02-01', REQUIREMENTS)[0]!.kind, 'cost');
  assert.equal(requirementGaps(bikes, bikes.options[0]!, '2027-02-01', REQUIREMENTS).length, 0);
  const tees = CASES.find((c) => c.id === 'uk-tshirts')!;
  assert.equal(requirementGaps(tees, tees.options.find((o) => o.id === 'BD')!, '2027-02-01', REQUIREMENTS)[0]!.requirementId, 'uk-textile-label');
  const eb = CASES.find((c) => c.id === 'eu-ebikes')!;
  const cn = eb.options.find((o) => o.id === 'CN')!;
  assert.ok(requirementGaps(eb, cn, '2027-01-25', REQUIREMENTS).some((g) => g.requirementId === 'eu-machinery-2027' && g.kind === 'condition'));
  assert.ok(!requirementGaps(eb, cn, '2027-01-19', REQUIREMENTS).some((g) => g.requirementId === 'eu-machinery-2027'));
  assert.ok(!requirementGaps(eb, eb.options.find((o) => o.id === 'TW')!, '2027-02-01', REQUIREMENTS).some((g) => g.requirementId === 'eu-machinery-2027'));
});

await t('brief check: numbers the model adds are caught; numbers from the facts pass', () => {
  const f = { landed: 1.9969, total: 39938.32, eta: '2027-02-19', pct: 48.5 };
  assert.deepEqual(numbersNotInFacts('Landed 2.00 a unit, 39,938.32 in all, 48.5% duty, arriving 2027-02-19.', f), []);
  assert.deepEqual(numbersNotInFacts('Duty may rise to 75% and freight to $5,000.', f), ['75', '5,000']);
});

await t('monitor: a duty change is priced, a measure ending before arrival and an FX move are flagged', () => {
  const ch = orderChanges({ eta: '2027-02-26', currency: 'GBP', baseDutyPct: 2.8, nowDutyPct: 2.1, nowLines: [{ ...tc(2.1), kind: 'preference', label: 'Tariff preference (CPTPP All Members)', end: '2026-12-31' }], customsValuePerUnit: 100, quantity: 400, baseFx: 0.76, nowFx: 0.78, unpaidUsd: 10_000, requirementDates: [] });
  assert.ok(ch.some((c) => c.severity === 'act' && c.text.includes('-280')));
  assert.ok(ch.some((c) => c.text.includes('ends 2026-12-31')));
  assert.ok(ch.some((c) => c.topic === 'fx' && c.severity === 'act' && c.text.includes('+200')));
});

await t('Telegraph: port waits are accepted only when sane; no intent the desk asks is on the do-not-ask list', () => {
  const b = (fields: Record<string, unknown> | null): Bought => ({ key: 'k', label: '', intent: 'LIVE_PORT_CONGESTION_GENERAL', params: {}, ok: fields !== null, fields, minerId: '1', minerName: null, servedRank: 1, receipt: null, signal: null, costUsd: 0.01, latencyMs: 1, error: null });
  assert.equal(waitHours(b({ wait_hours: 36 })), 36);
  assert.equal(waitHours(b({ wait_hours: 5000 })), null);
  assert.equal(waitHours(b(null)), null);
  const src = readFileSync(new URL('../trade/desk.ts', import.meta.url), 'utf8');
  const intents = [...src.matchAll(/'([A-Z_]+_(?:GENERAL|CONVERT|EUR))'/g)].map((m) => m[1]!);
  assert.ok(intents.length >= 6);
  for (const i of intents) assert.ok(!BLOCKED_INTENTS.has(i), i);
});

await t('cases: every supplier is generic and marked PAPER; every requirement cites a URL and a read date', () => {
  for (const c of CASES) for (const o of c.options) assert.match(o.supplier, /^Supplier [A-Z]{2}-\d \(PAPER/);
  for (const r of REQUIREMENTS) { assert.match(r.url, /^https:\/\//); assert.equal(r.readOn, '2026-12-01'); }
});

await t('FX check: a converted amount gives the rate; an inverse FX_NOW quote is recognised; port answers that repeat are flagged', () => {
  const mkB = (intent: string, params: Record<string, unknown>, fields: Record<string, unknown>, minerId = '1', key = 'k'): Bought => ({ key, label: '', intent, params, ok: true, fields, minerId, minerName: null, servedRank: 1, receipt: null, signal: null, costUsd: 0.01, latencyMs: 1, error: null });
  // 1 Dec 2026: 41,000 USD -> 31,404.26 GBP (miner 8800102); ECB cross 0.765958
  const gbp = fxAnswer(mkB('CURRENCY_EXCHANGE_CONVERT', { amount: 41000 }, { converted_amount: 31404.263317135785 }), 0.765958);
  assert.equal(gbp.status, 'agrees');
  assert.equal(gbp.answered!.toFixed(6), '0.765958');
  // FX_NOW_EUR answered 1.0907 (USD per EUR, the ECB quote) where the intent asks EUR per USD (0.916843)
  assert.equal(fxAnswer(mkB('FX_NOW_EUR', { currency: 'EUR' }, { rate: 1.0907 }), 1 / 1.0907).status, 'agrees (inverse quote)');
  assert.equal(fxAnswer(mkB('FX_NOW_EUR', { currency: 'EUR' }, { rate: 1.3 }), 1 / 1.0907).status, 'disagrees');
  const ports = portAudit(['A', 'B', 'C', 'D'].map((p, i) => mkB('LIVE_PORT_CONGESTION_GENERAL', { port: p }, { wait_hours: 48, vessels_waiting: i === 0 ? 2 : 48 }, '9002', p)));
  assert.deepEqual(ports[0]!.flags, ['miner 9002 gave 48 h for 4 ports']);
  assert.ok(ports[1]!.flags.includes('vessels waiting equals hours waiting'));
  assert.equal(slackDays('2027-03-01', '2027-03-05'), 4);
});

await t('decide: an on-time pick with 3 days or less to spare says so', () => {
  const a = landedCost({ ...base, needBy: '2027-02-04' }, opt({}), facts(), '2026-12-01', REQUIREMENTS);
  const d = decide({ ...base, needBy: '2027-02-04' }, [a], shelfCheck(base, null, null));
  assert.ok(d.reasons.some((r) => r.includes('2 days to spare')));
});

console.log(`\n${passed} passed`);
