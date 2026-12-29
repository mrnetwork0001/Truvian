/**
 * The ABS ANZSIC 2006 (Revision 2.0) primary activities, used to read a person's own words.
 *
 * data/anzsic/anzsic2006r2_activities.json holds every class's published list of primary activities
 * ("Avocado growing", "Vineyard operation", "Clothing retailing" ...), built by
 * src/scripts/build_anzsic_activities.py from the ABS publication and checked against the ABS IOIG
 * concordance. A word the person used is matched to the activities that name it, and the words around
 * it ("grow", "make", "sell", "import") decide between growing, making, selling and services. When they
 * do not, the caller gets the choices back instead of a guess.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../data/anzsic/anzsic2006r2_activities.json');

interface ClassDoc { code: string; title: string; description: string; primary_activities: string[]; ioigs: string[] }
interface ActivitiesDoc { source: { name: string; original_url: string; archive_url: string; archived_at: string; sha256: string; licence: string; note: string }; class_count: number; activity_count: number; classes: ClassDoc[] }

const DOC: ActivitiesDoc = JSON.parse(readFileSync(FILE, 'utf8')) as ActivitiesDoc;
if (DOC.class_count !== DOC.classes.length || DOC.classes.length < 500) throw new Error('anzsic activities data is invalid: rebuild with src/scripts/build_anzsic_activities.py');
export const ACTIVITIES_SOURCE = DOC.source;
export const ACTIVITY_COUNTS = { classes: DOC.class_count, activities: DOC.activity_count };

export type ActivityKind = 'grow' | 'make' | 'retail' | 'wholesale' | 'service';
export const KIND_WORDS: Record<ActivityKind, string> = { grow: 'grow or farm', make: 'make or process', retail: 'sell to the public', wholesale: 'import, wholesale or distribute', service: 'provide a service' };

const GENERIC: Array<[RegExp, ActivityKind]> = [
  [/^(growing|farming|raising|breeding|grazing|cultivation|harvesting|fishing|aquaculture|trawling|hatchery|nursery|plantation|logging|production)$/, 'grow'],
  [/^(manufacturing|making|processing|milling|brewing|baking|distilling|refining|smelting|canning|bottling|fabricating|fabrication|assembly|printing|preserving|curing|blending|spinning|weaving|knitting|tanning|casting|forging|moulding|extrusion|mining|quarrying|extraction)$/, 'make'],
  [/^(retailing|retail)$/, 'retail'],
  [/^(wholesaling|wholesale|importing|exporting|distribution|distributing|agency)$/, 'wholesale'],
  [/^(service|services|operation|operating|hire|rental|leasing|transport|haulage|repair|repairing|maintenance|installation|consultancy|consulting|management|contracting|cleaning|delivery)$/, 'service'],
];
const SKIP = new Set(['and', 'or', 'of', 'for', 'the', 'with', 'except', 'nec', 'n.e.c.', 'other', 'not', 'elsewhere', 'classified', 'in', 'on', 'to', 'by', 'from', 'a', 'an', 'its', 'own', 'account', 'mainly', 'fresh', 'new', 'used', 'general', 'line', 'specialised', 'domestic', 'commercial', 'industrial', 'unit', 'units']);
/** Words too general to name an activity on their own. */
const VAGUE = new Set(['home', 'house', 'family', 'work', 'people', 'person', 'business', 'businesses', 'market', 'markets', 'shop', 'shops', 'store', 'stores', 'stall', 'stand', 'goods', 'product', 'products', 'thing', 'things', 'stuff', 'area', 'town', 'city', 'place', 'day', 'week', 'year', 'near', 'local', 'small', 'large', 'online', 'site', 'website', 'service', 'services', 'company', 'firm', 'customer', 'customers', 'job', 'equipment', 'supplies', 'material', 'materials', 'food', 'part', 'parts', 'centre', 'center', 'office', 'building', 'land', 'water', 'power', 'road', 'roads', 'sale', 'sales', 'retail', 'wholesale', 'trade', 'supply', 'deliveries', 'delivery', 'between', 'operating', 'running', 'together', 'pay', 'paying', 'paid', 'staff', 'student', 'students', 'van', 'vans', 'ute', 'utes', 'mine', 'mines', 'farmer', 'farmers', 'port', 'coast', 'island', 'north', 'south', 'east', 'west', 'kid', 'kids', 'child', 'children', 'family', 'friend', 'friends', 'client', 'clients', 'order', 'orders', 'money', 'cash', 'card', 'cards', 'phone', 'internet', 'computer', 'tool', 'tools', 'station', 'beach', 'shed', 'sheds', 'plant', 'workshop', 'yard', 'garage', 'highway', 'country', 'region', 'suburb']);

/** Verbs that only signal what kind of work it is; nouns among the cues (fish, farm, shop) still name activities. */
const VERBS = new Set(['grow', 'grows', 'growing', 'grew', 'harvest', 'harvesting', 'raise', 'raising', 'breed', 'breeding', 'graze', 'catch',
  'make', 'makes', 'making', 'made', 'manufacture', 'manufactures', 'produce', 'produces', 'producing', 'bake', 'bakes', 'brew', 'brews', 'build', 'builds', 'craft', 'crafts', 'sew', 'sews', 'print', 'prints', 'process', 'processes', 'cook', 'cooks',
  'sell', 'sells', 'selling', 'sold', 'import', 'imports', 'importing', 'imported', 'export', 'exports', 'exporting', 'distribute', 'distributes', 'supply', 'supplying',
  'repair', 'repairs', 'repairing', 'fix', 'fixes', 'install', 'installs', 'clean', 'cleans', 'hire', 'hires', 'rent', 'rents', 'drive', 'drives', 'driving', 'deliver', 'delivers', 'operate', 'operates', 'provide', 'provides', 'offer', 'offers', 'run', 'runs', 'ship', 'ships', 'shipping', 'use', 'uses', 'using', 'manage', 'manages', 'own', 'owns', 'keep', 'keeps']);

/** True when a word is too general, or only a verb cue, to name an activity on its own. */
export function isVagueWord(w: string): boolean {
  const x = w.toLowerCase();
  return VAGUE.has(x) || SKIP.has(x) || VERBS.has(x);
}

/** Singular stem: "avocados" -> "avocado", "berries" -> "berry", "boxes" -> "box". */
export function stem(w: string): string {
  let x = w.toLowerCase().replace(/'s$/, '');
  if (x.length > 4 && x.endsWith('ies')) return `${x.slice(0, -3)}y`;
  if (x.length > 4 && /(ches|shes|sses|xes|zes)$/.test(x)) return x.slice(0, -2);
  if (x.length > 4 && x.endsWith('oes')) return x.slice(0, -2);
  if (x.length > 3 && x.endsWith('s') && !x.endsWith('ss') && !x.endsWith('us') && !x.endsWith('is')) x = x.slice(0, -1);
  return x;
}

interface Entry { cls: ClassDoc; activity: string; kind: ActivityKind | null; nouns: string[]; head: string }
const ENTRIES: Entry[] = [];
const INDEX = new Map<string, Entry[]>();
for (const cls of DOC.classes) {
  for (const activity of cls.primary_activities) {
    if (activity.split(/\s+/).length > 10) continue; // a paragraph of notes, not an activity
    const words = activity.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter(Boolean);
    let kind: ActivityKind | null = null;
    const nouns: string[] = [];
    for (const w of words) {
      const g = GENERIC.find(([re]) => re.test(w));
      if (g) { kind ??= g[1]; continue; }
      if (SKIP.has(w) || w.length < 3) continue;
      nouns.push(stem(w));
    }
    if (!kind) {
      const t = cls.title.toLowerCase();
      kind = /retail/.test(t) ? 'retail' : /wholesal/.test(t) ? 'wholesale' : /growing|farming|aquaculture|fishing|forestry|production \(|nursery/.test(t) ? 'grow' : /manufactur|processing|mining/.test(t) ? 'make' : 'service';
    }
    if (!nouns.length) continue;
    const e: Entry = { cls, activity, kind, nouns, head: nouns[0]! };
    ENTRIES.push(e);
    for (const n of new Set(nouns)) {
      const list = INDEX.get(n) ?? [];
      list.push(e);
      INDEX.set(n, list);
    }
  }
}

const CUES: Array<[RegExp, ActivityKind]> = [
  [/\b(grow|grows|growing|grew|farm|farms|farming|farmer|orchard|plant|plants|planting|harvest|harvesting|raise|raising|breed|breeding|graze|fish|fishing|catch)\b/, 'grow'],
  [/\b(make|makes|making|made|manufacture|manufactures|manufacturing|produce|produces|producing|bake|bakes|baking|brew|brews|brewing|build|builds|building|craft|crafts|sew|sews|print|prints|process|processes|processing|cook|cooks|bottle|bottles|mill|mills)\b/, 'make'],
  [/\b(sell|sells|selling|sold|shop|store|stall|stand|retail|retailer|boutique|market|markets)\b/, 'retail'],
  [/\b(import|imports|importing|imported|export|exports|exporting|wholesale|wholesaler|distribute|distributes|distributing|distributor|supply|supplies|supplying|supplier)\b/, 'wholesale'],
  [/\b(repair|repairs|repairing|fix|fixes|install|installs|clean|cleans|cleaning|hire|hires|rent|rents|drive|drives|driving|driver|deliver|delivers|operate|operates|provide|provides|offer|offers|service|services|run|runs|ship|ships|shipping|by|via|use|uses|using)\b/, 'service'],
];

export interface ActivityHit {
  word: string;
  class_code: string;
  class_title: string;
  ioig: string;
  activity: string;
  kind: ActivityKind;
  cue: ActivityKind | null;
  alternatives: Array<{ kind: ActivityKind; class_code: string; class_title: string; ioig: string; activity: string }>;
  decided: boolean;
  /** high: the word is the activity's own subject ("Fish retailing"); low: it only appears in it ("Beef cattle farming"). */
  confidence: 'high' | 'low';
}

/**
 * Match one word (or two-word phrase) of the person's text against the published activities.
 * context is the words around it; its cues choose between growing, making, selling and services.
 */
/** Stems of a class's title, for reading the rest of the person's sentence against. */
const titleStems = (e: Entry): Set<string> => new Set(e.cls.title.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter((w) => w.length >= 4 && !SKIP.has(w)).map(stem));

/**
 * How many other words of the person's sentence the class names ("plumbing" in "a plumbing business
 * that buys pipes" names "Plumbing Goods Wholesaling", not "Cigarette and Tobacco Product Manufacturing").
 */
function overlap(e: Entry, others: string[]): number {
  if (!others.length) return 0;
  const t = titleStems(e);
  let n = 0;
  for (const o of others) if (t.has(o)) n++;
  return n;
}

/**
 * bought: the phrase is something the person buys in ("buy flour from a mill"), so the class that makes
 * or grows it is meant, not one that sells it or a machine that handles it.
 */
export function matchActivity(phrase: string, context: string, sentence: string[] = [], bought = false): ActivityHit | null {
  const parts = phrase.toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts.length || parts.some((p) => SKIP.has(p))) return null;
  const isCue = (p: string): boolean => VERBS.has(p);
  // a single word must name something; a two-word phrase may include one general word ("car wash")
  if (parts.length === 1 ? (VAGUE.has(parts[0]!) || isCue(parts[0]!)) : parts.every((p) => VAGUE.has(p) || isCue(p))) return null;
  let stems = parts.map(stem);
  let extraCue = '';
  // a compound such as "racehorses" or "bookshop": use the part the activities name, read the rest as context
  if (stems.length === 1 && !INDEX.has(stems[0]!)) {
    const w = stems[0]!;
    for (let k = 3; k <= w.length - 3; k++) {
      const left = w.slice(0, k); const right = stem(w.slice(k));
      if (INDEX.has(right) && !VAGUE.has(right)) { stems = [right]; extraCue = left; break; }
      if (INDEX.has(left) && (VAGUE.has(right) || isCue(right))) { stems = [left]; extraCue = right; break; }
    }
  }
  if (stems.some((s) => s.length < 3)) return null;
  const all = (INDEX.get(stems[0]!) ?? []).filter((e) => stems.every((s) => e.nouns.includes(s)));
  const strict = all.filter((e) => stems.length > 1 ? e.nouns.join(' ').includes(stems.join(' ')) : e.head === stems[0] || e.nouns.length === 1);
  // fall back to activities that mention the word anywhere ("cattle" in "Beef cattle farming")
  // a bought good is meant as the good itself, so every activity that makes or grows it counts
  // ("Wheaten flour manufacturing" for flour, not only activities that start with the word)
  const goodsPool = bought && stems.length === 1 ? all.filter((e) => (e.kind === 'make' || e.kind === 'grow') && e.nouns.length <= 4) : [];
  const pool = goodsPool.length ? goodsPool : strict.length ? strict : stems.length === 1 ? all.filter((e) => e.nouns.length <= 3) : [];
  if (!pool.length) return null;
  context = `${context} ${extraCue}`;
  const cues = CUES.filter(([re]) => re.test(context)).map(([, k]) => k);
  const others = [...new Set(sentence.map((w) => w.toLowerCase()).filter((w) => w.length >= 4 && !isVagueWord(w)).map(stem))].filter((w) => !stems.includes(w));
  const fit = new Map<Entry, number>(pool.map((e) => [e, overlap(e, others)]));
  // how many of a class's published activities name the word: "cable" is five activities of Electric
  // Cable and Wire Manufacturing and one of Rope, Cordage and Twine, so the first is its everyday sense
  const perClass = new Map<string, number>();
  for (const e of pool) perClass.set(e.cls.code, (perClass.get(e.cls.code) ?? 0) + 1);
  const weight = (e: Entry): number => perClass.get(e.cls.code)!;
  const byKind = new Map<ActivityKind, Entry>();
  for (const e of pool) {
    const k = e.kind ?? 'service';
    const cur = byKind.get(k);
    const fe = fit.get(e)!; const fc = cur ? fit.get(cur)! : -1;
    const we = weight(e); const wc = cur ? weight(cur) : -1;
    const better = !cur || fe > fc || (fe === fc && (we > wc || (we === wc && ((e.head === stems[0] && cur.head !== stems[0]) || (e.nouns.length < cur.nouns.length && (e.head === stems[0]) === (cur.head === stems[0]))))));
    if (better) byKind.set(k, e);
  }
  const kinds = [...byKind.keys()];
  const order: ActivityKind[] = ['grow', 'make', 'retail', 'wholesale', 'service'];
  const kindFit = (k: ActivityKind): number => fit.get(byKind.get(k)!)!;
  // the rest of the sentence names one kind's class and no other: that kind, unless a cue says otherwise
  const best = Math.max(...kinds.map(kindFit));
  const fitted = best > 0 && kinds.filter((k) => kindFit(k) === best).length === 1 ? kinds.find((k) => kindFit(k) === best)! : null;
  const cuedKinds = [...new Set(cues.filter((c) => byKind.has(c)))].sort((a, b) => kindFit(b) - kindFit(a));
  const cued = cuedKinds[0] ?? null;
  const goods = bought ? (['make', 'grow'] as ActivityKind[]).filter((k) => byKind.has(k)).sort((a, b) => kindFit(b) - kindFit(a))[0] ?? null : null;
  const pick = goods ?? (fitted && (!cuedKinds.length || cuedKinds.includes(fitted)) ? fitted : null) ?? cued ?? (kinds.length === 1 ? kinds[0]! : null) ?? fitted ?? order.find((k) => byKind.has(k))!;
  const chosen = byKind.get(pick)!;
  return {
    word: phrase,
    class_code: chosen.cls.code,
    class_title: chosen.cls.title,
    ioig: chosen.cls.ioigs[0]!,
    activity: chosen.activity,
    kind: pick,
    cue: cued,
    alternatives: order.filter((k) => k !== pick && byKind.has(k)).map((k) => {
      const e = byKind.get(k)!;
      return { kind: k, class_code: e.cls.code, class_title: e.cls.title, ioig: e.cls.ioigs[0]!, activity: e.activity };
    }),
    decided: goods !== null || cuedKinds.length === 1 || kinds.length === 1 || (fitted !== null && pick === fitted),
    confidence: strict.length ? 'high' : 'low',
  };
}
