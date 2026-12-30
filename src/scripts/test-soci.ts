/**
 * Tests for the SOCI regulatory-obligations rule table (src/live/soci.ts).
 *
 *   node node_modules/tsx/dist/cli.mjs src/scripts/test-soci.ts          offline: parsing, matching, wording, edge cases
 *   LIVE=1 node node_modules/tsx/dist/cli.mjs src/scripts/test-soci.ts   also runs the live examples and probes the public route
 *
 * The module makes no network calls; LIVE mode runs the four live examples
 * through the handlers and, if the public route is deployed, checks its shape.
 */
import assert from 'node:assert/strict';
import { LiveInputError, LiveNotFoundError } from '../live/common.js';
import {
  ASSET_CLASSES, DISCLAIMER, ENTITY_TYPES, INCIDENT_TYPES, READ_AT, SECTORS, SOURCES,
  formatAud, matchClassification, normaliseWords, parseEntityType, parseIncidentType, parseTurnoverAud,
  sociClassify, sociSectors,
} from '../live/soci.js';

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => unknown | Promise<unknown>) {
  try {
    await fn();
    passed++;
  } catch (err) {
    failures.push(`${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

type Any = Record<string, any>;
const briefOk = (b: unknown) => {
  assert.equal(typeof b, 'string');
  const s = b as string;
  assert.ok(s.length > 0 && s.length <= 80, `brief length ${s.length}: "${s}"`);
  assert.ok(!/[\n\r]/.test(s), 'brief is one line');
};

// ---------------------------------------------------------------- parsing

await test('entity types: defaults, aliases, unknown', async () => {
  assert.deepEqual(parseEntityType(''), { type: 'company', stated: false });
  assert.deepEqual(parseEntityType(undefined), { type: 'company', stated: false });
  assert.deepEqual(parseEntityType('company'), { type: 'company', stated: true });
  assert.deepEqual(parseEntityType('Federal Government Department'), { type: 'commonwealth_body', stated: true });
  assert.deepEqual(parseEntityType('federal_government_department'), { type: 'commonwealth_body', stated: true });
  assert.deepEqual(parseEntityType('state government'), { type: 'state_body', stated: true });
  assert.deepEqual(parseEntityType('local government'), { type: 'state_body', stated: true });
  assert.deepEqual(parseEntityType('GBE'), { type: 'government_business_enterprise', stated: true });
  assert.deepEqual(parseEntityType('partnership'), { type: 'partnership', stated: true });
  assert.deepEqual(parseEntityType('trust'), { type: 'trust', stated: true });
  assert.deepEqual(parseEntityType('sole trader'), { type: 'individual', stated: true });
  assert.throws(() => parseEntityType('alien'), LiveInputError);
  assert.equal(ENTITY_TYPES.length, 8);
});

await test('incident types: aliases, default, unknown', async () => {
  assert.deepEqual(parseIncidentType(''), { type: 'other', stated: false });
  assert.deepEqual(parseIncidentType('ransomware'), { type: 'ransomware_payment', stated: true });
  assert.deepEqual(parseIncidentType('Ransomware Payment'), { type: 'ransomware_payment', stated: true });
  assert.deepEqual(parseIncidentType('data-breach'), { type: 'data_breach', stated: true });
  assert.deepEqual(parseIncidentType('outage'), { type: 'availability', stated: true });
  assert.deepEqual(parseIncidentType('tampering'), { type: 'integrity', stated: true });
  assert.deepEqual(parseIncidentType('other'), { type: 'other', stated: true });
  // The descriptor lists cyber_incident as an example, so it must be accepted.
  assert.deepEqual(parseIncidentType('cyber_incident'), { type: 'other', stated: true });
  assert.deepEqual(parseIncidentType('Cyber Attack'), { type: 'other', stated: true });
  assert.throws(() => parseIncidentType('meteor'), LiveInputError);
  assert.equal(INCIDENT_TYPES.length, 5);
});

await test('annual turnover parsing', async () => {
  assert.equal(parseTurnoverAud(undefined), null);
  assert.equal(parseTurnoverAud(''), null);
  assert.equal(parseTurnoverAud(50_000_000), 50_000_000);
  assert.equal(parseTurnoverAud('50000000'), 50_000_000);
  assert.equal(parseTurnoverAud('$50,000,000'), 50_000_000);
  assert.equal(parseTurnoverAud('50m'), 50_000_000);
  assert.equal(parseTurnoverAud('1.5b'), 1_500_000_000);
  assert.equal(parseTurnoverAud('$3,000,000'), 3_000_000);
  assert.equal(parseTurnoverAud('0'), 0);
  assert.throws(() => parseTurnoverAud('lots'), LiveInputError);
  assert.throws(() => parseTurnoverAud('-5'), LiveInputError);
  assert.equal(formatAud(50_000_000), '50,000,000');
  assert.equal(formatAud(3000000), '3,000,000');
});

// ---------------------------------------------------------------- matching

await test('word normalisation', async () => {
  assert.equal(normaliseWords('Food & Grocery'), 'food and grocery');
  assert.equal(normaliseWords('  Port-of-Melbourne! '), 'port of melbourne');
});

await test('keyword matching picks the right sector and asset class', async () => {
  const supermarket = matchClassification('supermarket retailer');
  assert.deepEqual(supermarket.sector_matches.map((m) => m.sector.key), ['food-grocery']);
  assert.deepEqual(supermarket.asset_class_matches.map((m) => m.asset_class.key), ['critical_food_and_grocery_asset']);

  const woolies = matchClassification('Woolworths distribution network');
  assert.deepEqual(woolies.asset_class_matches.map((m) => m.asset_class.key), ['critical_food_and_grocery_asset']);

  const bank = matchClassification('bank');
  assert.deepEqual(bank.sector_matches.map((m) => m.sector.key), ['financial-services-markets']);
  assert.deepEqual(bank.asset_class_matches.map((m) => m.asset_class.key), ['critical_banking_asset']);

  const port = matchClassification('port operator');
  assert.deepEqual(port.asset_class_matches.map((m) => m.asset_class.key), ['critical_port']);

  // "port" must not match inside other words.
  const none = matchClassification('report support important transportable');
  assert.equal(none.sector_matches.length, 0);
  assert.equal(none.asset_class_matches.length, 0);

  // "airport" is aviation, not a port.
  const airport = matchClassification('airport operator');
  assert.deepEqual(airport.asset_class_matches.map((m) => m.asset_class.key), ['critical_aviation_asset']);

  // A sector name alone gives every asset class in the sector, flagged as such.
  const transport = matchClassification('transport');
  assert.deepEqual(transport.asset_class_matches.map((m) => m.asset_class.key), [
    'critical_port', 'critical_freight_infrastructure_asset', 'critical_freight_services_asset', 'critical_public_transport_asset', 'critical_aviation_asset',
  ]);
  assert.ok(transport.asset_class_matches.every((m) => m.matched_by === 'sector name only'));

  const energy = matchClassification('energy');
  assert.deepEqual(energy.asset_class_matches.map((m) => m.asset_class.key), [
    'critical_electricity_asset', 'critical_gas_asset', 'critical_energy_market_operator_asset', 'critical_liquid_fuel_asset',
  ]);

  // Space technology has a sector but no deemed asset class.
  const space = matchClassification('space technology');
  assert.deepEqual(space.sector_matches.map((m) => m.sector.key), ['space-technology']);
  assert.equal(space.asset_class_matches.length, 0);

  const hospital = matchClassification('a hospital with an ICU');
  assert.deepEqual(hospital.asset_class_matches.map((m) => m.asset_class.key), ['critical_hospital']);

  const multi = matchClassification('bank and port');
  assert.deepEqual(multi.asset_class_matches.map((m) => m.asset_class.key), ['critical_banking_asset', 'critical_port']);
});

await test('static table is complete and well formed', async () => {
  assert.equal(SECTORS.length, 11);
  assert.equal(ASSET_CLASSES.length, 22);
  assert.deepEqual(SECTORS.map((s) => s.paragraph), ['s 8D(a)', 's 8D(b)', 's 8D(c)', 's 8D(d)', 's 8D(e)', 's 8D(f)', 's 8D(g)', 's 8D(h)', 's 8D(i)', 's 8D(j)', 's 8D(k)']);
  const keys = new Set<string>();
  for (const c of ASSET_CLASSES) {
    assert.ok(!keys.has(c.key), `duplicate asset class ${c.key}`);
    keys.add(c.key);
    assert.match(c.s9, /^s 9\(1\)\([a-z]+\)$/, `${c.key} s9`);
    assert.match(c.s8e, /^s 8E\(\d+\)(\([a-z]\))?$/, `${c.key} s8e`);
    assert.ok(c.definition.length > 0 && c.test.length > 0 && c.responsible_entity.length > 0, `${c.key} text`);
    assert.ok(c.keywords.length >= 3, `${c.key} keywords`);
    assert.ok(c.missing_facts.length >= 1, `${c.key} missing_facts`);
    assert.ok(SECTORS.some((s) => s.key === c.sector), `${c.key} sector`);
  }
  // s 8E deems no asset class for space technology; every other sector has at least one.
  for (const s of SECTORS) {
    const n = ASSET_CLASSES.filter((c) => c.sector === s.key).length;
    if (s.key === 'space-technology') assert.equal(n, 0);
    else assert.ok(n >= 1, `${s.key} has an asset class`);
  }
  // Part 2B is specified for every class except the defence industry asset.
  assert.deepEqual(ASSET_CLASSES.filter((c) => !c.part2b.specified).map((c) => c.key), ['critical_defence_industry_asset']);
  // Part 2A is not specified for banking, superannuation, insurance, port, public transport, aviation, education.
  assert.deepEqual(ASSET_CLASSES.filter((c) => !c.cirmp.specified).map((c) => c.key), [
    'critical_banking_asset', 'critical_superannuation_asset', 'critical_insurance_asset', 'critical_education_asset', 'critical_port', 'critical_public_transport_asset', 'critical_aviation_asset',
  ]);
});

// ---------------------------------------------------------------- sociSectors

await test('sectors: all 11 with asset classes and references', async () => {
  const r: Any = await sociSectors({});
  assert.equal(r.sector_count, 11);
  assert.equal(r.asset_class_count, 22);
  assert.equal(r.sectors.length, 11);
  assert.equal(r.not_legal_advice, true);
  assert.equal(r.read_at, READ_AT);
  briefOk(r.brief);
  assert.ok(r.answer.includes('s 8D'));
  assert.ok(r.answer.includes('not legal advice'));
  assert.ok(r.answer.includes('not public'));
  for (const s of r.sectors) {
    assert.match(s.paragraph, /^s 8D\([a-k]\)$/);
    assert.equal(s.asset_class_count, s.asset_classes.length);
    for (const c of s.asset_classes) {
      assert.ok(c.definition && c.critical_infrastructure_asset && c.deemed_sector_asset && c.statutory_test && c.responsible_entity);
      assert.equal(typeof c.register_part2.applies_if_asset_is_ci_asset, 'boolean');
      assert.equal(typeof c.cirmp_part2a.applies_if_asset_is_ci_asset, 'boolean');
      assert.equal(typeof c.incident_reporting_part2b.applies_if_asset_is_ci_asset, 'boolean');
    }
  }
  const food = r.sectors.find((s: Any) => s.key === 'food-grocery');
  assert.equal(food.asset_classes[0].key, 'critical_food_and_grocery_asset');
  assert.ok(food.asset_classes[0].rules_threshold.includes('Woolworths Group Limited'));
  const space = r.sectors.find((s: Any) => s.key === 'space-technology');
  assert.equal(space.asset_classes.length, 0);
  assert.ok(space.note.includes('s 51'));
  assert.deepEqual(r.sources, SOURCES);
  assert.ok(r.sources.some((s: Any) => /blocked/.test(s.status) && s.url));
});

await test('sectors: filter by name, key, or asset words; unknown is 404', async () => {
  const food: Any = await sociSectors({ sector: 'food and grocery' });
  assert.deepEqual(food.sectors.map((s: Any) => s.key), ['food-grocery']);
  assert.equal(food.asset_class_count, 1);
  briefOk(food.brief);
  assert.ok(food.answer.includes('s 8D(h)'));

  const byKey: Any = await sociSectors({ sector: 'transport' });
  assert.deepEqual(byKey.sectors.map((s: Any) => s.key), ['transport']);
  assert.equal(byKey.asset_class_count, 5);
  // No doubled article in the filtered answer ("is the food and grocery sector").
  assert.ok(!/\bthe the\b/.test(food.answer), 'no doubled article');
  assert.ok(food.answer.includes('is the food and grocery sector (s 8D(h))'));

  const byAsset: Any = await sociSectors({ sector: 'bank' });
  assert.deepEqual(byAsset.sectors.map((s: Any) => s.key), ['financial-services-markets']);

  await assert.rejects(sociSectors({ sector: 'mining' }), LiveNotFoundError);
});

await test('sectors: deterministic', async () => {
  assert.deepEqual(await sociSectors({}), await sociSectors({}));
  assert.deepEqual(await sociSectors({ sector: 'energy' }), await sociSectors({ sector: 'energy' }));
});

// ---------------------------------------------------------------- sociClassify: the four live examples

await test('supermarket after a ransomware payment', async () => {
  const r: Any = await sociClassify({ sector: 'supermarket retailer', entity_type: 'company', annual_turnover_aud: '50000000', incident_type: 'ransomware_payment' });
  briefOk(r.brief);
  assert.equal(r.soci_classification.status, 'conditional');
  assert.deepEqual(r.soci_classification.asset_classes.map((c: Any) => c.key), ['critical_food_and_grocery_asset']);
  const reg = (id: string) => r.regimes.find((g: Any) => g.id === id);
  assert.equal(reg('soci_register').status, 'conditional');
  assert.equal(reg('soci_cirmp').status, 'conditional');
  assert.equal(reg('soci_incident_reporting').status, 'conditional');
  assert.equal(reg('ransomware_payment_reporting').status, 'certain');
  assert.equal(reg('notifiable_data_breach').status, 'conditional');
  const ransom = r.obligations.find((o: Any) => o.id === 'csa_part3_ransomware_payment_report');
  assert.ok(ransom);
  assert.equal(ransom.deadline, 'within 72 hours');
  assert.ok(ransom.legal_source.includes('s 27(1)'));
  assert.ok(ransom.recipient.includes('Department and ASD'));
  assert.ok(ransom.penalty.includes('60 penalty units'));
  const h12 = r.obligations.find((o: Any) => o.id === 'soci_part2b_12_hour_report');
  assert.ok(h12.deadline.includes('12 hours'));
  assert.ok(h12.legal_source.includes('s 30BC(1)'));
  assert.ok(h12.recipient.startsWith('ASD'));
  const h72 = r.obligations.find((o: Any) => o.id === 'soci_part2b_72_hour_report');
  assert.ok(h72.deadline.includes('72 hours'));
  assert.ok(h72.legal_source.includes('s 30BD(1)'));
  assert.ok(r.answer.includes('Part 3 (ransomware payment reporting): applies'));
  assert.ok(r.answer.includes('not legal advice'));
  assert.ok(r.answer.includes('not public'));
  assert.ok(r.answer.indexOf('Part 3 (ransomware payment reporting): applies') < r.answer.indexOf('Part IIIC (notifiable data breaches)'), 'the certain regime is stated before the conditional ones');
  assert.ok(r.answer.includes('$3 million'));
  assert.equal(r.read_at, READ_AT);
  // The certain regime is named in the brief first.
  assert.ok(r.brief.startsWith('ransomware report applies'));
});

await test('bank after an availability outage', async () => {
  const r: Any = await sociClassify({ sector: 'bank', entity_type: 'company', annual_turnover_aud: 200_000_000, incident_type: 'availability' });
  briefOk(r.brief);
  assert.deepEqual(r.soci_classification.asset_classes.map((c: Any) => c.key), ['critical_banking_asset']);
  const reg = (id: string) => r.regimes.find((g: Any) => g.id === id);
  assert.equal(reg('soci_incident_reporting').status, 'conditional');
  assert.equal(reg('soci_register').status, 'does_not_apply');
  assert.equal(reg('soci_cirmp').status, 'does_not_apply');
  assert.equal(reg('ransomware_payment_reporting').status, 'does_not_apply');
  assert.equal(reg('notifiable_data_breach').status, 'does_not_apply');
  assert.deepEqual(r.obligations.map((o: Any) => o.id), ['soci_part2b_12_hour_report', 'soci_part2b_72_hour_report']);
  assert.ok(r.obligations[0].applies_if.includes('significant impact'));
  assert.ok(r.answer.includes('s 30BC'));
  assert.ok(r.answer.includes('12 hours'));
  assert.ok(r.answer.includes('s 30BD'));
  assert.ok(r.answer.includes('Does not apply on the stated facts'));
  assert.ok(r.regimes.find((g: Any) => g.id === 'soci_register').note.includes('s 18A(1)(c)'));
});

await test('port operator after a data breach', async () => {
  const r: Any = await sociClassify({ sector: 'port operator', entity_type: 'company', annual_turnover_aud: 80_000_000, incident_type: 'data_breach' });
  briefOk(r.brief);
  assert.deepEqual(r.soci_classification.asset_classes.map((c: Any) => c.key), ['critical_port']);
  const reg = (id: string) => r.regimes.find((g: Any) => g.id === id);
  assert.equal(reg('soci_incident_reporting').status, 'conditional');
  assert.equal(reg('notifiable_data_breach').status, 'conditional');
  assert.equal(reg('soci_register').status, 'does_not_apply');
  assert.equal(reg('soci_cirmp').status, 'does_not_apply');
  assert.equal(reg('ransomware_payment_reporting').status, 'does_not_apply');
  const h72 = r.obligations.find((o: Any) => o.id === 'soci_part2b_72_hour_report');
  assert.ok(h72.applies_if.includes('confidentiality'));
  const assess = r.obligations.find((o: Any) => o.id === 'privacy_ndb_assessment_30_days');
  assert.ok(assess.deadline.includes('30 days'));
  assert.ok(assess.legal_source.includes('s 26WH(2)'));
  const stmt = r.obligations.find((o: Any) => o.id === 'privacy_ndb_statement_to_commissioner');
  assert.ok(stmt.recipient.includes('OAIC'));
  assert.ok(stmt.deadline.includes('as soon as practicable'));
  assert.ok(r.obligations.some((o: Any) => o.id === 'privacy_ndb_notify_individuals'));
  assert.ok(r.answer.includes('s 30BD'));
  assert.ok(r.answer.includes('s 26WH(2)'));
});

await test('federal government department after a data breach', async () => {
  const r: Any = await sociClassify({ entity_type: 'commonwealth_body', incident_type: 'data_breach' });
  briefOk(r.brief);
  assert.equal(r.soci_classification.status, 'not_determined');
  const reg = (id: string) => r.regimes.find((g: Any) => g.id === id);
  assert.equal(reg('notifiable_data_breach').status, 'conditional');
  assert.equal(reg('ransomware_payment_reporting').status, 'does_not_apply');
  assert.equal(reg('soci_register').status, 'conditional');
  assert.equal(reg('soci_cirmp').status, 'conditional');
  assert.equal(reg('soci_incident_reporting').status, 'conditional');
  assert.ok(r.answer.includes('agency'));
  assert.ok(r.answer.includes('s 9(2A)'));
  assert.ok(r.answer.includes('OAIC') || r.answer.includes('OAIC'));
  const ndb = r.obligations.filter((o: Any) => o.regime === 'notifiable_data_breach').map((o: Any) => o.id);
  assert.deepEqual(ndb, ['privacy_ndb_assessment_30_days', 'privacy_ndb_statement_to_commissioner', 'privacy_ndb_notify_individuals']);
});

// ---------------------------------------------------------------- sociClassify: edge cases

await test('small business exemption under the Privacy Act', async () => {
  const small: Any = await sociClassify({ sector: 'bookshop', entity_type: 'company', annual_turnover_aud: '2000000', incident_type: 'data_breach' });
  const ndb = small.regimes.find((g: Any) => g.id === 'notifiable_data_breach');
  assert.equal(ndb.status, 'conditional');
  assert.ok(ndb.basis.includes('small business'));
  assert.ok(ndb.missing_facts.join(' ').includes('s 6D(4)(b)'));
  assert.ok(ndb.note.includes('small business operator'));
  assert.equal(small.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting').status, 'does_not_apply');
  // Exactly $3,000,000 is still a small business under s 6D(1) ("$3,000,000 or less").
  const exact: Any = await sociClassify({ sector: 'bookshop', entity_type: 'company', annual_turnover_aud: 3_000_000, incident_type: 'data_breach' });
  assert.ok(exact.regimes.find((g: Any) => g.id === 'notifiable_data_breach').basis.includes('small business'));
  // One dollar more is an organisation.
  const over: Any = await sociClassify({ sector: 'bookshop', entity_type: 'company', annual_turnover_aud: 3_000_001, incident_type: 'data_breach' });
  assert.ok(over.regimes.find((g: Any) => g.id === 'notifiable_data_breach').basis.includes('not a small business operator'));
  briefOk(over.brief);
});

await test('ransomware turnover threshold: exceeds $3 million strictly', async () => {
  // At exactly $3m, the turnover limb is not met; a matched Part 2B asset can still capture the entity under s 26(2)(b).
  const exact: Any = await sociClassify({ sector: 'port operator', entity_type: 'company', annual_turnover_aud: 3_000_000, incident_type: 'ransomware_payment' });
  const r1 = exact.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting');
  assert.equal(r1.status, 'conditional');
  assert.ok(r1.basis.includes('s 26(2)(b)'));
  // Above it, certain for a Part 2B asset class.
  const over: Any = await sociClassify({ sector: 'port operator', entity_type: 'company', annual_turnover_aud: 3_000_001, incident_type: 'ransomware_payment' });
  const r2 = over.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting');
  assert.equal(r2.status, 'certain');
  assert.equal(r2.applies, true);
  // No turnover stated: conditional.
  const missing: Any = await sociClassify({ sector: 'port operator', entity_type: 'company', incident_type: 'ransomware_payment' });
  const r3 = missing.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting');
  assert.equal(r3.status, 'conditional');
  assert.ok(r3.missing_facts.join(' ').includes('annual turnover'));
  // No critical infrastructure asset matched and turnover above: certain under the turnover limb.
  const bookshop: Any = await sociClassify({ sector: 'bookshop', entity_type: 'company', annual_turnover_aud: '5m', incident_type: 'ransomware_payment' });
  assert.equal(bookshop.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting').status, 'certain');
  // Below the threshold and no critical infrastructure asset: does not apply.
  const tiny: Any = await sociClassify({ sector: 'bookshop', entity_type: 'company', annual_turnover_aud: '1m', incident_type: 'ransomware_payment' });
  assert.equal(tiny.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting').status, 'does_not_apply');
});

await test('a government business enterprise is excluded from the ransomware turnover limb', async () => {
  // A body established for a public purpose by a Commonwealth law and not an authority of the Crown is a Commonwealth body (Cyber Security Act s 8),
  // so s 26(2)(a)(ii) excludes a GBE from the turnover limb; it can only be a reporting business entity as a Part 2B responsible entity.
  const r: Any = await sociClassify({ entity_type: 'GBE', sector: 'electricity transmission network', incident_type: 'ransomware_payment', annual_turnover_aud: 100_000_000 });
  const rw = r.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting');
  assert.equal(rw.status, 'conditional');
  assert.ok(rw.basis.includes('s 26(2)(a)(ii)'));
  assert.ok(rw.basis.includes('s 8'));
  const none: Any = await sociClassify({ entity_type: 'GBE', sector: 'bookshop', incident_type: 'ransomware_payment', annual_turnover_aud: 100_000_000 });
  assert.equal(none.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting').status, 'does_not_apply');
  briefOk(r.brief);
});

await test('s 30BC recipient cites Definitions Rules r 18 and the 12-hour note cites s 30BEA', async () => {
  const r: Any = await sociClassify({ sector: 'bank', entity_type: 'company', annual_turnover_aud: '200m', incident_type: 'availability' });
  const h12 = r.obligations.find((o: Any) => o.id === 'soci_part2b_12_hour_report');
  assert.ok(h12.recipient.startsWith('ASD'));
  assert.ok(h12.recipient.includes('r 18'));
  assert.ok(!h12.recipient.includes('no rules specifying'));
  assert.ok(h12.notes.includes('Section 30BEA'));
  assert.ok(!r.answer.includes('s 30BF(c)'));
});

await test('a ransomware payment does not itself trigger the Privacy Act scheme', async () => {
  const r: Any = await sociClassify({ sector: 'supermarket retailer', entity_type: 'company', annual_turnover_aud: '50m', incident_type: 'ransomware_payment' });
  const ndb = r.regimes.find((g: Any) => g.id === 'notifiable_data_breach');
  assert.equal(ndb.status, 'conditional');
  assert.ok(ndb.note.includes('does not itself trigger'));
  assert.ok(ndb.conditions.join(' ').includes('s 26WE(2)'));
});

await test('state and territory bodies', async () => {
  const r: Any = await sociClassify({ sector: 'hospital', entity_type: 'state_body', incident_type: 'data_breach' });
  assert.equal(r.regimes.find((g: Any) => g.id === 'notifiable_data_breach').status, 'does_not_apply');
  assert.ok(r.regimes.find((g: Any) => g.id === 'notifiable_data_breach').summary.includes('State or Territory'));
  // A State body is excluded from the ransomware turnover limb; a matched Part 2B asset can still capture it.
  const r2: Any = await sociClassify({ sector: 'hospital', entity_type: 'state_body', incident_type: 'ransomware_payment', annual_turnover_aud: '500m' });
  const rw = r2.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting');
  assert.equal(rw.status, 'conditional');
  assert.ok(rw.basis.includes('s 26(2)(a)(ii)'));
  const r3: Any = await sociClassify({ sector: 'bookshop', entity_type: 'state_body', incident_type: 'ransomware_payment', annual_turnover_aud: '500m' });
  assert.equal(r3.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting').status, 'does_not_apply');
});

await test('commonwealth body with a matched asset gets the s 9(2A) note', async () => {
  const r: Any = await sociClassify({ sector: 'data centre', entity_type: 'commonwealth_body', incident_type: 'availability' });
  assert.deepEqual(r.soci_classification.asset_classes.map((c: Any) => c.key), ['critical_data_storage_or_processing_asset']);
  assert.ok(r.soci_classification.notes.join(' ').includes('s 9(2A)'));
  assert.ok(r.answer.includes('s 9(2A)'));
});

await test('sector-only words list every asset class of the sector', async () => {
  const r: Any = await sociClassify({ sector: 'energy', entity_type: 'company', annual_turnover_aud: '100m', incident_type: 'availability' });
  assert.equal(r.soci_classification.asset_classes.length, 4);
  assert.ok(r.soci_classification.asset_classes.every((c: Any) => c.matched_by === 'sector name only'));
  briefOk(r.brief);
});

await test('space technology has no deemed asset class', async () => {
  const r: Any = await sociClassify({ sector: 'space technology', entity_type: 'company', annual_turnover_aud: '10m', incident_type: 'data_breach' });
  assert.equal(r.soci_classification.status, 'does_not_apply');
  assert.equal(r.soci_classification.asset_classes.length, 0);
  assert.ok(r.answer.includes('s 9(1)(e)'));
  assert.ok(r.answer.includes('s 8E deems no asset class'));
  briefOk(r.brief);
});

await test('defence industry asset: no Part 2B, Part 2A only in the naval shipbuilding precinct', async () => {
  const r: Any = await sociClassify({ sector: 'defence contractor', entity_type: 'company', annual_turnover_aud: '100m', incident_type: 'ransomware_payment' });
  assert.deepEqual(r.soci_classification.asset_classes.map((c: Any) => c.key), ['critical_defence_industry_asset']);
  assert.equal(r.regimes.find((g: Any) => g.id === 'soci_incident_reporting').status, 'does_not_apply');
  assert.equal(r.regimes.find((g: Any) => g.id === 'soci_register').status, 'does_not_apply');
  const cirmp = r.regimes.find((g: Any) => g.id === 'soci_cirmp');
  assert.equal(cirmp.status, 'conditional');
  assert.ok(cirmp.conditions.join(' ').includes('Osborne'));
  // Turnover above $3m, but a responsible entity for a non-Part-2B asset falls outside both limbs.
  const rw = r.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting');
  assert.equal(rw.status, 'conditional');
  assert.ok(rw.basis.includes('s 26(2)(a)(iii)'));
});

await test('carries_on_business_in_australia=no removes the turnover limb', async () => {
  const r: Any = await sociClassify({ sector: 'bookshop', entity_type: 'company', annual_turnover_aud: '100m', incident_type: 'ransomware_payment', carries_on_business_in_australia: 'no' });
  assert.equal(r.regimes.find((g: Any) => g.id === 'ransomware_payment_reporting').status, 'does_not_apply');
});

await test('incident types other than data breach do not trigger the Privacy Act scheme', async () => {
  for (const incident_type of ['availability', 'integrity', 'other']) {
    const r: Any = await sociClassify({ sector: 'hospital', entity_type: 'company', annual_turnover_aud: '50m', incident_type });
    assert.equal(r.regimes.find((g: Any) => g.id === 'notifiable_data_breach').status, 'does_not_apply', incident_type);
  }
  const r: Any = await sociClassify({ sector: 'hospital', entity_type: 'company', annual_turnover_aud: '50m', incident_type: 'integrity' });
  assert.ok(r.obligations.find((o: Any) => o.id === 'soci_part2b_72_hour_report').applies_if.includes('integrity'));
});

await test('defaults are stated in assumptions', async () => {
  const r: Any = await sociClassify({ sector: 'port' });
  assert.equal(r.query.entity_type, 'company');
  assert.equal(r.query.entity_type_stated, false);
  assert.equal(r.query.incident_type, 'other');
  assert.equal(r.query.incident_type_stated, false);
  assert.ok(r.assumptions.some((a: string) => a.includes('entity_type was not given')));
  assert.ok(r.assumptions.some((a: string) => a.includes('incident_type was not given')));
  assert.ok(r.assumptions.some((a: string) => a.includes('carries_on_business_in_australia')));
});

await test('invalid inputs are 400-class errors', async () => {
  await assert.rejects(sociClassify({}), LiveInputError);
  await assert.rejects(sociClassify({ incident_type: 'meteor' }), LiveInputError);
  await assert.rejects(sociClassify({ entity_type: 'alien', sector: 'bank' }), LiveInputError);
  await assert.rejects(sociClassify({ sector: 'bank', annual_turnover_aud: 'lots' }), LiveInputError);
  await assert.rejects(sociClassify({ sector: 'x'.repeat(601) }), LiveInputError);
});

await test('every obligation carries a legal source and the key deadlines are exact', async () => {
  const r: Any = await sociClassify({ sector: 'supermarket retailer', entity_type: 'company', annual_turnover_aud: '50m', incident_type: 'ransomware_payment' });
  assert.ok(r.obligations.length >= 13);
  for (const o of r.obligations) {
    assert.ok(o.legal_source && o.requirement && o.regime && o.regime_name, `obligation ${o.id}`);
  }
  const byId = (id: string) => r.obligations.find((o: Any) => o.id === id);
  assert.ok(byId('soci_part2b_12_hour_report').deadline.includes('12 hours'));
  assert.ok(byId('soci_part2b_12_hour_report').notes.includes('84 hours'));
  assert.ok(byId('soci_part2b_72_hour_report').deadline.includes('72 hours'));
  assert.ok(byId('soci_part2b_72_hour_report').notes.includes('48 hours'));
  assert.equal(byId('csa_part3_ransomware_payment_report').deadline, 'within 72 hours');
  assert.ok(byId('soci_part2_initial_information').deadline.includes('30 days'));
  assert.ok(byId('soci_part2_notifiable_event').deadline.includes('30 days'));
  assert.ok(byId('soci_part2a_annual_report').deadline.includes('90 days'));
  assert.ok(byId('privacy_ndb_assessment_30_days').deadline.includes('30 days'));
  assert.equal(byId('privacy_ndb_statement_to_commissioner').deadline, 'as soon as practicable');
  assert.equal(byId('privacy_ndb_notify_individuals').deadline, 'as soon as practicable');
});

await test('classify is deterministic and stable', async () => {
  const input = { sector: 'bank', entity_type: 'company', annual_turnover_aud: '200m', incident_type: 'availability' };
  assert.deepEqual(await sociClassify(input), await sociClassify(input));
  const a = await sociClassify({ sector: 'transport', incident_type: 'data_breach', annual_turnover_aud: '40m' });
  const b = await sociClassify({ sector: 'transport', incident_type: 'data_breach', annual_turnover_aud: '40m' });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

await test('brief is at most 80 characters across many inputs', async () => {
  const inputs: Array<Record<string, unknown>> = [
    { sector: 'supermarket retailer', entity_type: 'company', annual_turnover_aud: '50m', incident_type: 'ransomware_payment' },
    { sector: 'bank', entity_type: 'company', annual_turnover_aud: '200m', incident_type: 'availability' },
    { sector: 'port operator', entity_type: 'company', annual_turnover_aud: '80m', incident_type: 'data_breach' },
    { entity_type: 'commonwealth_body', incident_type: 'data_breach' },
    { sector: 'energy', incident_type: 'integrity', annual_turnover_aud: '10m' },
    { sector: 'transport', incident_type: 'ransomware_payment', annual_turnover_aud: '2m' },
    { sector: 'hospital', entity_type: 'state_body', incident_type: 'other' },
    { sector: 'defence contractor', entity_type: 'company', annual_turnover_aud: '100m', incident_type: 'ransomware_payment' },
    { sector: 'data centre', entity_type: 'commonwealth_body', incident_type: 'availability' },
    { sector: 'bookshop', entity_type: 'company', annual_turnover_aud: '5m', incident_type: 'ransomware_payment' },
    { sector: 'telecommunications carrier', incident_type: 'data_breach', annual_turnover_aud: '500m' },
    { sector: 'space technology', incident_type: 'data_breach', annual_turnover_aud: '10m' },
  ];
  for (const input of inputs) {
    const r: Any = await sociClassify(input);
    briefOk(r.brief);
    assert.ok(r.answer.length > 80 && r.answer.endsWith(DISCLAIMER), 'answer ends with the disclaimer');
    assert.equal(r.not_legal_advice, true);
    assert.equal(r.read_at, READ_AT);
  }
});

// ---------------------------------------------------------------- LIVE mode

if (process.env.LIVE === '1') {
  console.log('\nLIVE: running the four Cascade examples through the handlers');
  const examples: Array<[string, Record<string, unknown>]> = [
    ['supermarket retailer, ransomware payment, turnover AUD 50m', { sector: 'supermarket retailer', entity_type: 'company', annual_turnover_aud: '50000000', incident_type: 'ransomware_payment' }],
    ['bank, availability outage, turnover AUD 200m', { sector: 'bank', entity_type: 'company', annual_turnover_aud: '200000000', incident_type: 'availability' }],
    ['port operator, data breach, turnover AUD 80m', { sector: 'port operator', entity_type: 'company', annual_turnover_aud: '80000000', incident_type: 'data_breach' }],
    ['federal government department, data breach', { entity_type: 'commonwealth_body', incident_type: 'data_breach' }],
  ];
  for (const [name, input] of examples) {
    const r: Any = await sociClassify(input);
    briefOk(r.brief);
    console.log(`  ${name}\n    brief: ${r.brief}\n    statuses: ${r.regimes.map((g: Any) => `${g.id}=${g.status}`).join(' ')}`);
  }
  const sec: Any = await sociSectors({});
  briefOk(sec.brief);
  console.log(`  sectors: ${sec.sector_count} sectors, ${sec.asset_class_count} asset classes; brief: ${sec.brief}`);

  // Probe the public route if it is deployed. A route that is not there yet is reported, not failed.
  const base = process.env.SOCI_LIVE_BASE ?? 'https://truth.truvian.xyz/intel/soci';
  for (const path of ['sectors', 'classify?sector=bank&entity_type=company&annual_turnover_aud=200000000&incident_type=availability']) {
    try {
      const res = await fetch(`${base}/${path}`, { headers: { 'User-Agent': 'Truvian intelligence (+https://truvian.xyz)' }, signal: AbortSignal.timeout(8000) });
      const text = await res.text();
      let json: Any | null = null;
      try { json = JSON.parse(text); } catch { json = null; }
      if (res.ok && json) {
        assert.equal(typeof json.answer, 'string');
        briefOk(json.brief);
        assert.ok(Array.isArray(json.sources));
        console.log(`  GET ${base}/${path.split('?')[0]} -> HTTP ${res.status}, brief "${json.brief}"`);
      } else {
        console.log(`  GET ${base}/${path.split('?')[0]} -> HTTP ${res.status} (route not serving JSON yet; handler checks passed)`);
      }
    } catch (err) {
      console.log(`  GET ${base}/${path.split('?')[0]} -> not reachable from here (${err instanceof Error ? err.message : String(err)}); handler checks passed`);
    }
  }
}

if (failures.length) {
  console.error(`\n${failures.length} failed, ${passed} passed:`);
  for (const f of failures) console.error(`  FAIL ${f}`);
  process.exit(1);
}
console.log(`${passed} passed${process.env.LIVE === '1' ? ' (including LIVE mode)' : ''}`);
