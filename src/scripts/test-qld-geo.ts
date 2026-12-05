/**
 * Queensland geology miner tests (src/qldgeo).
 *
 * Offline first: question parsing (Gold Rush's fixed question and free-form
 * ones), scope refusals, micro-degree parsing, polygon containment and the
 * ranking's determinism. Then live, against the real GSQ services through the
 * miner's own HTTP routes (Fastify inject, no port): six real workings must
 * come back with named CR reports and GSQ links, the answer must name the
 * working the way Gold Rush checks it, and nonsense / out-of-scope questions
 * must come back empty.
 *
 *   npm run test:qld-geo            (QLD_GEO_OFFLINE=1 skips the live part)
 */
import { strict as assert } from 'node:assert';
import { parseQuestion } from '../qldgeo/question.js';
import { goldRank, localityTown, polygonContains, udeg, type Hit, type Site } from '../qldgeo/gsq.js';
import { names, placeText, rank, recordLine, WHEN_RE } from '../qldgeo/research.js';
import { buildQldGeoMiner, clearCaches } from '../qldgeo/miner.js';

let passed = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); passed++; console.log(`ok  ${name}`); };

// Gold Rush's questionFor() and its "names the mine" / topic rules
// (fexx301/oathcast payment-canary/src/gold-rush.ts), reproduced to check compatibility.
const titled = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
function goldRushQuestion(site: { name: string; sheet: string; site_no?: number }): string {
  const near = site.sheet && site.sheet.toUpperCase() !== site.name.toUpperCase() ? ` near ${titled(site.sheet)}` : '';
  const no = site.site_no ? ` (site ${site.site_no})` : '';
  const q = `Tell me about the ${titled(site.name)} gold mine${no}${near}, Queensland: who owned it, how much gold it produced, ` + 'and when and why it closed.';
  return q.length <= 256 ? q : q.slice(0, 256);
}
const GENERIC = new Set(['MOUNT', 'MT', 'NO', 'LODE', 'THE', 'GOLD', 'MINE', 'REEF', 'NORTH', 'SOUTH', 'EAST', 'WEST', 'AND', 'OF']);
function keyWord(name: string): string {
  const words = name.toUpperCase().split(/[^A-Z]+/).filter((w) => w.length > 2 && !GENERIC.has(w));
  return words.sort((a, b) => b.length - a.length)[0] ?? name.toUpperCase();
}
const ownWords = (a: string) => a.replace(/"[^"]*"|“[^”]*”/g, ' ').replace(/Tell me about the [^:]*: who owned it, how much gold it produced, and when and why it closed\.?/gi, ' ');
const namesSite = (answer: string, siteName: string) => ownWords(answer).toUpperCase().includes(keyWord(siteName));
const TOPICS: Record<string, RegExp> = {
  ownership: /\b(owned|owner|owners|company|companies|proprietor|syndicate|lease(holder)?)\b/i,
  production: /\b(\d[\d,.]*\s*(oz|ounces?|kg|tonnes? of gold|t of gold))\b|\bproduc(ed|tion)\b/i,
  closure: /\b(closed|closure|ceased|shut|abandoned in|worked until)\b/i,
};
const SAYS_MISSING = /\b(holds?|has|gives?|contains?|records?) no\b|\bno (owners?|ownership|production|closure)\b|\bnot (production|owners?|closure)\b|\bunknown\b/i;
function topicsCovered(answer: string, siteName: string): string[] {
  const key = keyWord(siteName);
  const kept = ownWords(answer).split(/(?<=[.;!?])\s+/).filter((s) => !SAYS_MISSING.test(s) && s.toUpperCase().includes(key)).join(' ');
  return Object.entries(TOPICS).filter(([, re]) => re.test(kept)).map(([k]) => k);
}

// ------------------------------------------------------------------ offline

await t("Gold Rush's question: name, site number and sheet", () => {
  const q = parseQuestion(goldRushQuestion({ name: 'MOUNTAIN MAID', sheet: 'MUNGANA', site_no: 42091 }));
  assert.deepEqual(q, { name: 'MOUNTAIN MAID', siteNo: 42091, near: 'MUNGANA', inScope: true, reason: null });
  const mm = parseQuestion(goldRushQuestion({ name: 'MOUNT MORGAN', sheet: 'MOUNT MORGAN', site_no: 494270 }));
  assert.deepEqual(mm, { name: 'MOUNT MORGAN', siteNo: 494270, near: null, inScope: true, reason: null });
});

await t('free-form questions name the working', () => {
  assert.equal(parseQuestion('GSQ reports for the Palmer River goldfield').name, 'PALMER RIVER');
  assert.equal(parseQuestion('What exploration was done around Croydon?').name, 'CROYDON');
  assert.equal(parseQuestion('What company reports cover Mount Morgan?').name, 'MOUNT MORGAN');
  assert.equal(parseQuestion('Company reports for the Mountain Maid mine near Mungana').near, 'MUNGANA');
  assert.equal(parseQuestion('geology of GSQ site 40172').siteNo, 40172);
});

await t('out of scope: crypto, other states, unrelated', () => {
  assert.equal(parseQuestion('What is the price of bitcoin today?').inScope, false);
  assert.equal(parseQuestion('Which gold mining pools have the highest hash rate?').inScope, false);
  assert.equal(parseQuestion('Who discovered gold at Kalgoorlie in Western Australia?').inScope, false);
  assert.equal(parseQuestion('Who won the 2022 football world cup?').inScope, false);
  assert.equal(parseQuestion('Gold reports near Croydon, Queensland').inScope, true);
});

await t('micro-degrees are exact on the decimal string', () => {
  assert.equal(udeg('-17.114606'), -17114606);
  assert.equal(udeg(144.06778), 144067780);
  assert.equal(udeg('150.5'), 150500000);
  assert.equal(udeg('x'), null);
});

await t('MINOCC helpers: gold class and locality town', () => {
  assert.equal(goldRank('Au(g);Cu(l)'), 6);
  assert.equal(goldRank('Sn(vs);Pb(vs)'), 0);
  assert.equal(localityTown('1.1KM SE OF CHARTERS TOWERS'), 'CHARTERS TOWERS');
  assert.equal(localityTown('36 KM SOUTH-WEST OF ROCKHAMPTON, 90KM WNW OF GLADSTONE.'), 'ROCKHAMPTON');
});

await t('polygon containment, holes included', () => {
  const sq = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] };
  assert.equal(polygonContains(sq, 2, 2), true);
  assert.equal(polygonContains(sq, 5, 5), false); // in the hole
  assert.equal(polygonContains(JSON.stringify(sq), 11, 5), false);
  assert.equal(polygonContains('not json', 1, 1), null);
});

await t('ranking is deterministic and puts the named, covering, local report first', () => {
  const site: Site = { site_no: 1, name: 'MOUNTAIN MAID', sheet: 'MUNGANA', locality: '5 KM W OF MUNGANA', latitude: '-17.100000', longitude: '144.100000', lat_udeg: -17100000, lon_udeg: 144100000, commodities: 'Au(m)', status: '', size: '', extent: '', recorded: '' };
  const box = (d: number) => ({ minx: 144100000 - d, miny: -17100000 - d, maxx: 144100000 + d, maxy: -17100000 + d });
  const hits: Hit[] = [
    { name: 'cr000003', title: 'EPM 3, BIG AREA', year: 1990, box: box(500000), commodities: ['gold'], permits: [] },
    { name: 'cr000002', title: 'EPM 2, MOUNTAIN MAID, FINAL REPORT', year: 1985, box: box(10000), commodities: ['gold'], permits: [] },
    { name: 'cr000004', title: 'EPM 4, MUNGANA WEST', year: 1992, box: box(20000), commodities: ['tin'], permits: [] },
    { name: 'cr000001', title: 'MOUNTAIN MAID, CHARTERS TOWERS', year: 2000, box: { minx: 146000000, miny: -20100000, maxx: 146100000, maxy: -20000000 }, commodities: ['gold'], permits: [] },
    { name: 'cr000005', title: 'EPM 5, SMALL AREA', year: 2001, box: box(1000), commodities: ['gold'], permits: [] },
  ];
  const order = (hs: Hit[]) => rank(site, 'MOUNTAIN MAID', hs, []).map((r) => r.hit.name);
  const expected = ['cr000002', 'cr000004', 'cr000005', 'cr000003']; // named; covers + names the sheet; covers, smallest area first; the far Mountain Maid dropped
  assert.deepEqual(order(hits), expected);
  assert.deepEqual(order([...hits].reverse()), expected);
  assert.equal(names('MT MORGAN PROJECT', 'MOUNT MORGAN'), true);
  assert.equal(names('MOUNTAIN MAIDEN', 'MOUNTAIN MAID'), false);
});

await t('the record sentence says what MINOCC holds, in plain words', () => {
  const site: Site = { site_no: 482259, name: 'UNNAMED 826867', sheet: 'TOWNSVILLE', locality: '16.6 KM N OF TOWNSVILLE.', latitude: '-19.110765', longitude: '146.836240', lat_udeg: -19110765, lon_udeg: 146836240, commodities: 'Au(vs)', status: 'ABANDONED MINE', size: '<0.5 TONNES', extent: '50 LONG, 4 WIDE AND 2 DEEP', recorded: '1995-08-31' };
  assert.equal(placeText('63.7KM S OF BOWEN'), '63.7 km south of Bowen');
  assert.equal(placeText('3.0 KM ENE OF THORNBOROUGH'), '3.0 km east-north-east of Thornborough');
  assert.equal(recordLine(site), "GSQ site 482259 (Unnamed 826867, 16.6 km north of Townsville, Townsville sheet): the Geological Survey of Queensland's mineral occurrence record lists it as an abandoned mine; gold size band under 0.5 tonnes; workings 50 long, 4 wide and 2 deep (as recorded), in an entry made on 31 August 1995.");
  assert.ok(WHEN_RE.test('When was GSQ site 482259 last worked?'));
  assert.ok(WHEN_RE.test('At the time site 578739 stopped working, what was gold worth per ounce?'));
  assert.ok(!WHEN_RE.test('What GSQ company reports cover the Charters Towers goldfield?'));
});

// ------------------------------------------------------------------ live

if (process.env.QLD_GEO_OFFLINE === '1') {
  console.log(`\n${passed} passed (offline only)`);
  process.exit(0);
}

const app = buildQldGeoMiner({ logger: false });
const ask = async (question: string, method: 'GET' | 'POST' = 'GET') => {
  const res = method === 'GET'
    ? await app.inject({ method: 'GET', url: `/research?${new URLSearchParams({ question })}` })
    : await app.inject({ method: 'POST', url: '/research', payload: { question } });
  return { status: res.statusCode, body: res.json() as Record<string, any> };
};

const WORKINGS = [
  { name: 'MOUNTAIN MAID', sheet: 'MUNGANA', site_no: 42091 },
  { name: 'MOUNT MORGAN', sheet: 'MOUNT MORGAN', site_no: 494270 },
  { name: 'GYMPIE', sheet: 'GYMPIE', site_no: 40172 },
  { name: 'CROYDON', sheet: 'CROYDON', site_no: 479065 },
  { name: 'PALMER RIVER', sheet: 'STRATHLEVEN', site_no: 40320 },
];

for (const w of WORKINGS) {
  await t(`live: ${titled(w.name)} (site ${w.site_no}), Gold Rush's question`, async () => {
    const { status, body } = await ask(goldRushQuestion(w), w.site_no % 2 ? 'GET' : 'POST');
    assert.equal(status, 200);
    assert.equal(body.in_scope, true);
    assert.equal(body.site_no, w.site_no, 'site_no echoes the asked site, so Gold Rush keeps the rows');
    assert.ok(body.company_reports_found > 0, 'reports found');
    assert.ok(body.exploration.length > 0 && body.exploration.length <= 10);
    for (const r of body.exploration) {
      assert.equal(r.record_type, 'company_report');
      assert.match(r.record_id, /^CR\d{6}$/);
      assert.equal(r.cr_number, Number(r.record_id.slice(2)));
      assert.ok(r.title.length > 0);
      assert.equal(r.source_url, `https://geoscience.data.qld.gov.au/data/report/${r.record_id.toLowerCase()}`);
      assert.ok(Number.isInteger(r.year) || r.year === null);
    }
    assert.deepEqual(body.sources.slice(0, body.exploration.length), body.exploration.map((r: any) => r.source_url));
    assert.equal(body.source_count, body.sources.length);
    assert.ok(Array.from(body.brief as string).length <= 80);
    assert.ok((body.answer as string).includes(titled(w.name)), 'answer names the working');
    assert.ok(namesSite(body.answer, w.name), "Gold Rush's namesSite() accepts the answer");
    assert.ok((body.answer as string).includes(body.exploration[0].record_id), 'answer lists the top report');
    assert.ok((body.answer as string).includes('https://geoscience.data.qld.gov.au/data/report/cr'));
    assert.deepEqual(topicsCovered(body.answer, w.name), [], 'no ownership/production/closure claimed from catalogue records');
    assert.ok(!JSON.stringify(body).match(/\d\.\d{7,}/), 'no long floats anywhere in the response');
    console.log(`      ${body.company_reports_found} reports, top ${body.exploration[0].record_id} (${body.exploration[0].year}) ${body.exploration[0].relation}`);
  });
}

await t('live: Charters Towers goldfield, free-form, by title', async () => {
  const { status, body } = await ask('What GSQ company reports cover the Charters Towers goldfield?');
  assert.equal(status, 200);
  assert.ok(body.company_reports_found > 0);
  assert.ok(body.exploration.every((r: any) => /CHARTERS TOWERS/.test(r.title)));
  assert.ok(body.exploration.every((r: any) => r.source_url.startsWith('https://geoscience.data.qld.gov.au/data/report/cr')));
  console.log(`      ${body.company_reports_found} reports, top ${body.exploration[0].record_id}`);
});

await t('live: the same question gives a byte-identical response, cached or read afresh', async () => {
  const q = goldRushQuestion(WORKINGS[0]!);
  const a = await ask(q);
  clearCaches();
  const b = await ask(q, 'POST');
  assert.equal(JSON.stringify(a.body), JSON.stringify(b.body));
});

await t('live: a working that does not exist is said plainly, not guessed', async () => {
  const { status, body } = await ask(goldRushQuestion({ name: 'ZZYZXQWORP', sheet: 'NOWHERE' }));
  assert.equal(status, 200);
  assert.equal(body.company_reports_found, 0);
  assert.deepEqual(body.exploration, []);
  assert.deepEqual(body.sources, []);
  assert.match(body.answer, /^No GSQ company report found/);
  assert.equal(body.brief, 'No GSQ company report found for Zzyzxqworp');
});

await t('live: outside Queensland mining, a general answer labelled as model knowledge (or the plain reply without a key)', async () => {
  for (const q of ['What is the price of bitcoin today?', 'Who won the 2022 football world cup?']) {
    const { status, body } = await ask(q);
    assert.equal(status, 200);
    assert.equal(body.in_scope, false);
    assert.deepEqual(body.sources, [], 'no sources are claimed');
    assert.equal(body.source_count, 0);
    assert.deepEqual(body.exploration, []);
    if (body.answered_by) assert.match(body.answer, /own knowledge; no sources/);
    else assert.match(body.answer, /outside that scope/);
    assert.ok(body.brief.length <= 80);
  }
  if (process.env.NVIDIA_API_KEY) assert.match((await ask('Who won the 2022 football world cup?')).body.answer, /Argentina/);
});

await t('live: a site question about when it was worked says the record holds no such year, and guesses no price', async () => {
  const { status, body } = await ask('At the time site 578739 stopped working, what was gold worth per ounce?');
  assert.equal(status, 200);
  assert.equal(body.site_no, 578739);
  assert.match(body.answer, /^GSQ site 578739 \(Welcome Dick, 63\.7 km south of Bowen, Urannah sheet\)/);
  assert.match(body.answer, /gives no year the working was last worked or closed, so the gold price at that time cannot be given/);
  assert.ok(!/US\$|\$\d/.test(body.answer), 'no price is stated');
});

if (process.env.NVIDIA_API_KEY) await t('live: a quoted paper is answered from its Crossref record, with the DOI as the source', async () => {
  const { body } = await ask('What does the released source establish about "Recovery Of Cellulase By HPMC-salt Precipitation: Analysis By Statistical Experimental Design."? Specifically, how many semicolon-separated author entries does that release list?');
  assert.deepEqual(body.sources, ['https://doi.org/10.1385/abab:79:1-3:807']);
  assert.equal(body.source_count, 1);
  assert.match(body.answer, /\b(five|5)\b/);
  assert.match(body.answer, /From the Crossref record for doi:10\.1385\/abab:79:1-3:807/);
});

await t('input errors are 400 with a reason', async () => {
  assert.equal((await ask('')).status, 400);
  assert.equal((await ask(`gold ${'x'.repeat(300)}`)).status, 400);
});

await t('health', async () => {
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().ok, true);
});

await app.close();
console.log(`\n${passed} passed`);
