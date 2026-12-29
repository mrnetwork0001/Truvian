/**
 * Accuracy of /intel/io/situation on everyday descriptions (src/live/chains.ts).
 *
 *   node node_modules/tsx/dist/cli.mjs src/scripts/eval-situation.ts
 *
 * Two sets of 25 descriptions, each written before it was first run, with the expected IOIG checked
 * against the ABS concordance. Scores on first sight (28 Dec 2026): set 1 15/25, set 2 16/25.
 * Set 3 (what a business buys in, 15 descriptions) on first sight, 29 Dec 2026: 8/15 with the buying
 * reader, 0/15 with the reader of 28 Dec.
 * The reader was then improved using their misses, so later scores on these sets are no longer
 * held-out numbers; a new set is needed for that. A description counts as read when any industry it
 * names is one of the expected IOIGs.
 */
import { ioSituation } from '../live/chains.js';

const SET1: Array<[string, string[]]> = [
  ['I run a florist in Newcastle', ['3901']],
  ['We have a cattle station in the Kimberley', ['0101']],
  ['I am a carpenter building decks', ['3201']],
  ['I own a pub in Fitzroy', ['4501']],
  ['I sell coffee from a van at the beach', ['4501', '3901']],
  ['We manufacture steel beams', ['2101', '2201', '2202', '2203']],
  ['I drive an Uber in Melbourne', ['4601']],
  ['I am a real estate agent', ['6702', '6701']],
  ['I grow wheat near Wagga Wagga', ['0101']],
  ['I run a motel on the highway', ['4401']],
  ['I build websites for small businesses', ['7001']],
  ['We print t-shirts and sell them online', ['1601', '3901', '1301', '1302']],
  ['I am a vet in a country town', ['6901', '7001', '6970']],
  ['I run a car wash', ['9401']],
  ['We breed racehorses', ['0102', '9101']],
  ['I sell insurance', ['6301', '6401']],
  ['I own a bookshop', ['3901']],
  ['I make furniture by hand', ['2501']],
  ['I run a mechanic workshop fixing cars', ['9401']],
  ['We grow mushrooms in sheds', ['0103']],
  ['I am a cleaner for offices', ['7310']],
  ['I sell solar panels and install them', ['3201', '3901', '3301']],
  ['We run a dairy processing plant', ['1103']],
  ['I am a security guard', ['7701']],
  ['I export wine to China', ['1205', '3301']],
];

const SET2: Array<[string, string[]]> = [
  ['I run a bottle shop in Launceston', ['3901']],
  ['We grow cotton in the Murray Darling', ['0101', '0103', '0102']],
  ['I am a painter and decorator', ['3201']],
  ['I own a hotel with a restaurant', ['4401', '4501']],
  ['I sell flowers at a weekend market', ['3901']],
  ['We make cheese on our farm', ['1103']],
  ['I am a taxi driver in Darwin', ['4601']],
  ['I manage an apartment block', ['6701', '6702']],
  ['We farm oysters in Tasmania', ['0201']],
  ['I run a caravan park by the sea', ['4401']],
  ['I am a software developer working remotely', ['7001', '5401']],
  ['We sew school uniforms', ['1302', '1301']],
  ['I am a physiotherapist', ['8401']],
  ['I run a laundromat', ['9501']],
  ['We keep bees and sell honey', ['0102', '1109', '3901']],
  ['I am a mortgage broker', ['6401', '6201']],
  ['I own a toy shop', ['3901']],
  ['I build houses', ['3001']],
  ['I repair phones', ['9402']],
  ['We grow grapes for wine', ['0103']],
  ['I am a gardener for council parks', ['7310', '7501', '9502', '0501']],
  ['I sell cars', ['3901']],
  ['We run a brewery and a taproom', ['1202', '4501']],
  ['I drive a school bus', ['4601']],
  ['I sell fish at the docks', ['3901', '0401']],
];

/**
 * Set 3 (29 Dec 2026): what a business buys in. Fifteen descriptions written, with their expected IOIGs
 * checked against the ABS concordance, before the first run. One counts as read when an industry it
 * names as the person's work is expected, and a thing it names as bought in (services_you_use) is
 * expected too, and nothing bought is read as what the person sells.
 */
const SET3: Array<[string, string[], string[]]> = [
  ['I run a pizza shop and buy cheese from a supplier', ['4501', '3901'], ['1103']],
  ['We are a winery and buy grapes from growers in the Barossa', ['1205'], ['0103']],
  ['I am a builder and order bricks from a brickworks', ['3001', '3201'], ['2002']],
  ['I run a butcher shop and buy carcasses from an abattoir', ['3901'], ['1101']],
  ['We make beer and buy hops and malt from suppliers', ['1202'], ['0103', '1106']],
  ['I am a mechanic and order spare parts from a dealer', ['9401'], ['2301', '3301', '3901']],
  ['I own a bakery and purchase sugar from a refinery', ['1107', '3901'], ['1108']],
  ['We run a furniture store and buy sofas from a factory', ['3901'], ['2501']],
  ['I make jewellery and buy silver from a refiner', ['2502'], ['2102']],
  ['I run a printing business and buy paper from a paper mill', ['1601'], ['1501']],
  ['We are a dairy farm and buy fertiliser from a supplier', ['0101'], ['1803']],
  ['I run a restaurant and source fish from a fishing co-op', ['4501'], ['0401', '1102']],
  ['I am a painter and buy paint from a hardware store', ['3201'], ['1901']],
  ['We build boats and order aluminium from a mill', ['2302'], ['2102']],
  ['I run a hair salon and buy shampoo from a wholesaler', ['9501'], ['1804']],
];
{
  let ok = 0;
  for (const [text, doExp, useExp] of SET3) {
    const r = ioSituation({ text });
    const does = r.understood.activities.filter((a) => a.kind !== 'what_you_sell').map((a) => a.industry.code);
    const sold = r.understood.activities.filter((a) => a.kind === 'what_you_sell').map((a) => a.industry.code);
    const used = r.understood.services_you_use.map((u) => u.industry.code);
    const pass = does.some((c) => doExp.includes(c)) && used.some((c) => useExp.includes(c)) && !sold.some((c) => useExp.includes(c));
    if (pass) ok++; else console.log(`MISS set 3: ${text} -> does ${does.join(',') || '-'}; sells ${sold.join(',') || '-'}; buys ${used.join(',') || '-'}`);
  }
  console.log(`set 3: ${ok}/${SET3.length}`);
}

for (const [label, set] of [['set 1', SET1], ['set 2', SET2]] as const) {
  let ok = 0;
  for (const [t, want] of set) {
    const s = ioSituation({ text: t });
    const got = s.understood.activities.map((a) => a.industry.code);
    const hit = got.some((g) => want.includes(g));
    if (hit) ok++;
    else console.log(`MISS ${label}: ${t} -> ${got.join(',') || '(asks ' + s.questions.map((q) => q.id).join(',') + ')'}`);
  }
  console.log(`${label}: ${ok}/${set.length}`);
}
