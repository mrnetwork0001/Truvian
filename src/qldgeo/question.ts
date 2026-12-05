/**
 * Reading a RESEARCH_QUERY question about a Queensland gold working: the
 * working's name, the GSQ site number if given, the place it is near, and
 * whether the question is in this miner's scope at all. Pure functions, no
 * network.
 *
 * Gold Rush (another Season II team's app) asks every specialist the same
 * fixed question, built by its questionFor():
 *   "Tell me about the Mountain Maid gold mine (site 42091) near Mungana,
 *    Queensland: who owned it, how much gold it produced, and when and why it
 *    closed."
 * That form is matched exactly first; free-form questions ("GSQ reports for
 * the Palmer River goldfield", "exploration around Croydon") fall back to the
 * general patterns below.
 */

export interface ParsedQuestion {
  /** The working, goldfield or place named, upper case as GSQ writes names, or null. */
  name: string | null;
  /** A GSQ mineral occurrence (MINOCC) site number, when the question gives one. */
  siteNo: number | null;
  /** The map sheet or town the working is said to be near, upper case, or null. */
  near: string | null;
  inScope: boolean;
  /** Why the question is out of scope, when it is. */
  reason: string | null;
}

const GOLD_RUSH = /tell me about the (.+?) gold mine(?: \(site (\d{1,7})\))?(?: near (.+?))?, queensland\b/i;
const SITE = /\b(?:gsq |minocc )?site(?: no\.?| number| #)?\s*#?\s*(\d{3,7})\b/i;
const NEAR = /\bnear (?:the )?([A-Za-z][A-Za-z'’ -]{1,40}?)(?=\s*(?:,|\?|\.|;|:|$|\bqueensland\b|\bqld\b|\bin\b))/i;

// Words that say the question is about mining or geology.
const MINING = /\b(gold|golden|goldfields?|gold ?field|mines?|mining|miners?|lodes?|reefs?|ores?|orebod\w*|mineral\w*|geolog\w*|geoscien\w*|exploration|explor\w+|prospects?|prospecting|deposits?|tenements?|tenure|epms?|epm \d+|mdls?|mls?|drill\w*|assays?|alluvial|copper|tin|silver|tungsten|antimony|bismuth|molybdenum|workings?|shafts?|tailings|batter(y|ies)|crushing|stampers?|diggings?|qdex|gsq|company reports?|cr ?\d{3,6})\b/i;
// Crypto "mining" is not this miner's subject (the same exclusion Gold Rush applies to miners).
const CRYPTO = /\b(bitcoin|btc|crypto\w*|hash ?rate|hashprice|tokens?|ethereum|blockchain|defi|nfts?|asic miners?)\b/i;
const QUEENSLAND = /\b(queensland|qld|gsq)\b/i;
const ELSEWHERE = /\b(western australia|victoria|victorian|new south wales|nsw|northern territory|south australia|tasmania|new zealand|kalgoorlie|ballarat|bendigo|klondike|yukon|california|nevada|alaska|witwatersrand|south africa|ghana|peru|canada|brazil|indonesia|papua new guinea|china|russia)\b/i;

// Capitalised words that are not a working's name.
const NOT_A_NAME = new Set([
  'TELL', 'ME', 'ABOUT', 'WHAT', 'WHICH', 'WHO', 'WHEN', 'WHERE', 'WHY', 'HOW', 'LIST', 'SHOW', 'FIND', 'GIVE', 'ARE', 'IS', 'WAS', 'WERE',
  'THE', 'A', 'AN', 'ANY', 'ALL', 'DO', 'DOES', 'DID', 'CAN', 'PLEASE', 'I', 'WE', 'YOU', 'THERE', 'THIS', 'THAT',
  'QUEENSLAND', 'QLD', 'GSQ', 'GEOLOGICAL', 'SURVEY', 'OF', 'OPEN', 'DATA', 'PORTAL', 'AUSTRALIA', 'AUSTRALIAN',
  'GOLD', 'MINE', 'MINES', 'MINING', 'REPORT', 'REPORTS', 'COMPANY', 'EXPLORATION', 'GEOLOGY', 'CR', 'EPM', 'ML', 'MINOCC', 'SITE',
]);

const FEATURE = String.raw`(?:gold\s+)?(?:mines?|goldfields?|gold ?field|lodes?|reefs?|workings?|deposits?|district|mining (?:field|district|area)|field|area|project|prospects?|battery|shaft|diggings)`;
const NAME_BEFORE_FEATURE = new RegExp(String.raw`\b(?:about|for|on|at|of|around|regarding|covering|near|in|from|the)\s+(?:the\s+)?([A-Za-z][A-Za-z0-9'’.&-]*(?:\s+[A-Za-z0-9][A-Za-z0-9'’.&-]*){0,4}?)\s+${FEATURE}\b`, 'i');
const NAME_AFTER_PREP = /\b(?:about|for|on|at|around|regarding|covering|near|in|from)\s+(?:the\s+)?((?:Mt\.?|Mount|[A-Z][A-Za-z'’&-]*)(?:\s+(?:[A-Z][A-Za-z'’&-]*|No\.?\s*\d+|\d+))*)/;
const CAPITALISED = /\b((?:Mt\.?|Mount|[A-Z][A-Za-z'’&-]+)(?:\s+(?:[A-Z][A-Za-z'’&-]+|No\.?\s*\d+))*)/g;

/** Upper case, as GSQ writes names; MT. becomes MOUNT is left alone (both spellings are searched later). */
export function cleanName(raw: string): string | null {
  let s = raw.replace(/[’]/g, "'").replace(/["“”()[\]{}]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
  s = s.replace(/^(?:THE|A|AN)\s+/, '').replace(/\s+(?:GOLD|QUEENSLAND|QLD|GOLD MINE|MINE|MINES|GOLDFIELD|GOLDFIELDS)$/g, '');
  s = s.replace(/[.,;:?!]+$/, '').trim();
  const words = s.split(' ').filter(Boolean);
  if (!words.length || words.every((w) => NOT_A_NAME.has(w.replace(/[^A-Z]/g, '')))) return null;
  return s.length >= 3 && s.length <= 60 ? s : null;
}

export function parseQuestion(question: string): ParsedQuestion {
  const q = question.replace(/\s+/g, ' ').trim();
  const out: ParsedQuestion = { name: null, siteNo: null, near: null, inScope: true, reason: null };

  const gr = GOLD_RUSH.exec(q);
  if (gr) {
    out.name = cleanName(gr[1] ?? '');
    out.siteNo = gr[2] ? Number(gr[2]) : null;
    out.near = gr[3] ? cleanName(gr[3]) : null;
    return out; // Gold Rush's own question is in scope by construction
  }

  if (CRYPTO.test(q)) return { ...out, inScope: false, reason: 'it is about cryptocurrency, not Queensland geology or mining' };
  if (ELSEWHERE.test(q) && !QUEENSLAND.test(q)) return { ...out, inScope: false, reason: 'it is about a place outside Queensland' };

  const site = SITE.exec(q);
  if (site) out.siteNo = Number(site[1]);
  const near = NEAR.exec(q);
  if (near) out.near = cleanName(near[1] ?? '');

  if (!MINING.test(q) && out.siteNo === null) {
    return { ...out, inScope: false, reason: 'it is not about Queensland geology, mining or a gold working' };
  }

  const before = NAME_BEFORE_FEATURE.exec(q);
  let name = before ? cleanName(before[1] ?? '') : null;
  if (!name) {
    const after = NAME_AFTER_PREP.exec(q);
    name = after ? cleanName(after[1] ?? '') : null;
  }
  if (!name) {
    for (const m of q.matchAll(CAPITALISED)) {
      const c = cleanName(m[1] ?? '');
      if (c) { name = c; break; }
    }
  }
  // "near X" alone ("gold reports near Croydon") names the place to search.
  if (!name && out.near) name = out.near;
  out.name = name;
  return out;
}

/** "MOUNTAIN MAID" -> "Mountain Maid"; keeps "No. 2" and Roman numerals readable. */
export function titled(s: string): string {
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(Ii|Iii|Iv)\b/g, (m) => m.toUpperCase());
}
