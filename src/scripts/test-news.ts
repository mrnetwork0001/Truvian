/**
 * Tests for the news miners (src/live/news.ts): NEWS_SEARCH_GENERAL and
 * NEWS_HEADLINES_GENERAL.
 *
 *   npx tsx src/scripts/test-news.ts          offline: parsing, wording, merging, widening, errors (fetch is stubbed)
 *   LIVE=1 npx tsx src/scripts/test-news.ts   also the five live example queries against the real feeds
 */
import assert from 'node:assert/strict';
import {
  attribution, canonicalOutlet, clampBrief, decodeEntities, formatDay, hostToPublisher, isAustralianQuery, isTechQuery, mergeItems,
  newsHeadlines, newsSearch, normalizeTitle, parseRegion, parseRssItems, pickCited, queryTerms, relevanceScore, resetNewsCache, stripPublisherSuffix,
  type NewsItem, type RawItem,
} from '../live/news.js';
import { LiveInputError, LiveUpstreamError } from '../live/common.js';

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

// ------------------------------------------------------------------ fixtures

const NOW = Date.parse('2026-12-23T08:00:00Z');

function rss(items: string[], title = 'Fixture feed'): string {
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${title}</title>${items.join('')}</channel></rss>`;
}
function gItem(title: string, source: string, pub: string, id: string): string {
  const href = `https://news.google.com/rss/articles/${id}?oc=5`;
  return `<item><title>${title}</title><link>${href}</link><pubDate>${pub}</pubDate><description>&lt;a href="${href}"&gt;${title}&lt;/a&gt;</description><source url="https://example.org">${source}</source></item>`;
}
function bItem(title: string, target: string, source: string, pub: string, direct = false): string {
  const link = direct ? target : `http://www.bing.com/news/apiclick.aspx?ref=FexRss&url=${encodeURIComponent(target)}&c=1`;
  return `<item><title>${title}</title><link>${link.replace(/&/g, '&amp;')}</link><description>Summary of ${title}.</description><pubDate>${pub}</pubDate><News:Source>${source}</News:Source></item>`;
}
function pItem(title: string, link: string, pub: string, desc: string): string {
  return `<item><title>${title}</title><link>${link}</link><description><![CDATA[${desc}]]></description><pubDate>${pub}</pubDate></item>`;
}

const GOOGLE_WOOL = rss([
  gItem('Woolworths cyber attack: shelves empty - The Guardian', 'The Guardian', 'Tue, 22 Dec 2026 10:00:00 GMT', 'dup'),
  gItem('Woolworths offers rewards boost after cyber attack - 7NEWS', '7NEWS', 'Wed, 23 Dec 2026 06:00:00 GMT', 'seven'),
  gItem('Coles sales boost amid Woolworths cyber attack - ABC News &amp; Headlines – Australian Broadcasting Corporation', 'ABC News & Headlines – Australian Broadcasting Corporation', 'Wed, 23 Dec 2026 04:00:00 GMT', 'abc'),
  gItem('Woolworths cyber attack one month on - SBS', 'SBS', 'Fri, 20 Nov 2026 09:00:00 GMT', 'old'),
]);
const BING_WOOL = rss([
  bItem('Woolworths shelves bare after major cyber attack', 'https://tickernews.co/woolworths-shelves-bare/', 'Ticker News', 'Tue, 22 Dec 2026 02:00:00 GMT'),
  // Same headline as the Google item: the direct URL must win the de-duplication.
  bItem('Woolworths cyber attack: shelves empty', 'https://www.theguardian.com/au/woolworths-cyber-attack', 'The Guardian', 'Tue, 22 Dec 2026 11:00:00 GMT'),
  bItem('Old Woolworths story', 'https://example.com/old', 'Example News', 'Mon, 01 Dec 2026 00:00:00 GMT', true),
]);
const ABC_TOP = rss([
  pItem('Coles trumpets sales boost as losses mount for Woolworths', 'https://www.abc.net.au/news/2026-12-23/coles-sales-boost/107527820', 'Wed, 23 Dec 2026 04:43:13 +0000', 'Supermarket giant Coles says its sales have risen since the cyber-attack on Woolworths.'),
  pItem('Unrelated weather story', 'https://www.abc.net.au/news/2026-12-23/weather/1', 'Wed, 23 Dec 2026 03:00:00 +0000', 'Fine and sunny.'),
], 'Top Stories');
const ABC_JUST_IN = rss([
  pItem('Unrelated sport story', 'https://www.abc.net.au/news/2026-12-23/sport/2', 'Wed, 23 Dec 2026 05:00:00 +0000', 'Cricket.'),
], 'Just In');
const GUARDIAN = rss([
  pItem('Woolworths data breach: what we know', 'https://www.theguardian.com/au/woolworths-what-we-know', 'Wed, 23 Dec 2026 03:00:00 GMT', 'What the Woolworths cyber attack means for customers.'),
  pItem('Unrelated opinion piece', 'https://www.theguardian.com/au/opinion', 'Wed, 23 Dec 2026 01:00:00 GMT', 'A column about television.'),
]);
const HN = JSON.stringify({
  hits: [
    { objectID: '1', title: 'Woolworths cyber breach exposes data of 14M customers', url: 'https://www.news.com.au/technology/woolworths-breach', created_at: '2026-12-23T05:00:00Z' },
    { objectID: '2', title: 'Ask HN: Woolworths cyber attack coverage?', url: null, created_at: '2026-12-22T20:00:00Z' },
    { objectID: '3', title: 'Unrelated Rust story', url: 'https://blog.rust-lang.org/post', created_at: '2026-12-23T01:00:00Z' },
  ],
});
const GOOGLE_OLD = rss([
  gItem('Rare exampletopic update - The Guardian', 'The Guardian', 'Thu, 03 Dec 2026 10:00:00 GMT', 'rare1'),
]);
const GOOGLE_TOP_AU = rss([
  gItem('Emergency services hope for a miracle - ABC News & Headlines – Australian Broadcasting Corporation', 'ABC News & Headlines – Australian Broadcasting Corporation', 'Wed, 23 Dec 2026 07:00:00 GMT', 'top1'),
  gItem('Rates decision looms for homeowners - The Age', 'The Age', 'Wed, 23 Dec 2026 06:30:00 GMT', 'top2'),
  gItem('Bushfire warning issued - 9News', '9News', 'Wed, 23 Dec 2026 05:00:00 GMT', 'top3'),
  gItem('Yesterday evening story - SBS', 'SBS', 'Mon, 21 Dec 2026 05:00:00 GMT', 'top4'),
], 'Top stories - Google News');

const realFetch = globalThis.fetch;
let fetchLog: string[] = [];

/** Stub fetch by URL so the handlers can be tested end to end without the network. */
function stubFetch(): void {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    fetchLog.push(url);
    const reply = (status: number, body: string) => ({ ok: status >= 200 && status < 300, status, text: async () => body }) as unknown as Response;
    const q = (() => { try { return new URL(url).searchParams.get('q') ?? ''; } catch { return ''; } })();
    if (q.includes('allfail')) return reply(503, 'unavailable');
    if (q.includes('zznothing')) {
      if (/news\.google\.com\/rss\/search/.test(url) || /bing\.com/.test(url)) return reply(200, rss([], 'empty'));
      if (/abc\.net\.au/.test(url)) return reply(200, rss([], 'empty'));
      if (/theguardian\.com/.test(url)) return reply(200, rss([], 'empty'));
      if (/hn\.algolia\.com/.test(url)) return reply(200, JSON.stringify({ hits: [] }));
    }
    if (q.includes('rare')) {
      if (/news\.google\.com\/rss\/search/.test(url)) return reply(200, GOOGLE_OLD);
      if (/bing\.com/.test(url)) return reply(200, rss([], 'empty'));
      if (/abc\.net\.au|theguardian\.com/.test(url)) return reply(200, rss([], 'empty'));
    }
    if (q.toLowerCase().includes('zephyr')) {
      // 30 newer generic items, then one older item naming the queried entity.
      if (/news\.google\.com\/rss\/search/.test(url)) {
        const generic = Array.from({ length: 30 }, (_, i) => gItem(`Generic data breach story number ${i}`, `Outlet ${i}`, 'Wed, 23 Dec 2026 06:00:00 GMT', `g${i}`));
        return reply(200, rss([...generic, gItem('Zephyr Corp data breach exposed records - Zephyr Daily', 'Zephyr Daily', 'Mon, 21 Dec 2026 06:00:00 GMT', 'z')]));
      }
      if (/bing\.com/.test(url)) return reply(200, rss([], 'empty'));
      if (/abc\.net\.au|theguardian\.com/.test(url)) return reply(200, rss([], 'empty'));
    }
    if (/news\.google\.com\/rss\/search/.test(url)) return reply(200, GOOGLE_WOOL);
    if (/news\.google\.com\/rss\?/.test(url)) return reply(200, GOOGLE_TOP_AU);
    if (/bing\.com\/news\/search/.test(url)) return reply(200, BING_WOOL);
    if (/abc\.net\.au\/news\/feed\/45910/.test(url)) return reply(200, ABC_TOP);
    if (/abc\.net\.au\/news\/feed\/51120/.test(url)) return reply(200, ABC_JUST_IN);
    if (/theguardian\.com\/au\/rss/.test(url)) return reply(200, GUARDIAN);
    if (/hn\.algolia\.com/.test(url)) return reply(200, HN);
    return reply(404, 'not found');
  }) as typeof fetch;
}

// ---------------------------------------------------------------- parsing

await test('Australian query detection', () => {
  for (const q of ['Woolworths cyber attack', 'Australia Post data breach', 'Qantas outage', 'NSW health breach', 'Qld cyber attack', 'Home Affairs cyber incident', 'Bunnings supplier attack', 'Telstra outage', 'Medibank class action', 'Wesfarmers update']) {
    assert.equal(isAustralianQuery(q), true, q);
  }
  for (const q of ['UK inflation', 'Bitcoin price', 'Samsung recall', 'Samsung earnings', 'Norway election', 'Peru earthquake', 'European energy prices']) {
    assert.equal(isAustralianQuery(q), false, q);
  }
  assert.equal(isTechQuery('Australia cyber security'), true);
  assert.equal(isTechQuery('Samsung earnings'), true);
  assert.equal(isTechQuery('UK inflation'), false);
  assert.equal(isTechQuery('Peru earthquake'), false);
});

await test('region detection', () => {
  assert.equal(parseRegion('Australia')?.code, 'AU');
  assert.equal(parseRegion('australia news')?.code, 'AU');
  assert.equal(parseRegion('United Kingdom')?.code, 'GB');
  assert.equal(parseRegion('uk')?.code, 'GB');
  assert.equal(parseRegion('New Zealand')?.code, 'NZ');
  assert.equal(parseRegion('US')?.code, 'US');
  assert.equal(parseRegion('U.S.')?.code, 'US');
  assert.equal(parseRegion('U.S.A.')?.code, 'US');
  assert.equal(parseRegion('U.K.')?.code, 'GB');
  assert.equal(parseRegion('Australia cyber security'), null);
  assert.equal(parseRegion('Woolworths'), null);
});

await test('entities and titles', () => {
  assert.equal(decodeEntities('Coles &amp; Woolies &#39;hack&#x27; &nbsp; &rsquo; &mdash; &unknown;'), 'Coles & Woolies \'hack\'   ’ — &unknown;');
  assert.equal(stripPublisherSuffix('Coles sales boost amid Woolworths cyber attack - ABC News & Headlines – Australian Broadcasting Corporation', 'ABC News & Headlines – Australian Broadcasting Corporation'), 'Coles sales boost amid Woolworths cyber attack');
  assert.equal(stripPublisherSuffix('Grim update on stolen Woolies data - News.com.au', 'News.com.au'), 'Grim update on stolen Woolies data');
  assert.equal(stripPublisherSuffix('A headline with a dash - not a publisher', 'The Guardian'), 'A headline with a dash - not a publisher');
  assert.equal(normalizeTitle('Coles’ $360m boost: Woolworths’ & Co.'), normalizeTitle("Coles' $360m boost: Woolworths' and Co"));
  assert.notEqual(normalizeTitle('Coles sales boost'), normalizeTitle('Coles sales boom'));
});

await test('RSS parsing', () => {
  const items = parseRssItems(BING_WOOL);
  assert.equal(items.length, 3);
  assert.equal(items[0]!.newsSource, 'Ticker News');
  assert.ok(items[0]!.link.includes('apiclick.aspx'));
  const g = parseRssItems(GOOGLE_WOOL);
  assert.equal(g.length, 4);
  assert.equal(g[1]!.source, '7NEWS');
  assert.ok(g[1]!.description && g[1]!.description.includes('Woolworths offers rewards boost'));
  const p = parseRssItems(ABC_TOP);
  assert.equal(p.length, 2);
  assert.ok(p[0]!.description!.startsWith('Supermarket giant Coles'));
  assert.equal(parseRssItems('<rss><channel></channel></rss>').length, 0);
});

await test('publisher names', () => {
  assert.equal(canonicalOutlet('ABC News & Headlines – Australian Broadcasting Corporation'), 'ABC News');
  assert.equal(canonicalOutlet('ABC (Australian Broadcasting Corporation) on MSN'), 'ABC News');
  assert.equal(canonicalOutlet('SBS'), 'SBS News');
  assert.equal(canonicalOutlet('The Motley Fool on MSN'), 'The Motley Fool');
  assert.equal(canonicalOutlet('news.com.au'), 'news.com.au');
  assert.equal(canonicalOutlet('Some Local Paper'), 'Some Local Paper');
  assert.equal(canonicalOutlet(null, 'https://www.abc.net.au/news/1'), 'ABC News');
  assert.equal(hostToPublisher('https://www.abc.net.au/news/2026-12-23/x'), 'ABC News');
  assert.equal(hostToPublisher('https://au.finance.yahoo.com/news/x'), 'Yahoo Finance');
  assert.equal(hostToPublisher('https://tickernews.co/story'), 'Ticker News');
  assert.equal(hostToPublisher('https://www.example.com.au/story'), 'example.com.au');
  assert.equal(canonicalOutlet('SMH.com.au'), 'The Sydney Morning Herald', 'a domain-form source name maps to the same outlet as its plain name');
  assert.equal(canonicalOutlet('Bloomberg.com'), 'Bloomberg');
  assert.equal(canonicalOutlet('GOLF.com.au'), 'GOLF.com.au', 'an unlisted domain-form name is kept as given');
});

// ----------------------------------------------------------------- wording

await test('wording helpers', () => {
  assert.equal(formatDay(Date.parse('2026-12-22T23:59:00Z')), '22 Dec 2026');
  assert.equal(formatDay(Date.parse('2026-12-23T00:00:00Z')), '23 Dec 2026');
  assert.equal(attribution('ABC News', '2026-12-22T04:00:00Z', 'ASIC goes offline over Christmas.'), 'ABC News reported on 22 Dec 2026 that ASIC goes offline over Christmas');
  assert.equal(attribution('Invezz', '2026-12-22T04:00:00Z', 'Is Samsung a buy?'), 'Invezz published on 22 Dec 2026 the headline "Is Samsung a buy?"');
  assert.ok(clampBrief('a'.repeat(120)).length <= 80);
  assert.equal(clampBrief('Short sentence.'), 'Short sentence');
  assert.equal(clampBrief('  spaced   out. '), 'spaced out');
  for (const s of ['"Woolworths cyber attack": 102 items, 48 outlets (past 7 days)', 'Top: ' + 'x'.repeat(100), 'No coverage of "x" in past 30 days']) {
    assert.ok(clampBrief(s).length <= 80, s);
  }
});

await test('relevance and citation order', () => {
  const mk = (title: string, publisher: string, iso: string, url: string): NewsItem => ({ title, url, publisher, published_at: iso, link_type: 'direct', feed: 'x', snippet: null });
  const items: NewsItem[] = [
    mk('Australian Petbarn customers sent warning after data breach', '7NEWS', '2026-12-23T04:51:00Z', 'https://a/1'),
    mk('Australia Post Details Major Cyber Breach Impacting 5.3 Million Customers', 'Sydney Times', '2026-12-22T11:31:00Z', 'https://a/2'),
    mk('Australia Post data breach: what we know', 'SBS News', '2026-12-22T09:00:00Z', 'https://a/3'),
    mk('Unrelated story about coffee', 'The Guardian', '2026-12-23T07:00:00Z', 'https://a/4'),
  ];
  const terms = queryTerms('Australia Post data breach');
  assert.deepEqual([...terms].sort(), ['australia', 'breach', 'data', 'post']);
  assert.deepEqual(terms, ['australia', 'post', 'data', 'breach'], 'query order is kept');
  assert.ok(relevanceScore(items[1]!, terms, 'australia post data breach') > relevanceScore(items[0]!, terms, 'australia post data breach'));
  const cited = pickCited(items, terms, 5);
  assert.equal(cited[0]!.item.publisher, 'SBS News', 'the whole query phrase outranks loose matches');
  assert.equal(cited[1]!.item.publisher, 'Sydney Times', 'the "australia post" pair outranks loose matches');
  assert.ok(!cited.some((c) => c.item.publisher === 'The Guardian'), 'an item sharing no word with the query is not cited');
  const distinct = pickCited([...items, mk('Australia Post data breach latest', 'SBS News', '2026-12-22T10:00:00Z', 'https://a/5')], terms, 5);
  assert.equal(distinct.filter((c) => c.item.publisher === 'SBS News').length, 2, 'one per outlet first, then fill');
  const none = pickCited([mk('Nothing matches here', 'A', '2026-12-23T00:00:00Z', 'https://b/1'), mk('Nor here', 'B', '2026-12-23T01:00:00Z', 'https://b/2')], ['zzz'], 5);
  assert.equal(none.length, 2, 'when no item matches, the newest items are still cited');
  assert.equal(queryTerms('the latest news of the').length, 0);
  // A headline naming the queried entity outranks a newer generic "data breach" story.
  const med = [
    mk('Australia’s Growing Data Breach Risks Raise Questions', 'Tech Business News', '2026-12-21T11:00:00Z', 'https://m/1'),
    mk('Medibank breach: what the data shows', 'Kalkine', '2026-12-17T08:00:00Z', 'https://m/2'),
    mk('Was USPS hacked? The Postal Service confirms a cyber incident after it stole databases', 'Nacionale', '2026-12-22T02:00:00Z', 'https://m/3'),
  ];
  const mt = queryTerms('Medibank data breach');
  assert.ok(relevanceScore(med[1]!, mt, mt.join(' ')) > relevanceScore(med[0]!, mt, mt.join(' ')), 'the headline naming the entity outranks the generic pair');
  assert.equal(pickCited(med, mt, 5)[0]!.item.publisher, 'Kalkine');
  assert.equal(relevanceScore(med[2]!, mt, mt.join(' ')), 0, 'short query words match whole words only: post is not postal, data is not databases');
});

await test('merge, de-duplicate, order', () => {
  const r = (title: string, url: string, ms: number, link_type: 'direct' | 'google_news_redirect', feed: string, priority: number): RawItem => ({
    title, url, publisher: 'P', publishedMs: ms, link_type, feed, priority, snippet: null,
  });
  const raw = [
    r('Woolworths cyber attack: shelves empty', 'https://news.google.com/rss/articles/x', NOW - 3 * 3600_000, 'google_news_redirect', 'Google News RSS', 1),
    r('Woolworths cyber attack: shelves empty', 'https://www.theguardian.com/au/x', NOW - 4 * 3600_000, 'direct', 'Bing News RSS', 2),
    r('Another story', 'https://example.com/a', NOW - 1 * 3600_000, 'direct', 'ABC News RSS (Top Stories)', 3),
    r('Too old', 'https://example.com/old', NOW - 8 * 86_400_000, 'direct', 'ABC News RSS (Top Stories)', 3),
    r('Too new', 'https://example.com/future', NOW + 2 * 3600_000, 'direct', 'ABC News RSS (Top Stories)', 3),
  ];
  const m = mergeItems(raw, NOW - 7 * 86_400_000, NOW + 3600_000);
  assert.equal(m.length, 2);
  assert.equal(m[0]!.title, 'Another story');
  assert.equal(m[1]!.url, 'https://www.theguardian.com/au/x', 'the direct URL wins over the Google redirect');
  assert.equal(m[1]!.publishedMs, NOW - 4 * 3600_000);
  const tie = mergeItems([r('Same time', 'https://b/x', NOW - 1000, 'direct', 'A', 2), r('same time!', 'https://a/x', NOW - 1000, 'direct', 'B', 2)], 0, NOW + 1);
  assert.equal(tie.length, 1);
  assert.equal(tie[0]!.url, 'https://a/x');
});

// ---------------------------------------------------------- end to end, stubbed

stubFetch();
const realNow = Date.now;
Date.now = () => NOW;

await test('input validation', async () => {
  await assert.rejects(() => newsSearch({}), LiveInputError);
  await assert.rejects(() => newsSearch({ query: '   ' }), LiveInputError);
  await assert.rejects(() => newsSearch({ query: 'x'.repeat(201) }), LiveInputError);
  await assert.rejects(() => newsSearch({ query: '!!!' }), LiveInputError);
  await assert.rejects(() => newsSearch({ query: 'bad\nquery' }), LiveInputError);
  await assert.rejects(() => newsHeadlines({}), LiveInputError);
  await assert.rejects(() => newsHeadlines({ topic: 'x'.repeat(121) }), LiveInputError);
  await assert.rejects(() => newsHeadlines({ topic: '...' }), LiveInputError);
  assert.equal((await newsSearch({ query: 'a'.repeat(200) + 'x'.repeat(0) })).query.length, 200);
});

await test('search: Woolworths cyber attack (stubbed feeds)', async () => {
  fetchLog = [];
  const d = await newsSearch({ query: 'Woolworths cyber attack' });
  assert.equal(Object.keys(d)[0], 'answer');
  assert.equal(Object.keys(d)[1], 'brief');
  assert.ok(d.answer.startsWith('Latest coverage on "Woolworths cyber attack" (past 7 days): '));
  assert.ok(d.answer.includes('ABC News reported on 23 Dec 2026 that Coles sales boost amid Woolworths cyber attack'));
  assert.ok(d.answer.includes('7NEWS reported on 23 Dec 2026 that Woolworths offers rewards boost after cyber attack'), d.answer);
  assert.ok(d.answer.includes('These are headlines as published by each outlet, not claims verified by this service.'));
  assert.ok(d.brief.length <= 80);
  assert.equal(d.window, 'past 7 days');
  assert.equal(d.window_widened, false);
  assert.equal(d.locale, 'en-AU');
  assert.equal(d.query, 'Woolworths cyber attack');
  assert.ok(d.result_count >= 1 && d.result_count <= 5);
  assert.equal(d.sources.length, d.cited.length);
  assert.equal(new Set(d.cited.map((c) => c.publisher)).size, d.result_count);
  assert.ok(d.sources.every((u) => u.startsWith('https://')));
  // The Guardian duplicate kept its direct URL and its publisher, and appears once.
  const guardian = d.items.filter((i) => normalizeTitle(i.title) === normalizeTitle('Woolworths cyber attack: shelves empty'));
  assert.equal(guardian.length, 1);
  assert.equal(guardian[0]!.link_type, 'direct');
  assert.equal(guardian[0]!.publisher, 'The Guardian');
  assert.deepEqual(d.cited.slice(0, 3).map((c) => c.publisher), ['ABC News', 'Hacker News', 'The Guardian'], 'headlines containing the whole query phrase rank first, newest first');
  assert.equal(d.cited[0]!.title, 'Coles sales boost amid Woolworths cyber attack');
  // Items newest first; only in-window items; the 20 Nov item is outside 7 days.
  const times = d.items.map((i) => Date.parse(i.published_at));
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
  assert.ok(d.items.every((i) => i.published_at >= d.window_start && i.published_at <= d.window_end));
  assert.ok(!d.items.some((i) => i.title.includes('one month on')));
  assert.ok(d.items.some((i) => i.feed === 'Hacker News (Algolia)'));
  assert.ok(d.items.some((i) => i.feed === 'ABC News RSS (Top Stories)' && i.title === 'Coles trumpets sales boost as losses mount for Woolworths'));
  // Every feed was consulted for an Australian, technology query; none was skipped silently.
  const names = d.source_checks.map((c) => c.name);
  for (const n of ['Google News RSS', 'Bing News RSS', 'ABC News RSS (Top Stories)', 'ABC News RSS (Just In)', 'Guardian Australia RSS', 'Hacker News (Algolia)']) assert.ok(names.includes(n), n);
  assert.ok(d.source_checks.every((c) => c.status === 'ok' && c.url.startsWith('https://')));
  assert.ok(fetchLog.some((u) => u.includes('hl=en-AU') && u.includes('when%3A7d')));
  assert.ok(fetchLog.some((u) => u.includes('setmkt=en-AU')));
  // The same call again is byte-identical (served from the cache).
  const again = await newsSearch({ query: 'Woolworths cyber attack' });
  assert.equal(JSON.stringify(again), JSON.stringify(d));
});

await test('search: an entity-specific item outside the newest 25 is still cited first', async () => {
  const d = await newsSearch({ query: 'Zephyr Corp data breach' });
  assert.equal(d.items.length, 25, 'items lists the newest 25');
  assert.ok(!d.items.some((i) => i.publisher === 'Zephyr Daily'), 'the entity item is older than the newest 25');
  assert.equal(d.cited[0]!.publisher, 'Zephyr Daily', 'every in-window item is eligible for citation');
  assert.equal(d.cited.length, 5, 'the remaining citations are filled from the generic items');
  assert.equal(d.result_count, 5);
});

await test('search: non-Australian topic uses the US locale and no ABC feeds', async () => {
  fetchLog = [];
  const d = await newsSearch({ query: 'UK inflation' });
  assert.equal(d.locale, 'en-US');
  assert.ok(d.source_checks.every((c) => !/ABC News|Guardian Australia/.test(c.name)), 'ABC and Guardian AU feeds are not consulted');
  assert.ok(fetchLog.some((u) => u.includes('hl=en-US') && u.includes('when%3A7d')));
  assert.ok(fetchLog.some((u) => u.includes('setmkt=en-US')));
  // The stub returns Woolworths items for every query; the answer still attributes them honestly.
  assert.ok(d.answer.includes('Latest coverage on "UK inflation"'));
});

await test('search: fewer than 3 items widens to 30 days and says so', async () => {
  fetchLog = [];
  const d = await newsSearch({ query: 'rare exampletopic' });
  assert.equal(d.window, 'past 30 days');
  assert.equal(d.window_widened, true);
  assert.equal(d.item_count, 1);
  assert.ok(d.answer.includes('Only 0 items fell in the past 7 days, so the window was widened to the past 30 days.'));
  assert.ok(fetchLog.some((u) => u.includes('when%3A30d')));
  assert.equal(d.locale, 'en-US');
});

await test('search: no items is a 200 answer that says so', async () => {
  const d = await newsSearch({ query: 'zznothing' });
  assert.equal(d.item_count, 0);
  assert.equal(d.result_count, 0);
  assert.deepEqual(d.sources, []);
  assert.deepEqual(d.items, []);
  assert.equal(d.window, 'past 30 days');
  assert.equal(d.window_widened, true);
  assert.ok(d.answer.startsWith('No news coverage of "zznothing" was found in the past 7 days or the past 30 days: '));
  assert.ok(d.answer.includes('This is an empty result from those feeds, not a finding that the event did not happen.'));
  assert.ok(d.brief.length <= 80 && d.brief.startsWith('No coverage of "zznothing"'));
  assert.ok(d.source_checks.every((c) => c.status === 'ok' && c.items_returned === 0));
});

await test('search: every feed failing is a 502, not an empty answer', async () => {
  await assert.rejects(() => newsSearch({ query: 'allfail' }), (err: unknown) => err instanceof LiveUpstreamError && /no news feed could be read/.test(err.message));
});

await test('headlines: Australia region', async () => {
  fetchLog = [];
  const d = await newsHeadlines({ topic: 'Australia' });
  assert.equal(d.kind, 'region');
  assert.equal(d.region, 'AU');
  assert.equal(d.topic, 'Australia');
  assert.equal(d.window, 'past 24 hours');
  assert.equal(d.locale, 'en-AU');
  assert.ok(d.top_headline === d.headlines[0]);
  assert.equal(d.headlines.length, d.urls.length);
  assert.equal(d.items.length, d.headlines.length);
  assert.ok(d.headlines.length >= 3 && d.headlines.length <= 10);
  assert.ok(d.answer.startsWith('Top headline for "Australia" in the past 24 hours: "'));
  assert.ok(d.answer.includes('These are headlines as published by each outlet, not claims verified by this service.'));
  assert.ok(d.brief.length <= 80 && d.brief.startsWith('Top: '));
  // Google top stories + ABC Top Stories + ABC Just In; newest first; the 21 Dec item is outside 24 hours.
  assert.equal(d.sources.length, 3);
  assert.ok(d.sources.every((c) => c.status === 'ok'));
  assert.ok(!d.headlines.some((h) => h.includes('Yesterday evening story')));
  const times = d.items.map((i) => Date.parse(i.published_at));
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
  assert.equal(d.headlines[0], 'Emergency services hope for a miracle', 'publisher suffix stripped');
  assert.equal(d.items[0]!.publisher, 'ABC News');
  assert.equal(d.items[0]!.link_type, 'google_news_redirect');
  assert.ok(fetchLog.some((u) => /news\.google\.com\/rss\?hl=en-AU/.test(u)));
});

await test('headlines: topic in Australia', async () => {
  const d = await newsHeadlines({ topic: 'Australia cyber security' });
  assert.equal(d.kind, 'topic');
  assert.equal(d.region, null);
  assert.equal(d.locale, 'en-AU');
  assert.equal(d.window, 'past 24 hours');
  assert.ok(d.top_headline === d.headlines[0] && d.headlines.length === d.urls.length);
  assert.ok(d.answer.startsWith('Top headline for "Australia cyber security" in the past 24 hours: '));
  const names = d.sources.map((c) => c.name);
  assert.ok(names.includes('Google News RSS') && names.includes('Bing News RSS') && names.includes('Hacker News (Algolia)'));
});

await test('headlines: no items is a 200 answer that says so', async () => {
  const d = await newsHeadlines({ topic: 'zznothing' });
  assert.equal(d.top_headline, null);
  assert.deepEqual(d.headlines, []);
  assert.deepEqual(d.urls, []);
  assert.equal(d.window, 'past 7 days');
  assert.equal(d.window_widened, true);
  assert.ok(d.answer.startsWith('No headlines were found for "zznothing" in the past 24 hours or the past 7 days: '));
  assert.ok(d.brief.length <= 80 && d.brief.startsWith('No headlines for "zznothing"'));
});

await test('headlines: every feed failing is a 502', async () => {
  await assert.rejects(() => newsHeadlines({ topic: 'allfail' }), LiveUpstreamError);
});

Date.now = realNow;
globalThis.fetch = realFetch;

// ------------------------------------------------------------------- live

if (process.env.LIVE === '1') {
  resetNewsCache();
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const checkSearch = (d: Awaited<ReturnType<typeof newsSearch>>, q: string) => {
    assert.equal(Object.keys(d)[0], 'answer');
    assert.equal(Object.keys(d)[1], 'brief');
    assert.equal(d.query, q);
    assert.ok(d.brief.length > 0 && d.brief.length <= 80, `brief ${d.brief.length}`);
    assert.ok(!Number.isNaN(Date.parse(d.read_at)));
    assert.ok(d.answer.startsWith('Latest coverage on ') || d.answer.startsWith('No news coverage of '));
    assert.ok(d.window === 'past 7 days' || d.window === 'past 30 days');
    assert.ok(Array.isArray(d.sources) && d.sources.length === d.cited.length);
    assert.equal(d.result_count, new Set(d.cited.map((c) => c.publisher)).size);
    assert.ok(d.source_checks.length >= 1 && d.source_checks.every((c) => typeof c.status === 'string' && c.url.startsWith('https://')));
    const times = d.items.map((i) => Date.parse(i.published_at));
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
    assert.ok(d.items.every((i) => i.url.startsWith('https://') && i.publisher && !Number.isNaN(Date.parse(i.published_at))));
    assert.equal(new Set(d.items.map((i) => normalizeTitle(i.title))).size, d.items.length, 'no duplicate titles');
  };
  const checkHeadlines = (d: Awaited<ReturnType<typeof newsHeadlines>>, t: string) => {
    assert.equal(Object.keys(d)[0], 'answer');
    assert.equal(Object.keys(d)[1], 'brief');
    assert.equal(d.topic, t);
    assert.ok(d.brief.length > 0 && d.brief.length <= 80, `brief ${d.brief.length}`);
    assert.ok(d.headlines.length === d.urls.length && d.headlines.length <= 10);
    assert.ok(d.top_headline === null ? d.headlines.length === 0 : d.top_headline === d.headlines[0]);
    assert.ok(d.window === 'past 24 hours' || d.window === 'past 7 days');
    assert.ok(d.answer.startsWith('Top headline for ') || d.answer.startsWith('No headlines were found for '));
    const times = d.items.map((i) => Date.parse(i.published_at));
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
  };

  await test('live: search "Woolworths cyber attack"', async () => {
    const d = await newsSearch({ query: 'Woolworths cyber attack' });
    checkSearch(d, 'Woolworths cyber attack');
    assert.equal(d.locale, 'en-AU');
    assert.ok(d.item_count >= 3, `items ${d.item_count}`);
    assert.ok(d.result_count >= 1);
    console.log(`  live search Woolworths cyber attack: ${d.item_count} items, ${d.outlet_count} outlets, window ${d.window}, brief "${d.brief}"`);
  });
  await sleep(5000);
  await test('live: search "Australia Post data breach"', async () => {
    const d = await newsSearch({ query: 'Australia Post data breach' });
    checkSearch(d, 'Australia Post data breach');
    assert.equal(d.locale, 'en-AU');
    assert.ok(d.item_count >= 1, `items ${d.item_count}`);
    console.log(`  live search Australia Post data breach: ${d.item_count} items, ${d.outlet_count} outlets, window ${d.window}, brief "${d.brief}"`);
  });
  await sleep(5000);
  await test('live: headlines "Australia cyber security"', async () => {
    const d = await newsHeadlines({ topic: 'Australia cyber security' });
    checkHeadlines(d, 'Australia cyber security');
    assert.equal(d.kind, 'topic');
    assert.equal(d.locale, 'en-AU');
    assert.ok(d.headlines.length >= 1, 'at least one headline');
    console.log(`  live headlines Australia cyber security: ${d.headlines.length} headlines, window ${d.window}, top "${d.top_headline}"`);
  });
  await sleep(5000);
  await test('live: search "UK inflation" (non-Australian)', async () => {
    const d = await newsSearch({ query: 'UK inflation' });
    checkSearch(d, 'UK inflation');
    assert.equal(d.locale, 'en-US');
    assert.ok(d.item_count >= 1, `items ${d.item_count}`);
    assert.ok(d.source_checks.every((c) => !/ABC News|Guardian Australia/.test(c.name)));
    console.log(`  live search UK inflation: ${d.item_count} items, ${d.outlet_count} outlets, window ${d.window}, brief "${d.brief}"`);
  });
  await sleep(5000);
  await test('live: headlines "Australia" (region)', async () => {
    const d = await newsHeadlines({ topic: 'Australia' });
    checkHeadlines(d, 'Australia');
    assert.equal(d.kind, 'region');
    assert.ok(d.headlines.length >= 3, 'at least three headlines');
    console.log(`  live headlines Australia: ${d.headlines.length} headlines, window ${d.window}, top "${d.top_headline}"`);
  });
}

if (failures.length) {
  console.error(`${passed} passed, ${failures.length} failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`${passed} passed`);
