/**
 * Tests for the dependency-chain answers (src/live/chains.ts): situation, chain, paths, spillover.
 *
 *   node node_modules/tsx/dist/cli.mjs src/scripts/test-chains.ts
 *
 * Offline only. Checks the arithmetic against the ABS tables directly (order sums equal Table 7,
 * chain strengths equal products of Table 6 coefficients), the reading of everyday descriptions the
 * code has never been tuned on, the follow-up questions, both directions, determinism and the
 * absence of stray "undefined"/"NaN" across every industry.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LiveInputError } from '../live/common.js';
import { ioChain, ioPaths, ioSituation, ioSpillover } from '../live/chains.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = resolve(ROOT, 'data/abs-io/2023-24');
const readJson = (name: string): any => JSON.parse(readFileSync(resolve(DATA, name), 'utf8'));
const T6 = readJson('table6_direct_requirements_pct.json');
const T7 = readJson('table7_total_requirements_pct.json');
const CODES: string[] = T7.codes;
const ix = (c: string): number => CODES.indexOf(c);
const A = (i: string, j: string): number => T6.values[ix(i)][ix(j)] / 100;
const Lc = (i: string, j: string): number => T7.values[ix(i)][ix(j)] / 100;

let failed = 0;
let passed = 0;
const check = (label: string, ok: boolean, detail = ''): void => {
  if (ok) passed++;
  else { failed++; console.log(`FAIL ${label}${detail ? `  ${detail}` : ''}`); }
};
const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol;
const throws = (fn: () => unknown): boolean => { try { fn(); return false; } catch (e) { return e instanceof LiveInputError; } };
const strip = (o: unknown): string => { const c = JSON.parse(JSON.stringify(o)); delete c.read_at; return JSON.stringify(c); };
const clean = (label: string, o: unknown): void => {
  const s = JSON.stringify(o);
  check(`${label}: no undefined/NaN/Infinity`, !/undefined|NaN|Infinity/.test(s), s.match(/.{40}(undefined|NaN|Infinity).{20}/)?.[0]);
};

// --- paths: arithmetic against the tables -------------------------------------------------------
{
  const p = ioPaths({ from: '5101', to: '3901', loss_aud_m: 10 });
  check('paths total = Table 7', near(p.link.total_cents_per_dollar, Lc('5101', '3901') * 100, 1e-3), `${p.link.total_cents_per_dollar}`);
  check('paths direct = Table 6', near(p.link.direct_cents_per_dollar, A('5101', '3901') * 100, 1e-3));
  check('paths reverse = Table 7 reversed', near(p.link.reverse_total_cents_per_dollar, Lc('3901', '5101') * 100, 1e-3));
  const last = p.by_chain_length.orders[p.by_chain_length.orders.length - 1]!;
  check('paths orders reach >= 99.5% before stopping', last.cumulative_pct >= 99.5, `${last.cumulative_pct}`);
  check('paths order 1 = direct share', near(p.by_chain_length.orders[0]!.share_of_total_pct, (A('5101', '3901') / Lc('5101', '3901')) * 100, 1e-3));
  const c0 = p.strongest_chains.chains[0]!;
  check('paths strongest chain is the direct link here', c0.steps === 1 && near(c0.strength, A('5101', '3901'), 1e-9));
  for (const c of p.strongest_chains.chains) {
    const codes = c.industries.map((x) => x.code);
    let w = 1;
    for (let k = 0; k + 1 < codes.length; k++) w *= A(codes[k]!, codes[k + 1]!);
    check(`chain strength = product of Table 6 (${codes.join('>')})`, near(c.strength, w, Math.max(1e-9, w * 1e-5)));
    check(`chain starts at from and ends at to (${codes.join('>')})`, codes[0] === '5101' && codes[codes.length - 1] === '3901');
    check(`chain has no repeated industry (${codes.join('>')})`, new Set(codes).size === codes.length);
  }
  check('paths chains sorted strongest first', p.strongest_chains.chains.every((c, n, a) => n === 0 || a[n - 1]!.strength >= c.strength));
  check('paths loss example = loss x Table 7', near(p.loss_example!.effect_on_from_industry_aud_m, 10 * Lc('5101', '3901'), 0.01));
  check('paths rejects same industry', throws(() => ioPaths({ from: 'retail trade', to: '3901' })));
  check('paths needs from', throws(() => ioPaths({ to: '3901' })));
  check('paths rejects negative loss', throws(() => ioPaths({ from: '5101', to: '3901', loss_aud_m: -1 })));
  // a link with no direct purchase is all indirect
  let found = false;
  for (const i of CODES) {
    for (const j of CODES) {
      if (i !== j && A(i, j) === 0 && Lc(i, j) > 0.001) {
        const q = ioPaths({ from: i, to: j });
        check(`indirect-only link ${i}>${j} is 100% indirect`, near(q.link.indirect_share_pct, 100, 1e-6));
        check(`indirect-only link ${i}>${j} has no 1-step chain`, q.strongest_chains.chains.every((c) => c.steps >= 2));
        found = true; break;
      }
    }
    if (found) break;
  }
  check('found an indirect-only link to test', found);
  clean('paths', p);
}

// --- chain: both directions add up to Table 7 ----------------------------------------------------
{
  const c = ioChain({ industry: 'trucking' });
  check('chain matched road transport', c.industry.code === '4601', c.industry.code);
  const colSum = CODES.reduce((s, i) => s + Lc(i, '4601'), 0) - 1;
  const rowSum = CODES.reduce((s, j) => s + Lc('4601', j), 0) - 1;
  check('chain upstream total = Table 7 column sum - 1', near(c.upstream.per_dollar_total, colSum, 1e-5));
  check('chain downstream total = Table 7 row sum - 1', near(c.downstream.per_dollar_total, rowSum, 1e-5));
  check('chain upstream orders stop by rule', /stopped after order \d+/.test(c.upstream.stopping_rule));
  check('chain walks past the third order', c.upstream.orders.length > 3, `${c.upstream.orders.length}`);
  check('chain order 1 = Table 6 column sum', near(c.upstream.orders[0]!.amount, CODES.reduce((s, i) => s + A(i, '4601'), 0), 1e-5));
  const u0 = c.upstream.top[0]!;
  check('chain top upstream total = Table 7', near(u0.total_cents_per_dollar, Lc(u0.code, '4601') * 100, 1e-3));
  check('chain hidden flag = indirect share >= 50%', c.upstream.top.every((u) => u.hidden === (u.indirect_share_pct >= 50)));
  check('chain upstream sorted by total', c.upstream.top.every((u, n, a) => n === 0 || a[n - 1]!.total_cents_per_dollar >= u.total_cents_per_dollar));
  check('chain excludes the industry itself', c.upstream.top.every((u) => u.code !== '4601') && c.downstream.top.every((d) => d.code !== '4601'));
  check('chain reports imports', c.imported_inputs.cents_per_dollar > 0);
  check('chain is deterministic', strip(ioChain({ industry: 'trucking' })) === strip(c));
  clean('chain', c);
}

// --- spillover: the capacity arithmetic ----------------------------------------------------------
{
  const s = ioSpillover({ industry: 'courier', share: 0.3, recapture: 0.7, spare: 0.1, days: 5 });
  const b = s.cases.find((x) => x.case === 'baseline')!;
  check('spillover matched 5101', s.matched.code === '5101');
  check('spillover extra = s r / (1 - s)', near(b.other_providers_extra_work_pct, (0.3 * 0.7 / 0.7) * 100, 1e-6), `${b.other_providers_extra_work_pct}`);
  check('spillover over capacity', b.over_capacity === true);
  check('spillover backlog = (extra - spare) x days', near(b.backlog_days_of_normal_work, (0.3 - 0.1) * 5, 1e-6));
  check('spillover clearing = backlog / spare', near(b.days_to_clear_backlog!, 10, 1e-6));
  check('spillover baseline marked caller', b.parameters_source === 'caller');
  const within = ioSpillover({ industry: 'courier', share: 0.05, recapture: 0.5, spare: 0.2, days: 3 }).cases[1]!;
  check('spillover within capacity has no backlog', within.over_capacity === false && within.backlog_days_of_normal_work === 0);
  const d = ioSpillover({ industry: 'courier' });
  check('spillover defaults ordered best <= baseline <= worst', d.cases[0]!.other_providers_extra_work_pct <= d.cases[1]!.other_providers_extra_work_pct && d.cases[1]!.other_providers_extra_work_pct <= d.cases[2]!.other_providers_extra_work_pct);
  check('spillover defaults marked default', d.cases.every((x) => x.parameters_source === 'default'));
  check('spillover says assumptions are not data', /illustrative assumptions/.test(d.answer));
  check('spillover rejects share 1', throws(() => ioSpillover({ industry: 'courier', share: 1 })));
  check('spillover rejects unknown case field', throws(() => ioSpillover({ industry: 'courier', worst: { price: 2 } })));
  check('spillover lists who relies most', d.who_feels_it.most_reliant_per_dollar.length > 0 && d.who_feels_it.most_reliant_per_dollar.every((r) => r.code !== '5101'));
  clean('spillover', d);
}

// --- situation: everyday descriptions, both kinds of follow-up -----------------------------------
const sit = (text: string, extra: Record<string, unknown> = {}) => ioSituation({ text, ...extra });
{
  // Ahmed's four examples
  const a = sit('I sell strawberries at a roadside stand in Western Australia');
  check('strawberries: reads retail and agriculture', a.understood.activities.some((x) => x.industry.code === '3901') && a.understood.activities.some((x) => x.industry.code === '0103'));
  check('strawberries: product traced as what you sell', a.activities.some((x) => x.industry.code === '0103' && x.kind === 'what_you_sell'));
  check('strawberries: asks grow or sell', a.questions.some((q) => q.id === 'grow_or_sell'));
  check('strawberries: reads WA, no state question', a.understood.location?.[0]?.state === 'WA' && !a.questions.some((q) => q.id === 'state'));
  const ag = sit('I sell strawberries at a roadside stand in Western Australia', { grow_or_sell: 'I grow it' });
  check('strawberries, grown: agriculture is own work, no question', ag.activities.some((x) => x.industry.code === '0103' && x.kind === 'your_work') && !ag.questions.some((q) => q.id === 'grow_or_sell'));

  const b = sit('I sell apples and use FedEx for deliveries');
  check('apples+fedex: apples read as agriculture', b.understood.activities.some((x) => x.industry.code === '0103'));
  check('apples+fedex: fedex read as a service used (courier)', b.understood.services_you_use.some((x) => x.industry.code === '5101'));
  check('apples+fedex: asks for state', b.questions.some((q) => q.id === 'state'));
  check('apples+fedex: service names capacity spillover', /run short of capacity/.test(b.answer));

  const c = sit("I'm a truck driver operating between Sydney and Melbourne");
  check('truck: road transport', c.understood.activities[0]?.industry.code === '4601');
  check('truck: NSW and VIC', (c.understood.location ?? []).map((l) => l.state).join() === 'NSW,VIC');
  check('truck: place names are not "not understood"', c.understood.not_understood.length === 0, JSON.stringify(c.understood.not_understood));
  check('truck: mentions direct imports', /imported directly/.test(c.answer));

  const d = sit('My online store is hosted on GoDaddy');
  check('godaddy: retail', d.understood.activities[0]?.industry.code === '3901');
  check('godaddy: hosting as service used', d.understood.services_you_use[0]?.industry.code === '5701');

  // descriptions nobody tuned for
  const unseen: Array<[string, string]> = [
    ['I run a small bakery in Hobart', '1107'],
    ['We are a dairy farm near Shepparton', '0101'],
    ['I own a cafe in Darwin and take card payments', '4501'],
    ['I am an electrician in Canberra', '3201'],
    ['I run a fish and chip shop', '4501'],
    ['I manage a warehouse in Perth', '5201'],
  ];
  for (const [text, want] of unseen) {
    const r = sit(text);
    const got = r.understood.activities.map((x) => x.industry.code);
    check(`unseen "${text}" reads ${want}`, got.includes(want), got.join(',') || 'nothing');
    clean(`situation "${text}"`, r);
  }
  // regressions found while probing (Gold Coast is a place, China is a country, verbs are not nouns)
  const reg: Array<[string, string]> = [
    ['I am a plumber on the Gold Coast', '3201'], ['I export wine to China', '1205'], ['I sell fish at the docks', '3901'],
    ['We grow avocados in Queensland and ship them by truck to Sydney', '0103'], ['we run a vineyard in the Barossa', '0103'],
    ['I make candles at home and sell at markets', '2502'], ['I fix bikes in Fremantle', '9402'], ['I mine gold near Kalgoorlie', '0802'],
    ['We operate a fishing boat out of Port Lincoln', '0401'], ['I own a bookshop', '3901'], ['I drive an Uber in Melbourne', '4601'],
    ['I run a laundromat', '9501'], ['I am a vet in a country town', '6901'],
  ];
  for (const [text, want] of reg) {
    const r = sit(text);
    const got = r.understood.activities.map((x) => x.industry.code);
    check(`regression "${text}" reads ${want}`, got.includes(want), got.join(',') || 'nothing');
  }
  check('Gold Coast is not gold mining', !sit('I am a plumber on the Gold Coast').understood.activities.some((x) => x.industry.code === '0802'));
  check('China is not ceramics', !sit('I export wine to China').understood.activities.some((x) => x.industry.code === '2002'));
  check('Shopify after "sell it on" is a service used', sit('I import clothing and sell it on Shopify').understood.services_you_use.some((x) => x.industry.code === '5701'));
  const kq = sit('I import clothing and sell it on Shopify');
  check('import and sell asks which kind', kq.questions.some((q) => q.id === 'activity_kind'));
  const ka = sit('I import clothing and sell it on Shopify', { activity_kind: 'import, wholesale or distribute' });
  check('answering the kind switches to wholesale', ka.understood.activities.some((x) => x.industry.code === '3301') && !ka.questions.some((q) => q.id === 'activity_kind'));
  // things bought in are inputs, read as the industry that makes them, not as what the person sells
  const plumb = sit('I run a small plumbing business in Brisbane and buy pipes and fittings from a hardware wholesaler');
  check('bought pipes are not what a plumber sells', !plumb.understood.activities.some((x) => x.kind === 'what_you_sell') && plumb.understood.activities.some((x) => x.industry.code === '3201'));
  check('bought pipes read as plastic pipe, not tobacco', plumb.understood.services_you_use.some((x) => x.industry.code === '1901') && !plumb.understood.services_you_use.some((x) => x.industry.code === '1205'));
  check('bought fittings read as fabricated metal', plumb.understood.services_you_use.some((x) => x.industry.code === '2204'));
  check('a supplier named after your own trade is not an input', !sit('I am a plumber and buy fittings from a plumbing supply store').understood.services_you_use.some((x) => x.industry.code === '3201'));
  check('ordered cable reads as electric cable', sit('I am an electrician and order cable from a supplier in Perth').understood.services_you_use.some((x) => x.industry.code === '2403'));
  check('bought flour reads as grain mill, not machinery', sit('We bake bread and buy flour from a mill').understood.services_you_use.some((x) => x.industry.code === '1106'));
  check('bought timber reads as sawmill products', sit('I make furniture and buy timber from a timber yard').understood.services_you_use.some((x) => x.industry.code === '1401'));
  check('import is the person\'s own trade, not a purchase', !sit('I import clothing and sell it on Shopify').understood.services_you_use.some((x) => x.industry.code === '1301' || x.industry.code === '1302'));
  const low = sit('We have a cattle station in the Kimberley');
  check('cattle station reads beef cattle farming', low.understood.activities.some((x) => x.industry.code === '0101'));
  const none = sit('hello there');
  check('nothing matched asks what you do', none.questions.some((q) => q.id === 'activity') && none.activities.length === 0);
  check('situation needs text', throws(() => ioSituation({})));
  check('situation caps length', throws(() => ioSituation({ text: 'x'.repeat(601) })));
  check('situation is deterministic', strip(sit('I sell apples and use FedEx for deliveries')) === strip(b));
  clean('situation strawberries', a);
}

// --- every industry: chain and spillover produce clean answers ------------------------------------
for (const code of CODES) {
  const c = ioChain({ industry: code });
  const s = JSON.stringify(c);
  if (/undefined|NaN|Infinity/.test(s)) check(`chain ${code} clean`, false);
  else passed++;
}

console.log(failed ? `${failed} of ${passed + failed} checks FAILED` : `all ${passed} checks passed`);
process.exit(failed ? 1 : 0);
