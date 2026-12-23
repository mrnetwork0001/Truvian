/**
 * Tests for ASX company announcements (src/filings/asx.ts) and the ASX branch
 * of the filings monitor (src/filings/monitor.ts).
 *
 *   npx tsx src/scripts/test-asx-announcements.ts          offline: parsing, time zones, merging, topics, wording, routing inputs
 *   LIVE=1 npx tsx src/scripts/test-asx-announcements.ts   also the live ASX lists, name resolution and SEC/Companies House regressions
 *
 * Fixtures are written here; no request from any Telegraph client is used.
 */
import assert from 'node:assert/strict';
import {
  TOPICS, announcementTitle, brief80, buildAsxResponse, chooseRow, clampPeriod, cleanAsxCode, detectTopics, formatTime,
  mergeAnnouncements, nameVariants, parseAsxMentions, parseHistoricalPage, parseLatestJson, plausibleName, resolveTopic,
  sydneyOffsetMin, sydneyTimeFromUtc, utcFromSydneyWall, asxAnnouncements,
  type AsxAnnouncement, type JsonItem,
} from '../filings/asx.js';
import { FilingInputError, FilingNotFoundError, formsIn, monitorFilings, parsePeriod, splitEntity } from '../filings/monitor.js';
import { LiveInputError, LiveNotFoundError } from '../live/common.js';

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

// ---------------------------------------------------------------- fixtures

const HIST_HTML = `
<html><body><div class="primary">
<h2>Search results: Company announcements for <br>
    WOOLWORTHS GROUP LIMITED (WOW)<br>
    <span class="searchperiod">Released between 01/01/2026 and 31/12/2026</span>
</h2>
<announcement_data><table summary="Most recent company announcements">
<caption>Announcements released as WOW</caption>
<thead><tr><th>Date</th><th>Price sens.</th><th>Headline</th></tr></thead>
<tbody>
<tr>
<td>21/12/2026<br><span class="dates-time">4:55 pm</span></td>
<td class="pricesens" style="vertical-align: middle"></td>
<td><a style="text-decoration: none;" target="_blank" href="/asx/v2/statistics/displayAnnouncement.do?display=pdf&amp;idsId=03181348">
Appendix 3Y - Jon Alferness<br><img src="/asx/v2/markets/image/pdf_icon.png" height="16" width="16"><span class="page">2 pages</span><span class="filesize">128.2KB</span></a></td>
</tr>
<tr>
<td>16/12/2026<br><span class="dates-time">5:10 pm</span></td>
<td class="pricesens" style="vertical-align: middle"><img src="/asx/v2/markets/image/icon-price-sensitive.svg" height="12.5" width="6" class="pricesens" alt="asterix" title="price sensitive"></td>
<td><a style="text-decoration: none;" target="_blank" href="/asx/v2/statistics/displayAnnouncement.do?display=pdf&amp;idsId=03179588">
Further update on criminal cyber incidents<br><img src="/asx/v2/markets/image/pdf_icon.png" height="16" width="16"><span class="page">3 pages</span><span class="filesize">265.6KB</span></a></td>
</tr>
<tr>
<td>04/12/2026<br><span class="dates-time">2:06 pm</span></td>
<td class="pricesens" style="vertical-align: middle"></td>
<td><a style="text-decoration: none;" target="_blank" href="/asx/v2/statistics/displayAnnouncement.do?display=pdf&amp;idsId=03175164">
Woolworths Group investigating cyber security incident<br><img src="/asx/v2/markets/image/pdf_icon.png" height="16" width="16"><span class="page">1 page</span><span class="filesize">98.0KB</span></a></td>
</tr>
<tr>
<td>02/07/2025<br><span class="dates-time">9:02 am</span></td>
<td class="pricesens" style="vertical-align: middle"></td>
<td><a style="text-decoration: none;" target="_blank" href="/asx/v2/statistics/displayAnnouncement.do?display=pdf&amp;idsId=02964869">
Qantas Cyber Incident<br><img src="/asx/v2/markets/image/pdf_icon.png" height="16" width="16"><span class="page">2 pages</span><span class="filesize">120KB</span></a></td>
</tr>
<tr>
<td>05/03/2026<br><span class="dates-time">12:05 am</span></td>
<td class="pricesens" style="vertical-align: middle"></td>
<td><a href="/asx/v2/statistics/displayAnnouncement.do?display=pdf&amp;idsId=03000001">Trading &amp; operational update<br><img src="/asx/v2/markets/image/pdf_icon.png"><span class="page">4 pages</span></a></td>
</tr>
<tr>
<td>23/12/1999<br><span class="dates-time">12:00 am</span></td>
<td class="pricesens" style="vertical-align: middle"></td>
<td><a href="/asx/v2/statistics/displayAnnouncement.do?display=header&amp;issuerId=1672&amp;documentNumber=198999&amp;documentDate=1999-12-23">Advice re Employee Share Issue Plan<br><img src="/images/txt-icon.png" height="16" width="16"></a></td>
</tr>
</tbody></table></announcement_data>
</div></body></html>`;

const HIST_INVALID = `<html><body><h2>Search for recent and past announcements</h2><p>The ASX code you entered does not match any companies code. Please enter a new code and try again.</p></body></html>`;
const HIST_EMPTY = `<html><body><h2>Search results: Company announcements for <br>
    MEDIBANK PRIVATE LIMITED (MPL)<br><span class="searchperiod">Released between 01/01/2002 and 31/12/2002</span></h2>
<p>Announcements released as MPL</p><p>No announcements were released by MPL during your search period.</p></body></html>`;

const LATEST_JSON = {
  data: {
    displayName: 'WOOLWORTHS GROUP LIMITED',
    issueType: 'CS',
    items: [
      { announcementType: 'PROGRESS REPORT', date: '2026-12-16T06:10:08.000Z', documentKey: '2924-03175492-2A1717344', fileSize: '259KB', headline: 'Further update on criminal cyber incidents', isPriceSensitive: true, url: '' },
      { announcementType: 'ISSUED CAPITAL', date: '2026-12-22T05:22:57.000Z', documentKey: '2924-03999999-AAAAAAA', fileSize: '10KB', headline: 'Late filing not yet on the historical page', isPriceSensitive: false, url: '' },
      { announcementType: 'GENERAL', date: '2026-12-22T05:23:00.000Z', documentKey: '2924-03999999-AAAAAAA', fileSize: '10KB', headline: 'Late filing not yet on the historical page', isPriceSensitive: false, url: '' },
    ],
  },
};

function ann(over: Partial<AsxAnnouncement> & { headline: string; utc_time: string }): AsxAnnouncement {
  const ms = Date.parse(over.utc_time);
  const t = sydneyTimeFromUtc(ms);
  return {
    headline: over.headline, sydney_time: t.sydney_time, utc_time: t.utc_time,
    price_sensitive: over.price_sensitive ?? false, pages: over.pages ?? 2,
    document_url: over.document_url ?? `https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=${over.document_id ?? '00000001'}`,
    document_id: over.document_id ?? '00000001', document_key: over.document_key ?? null,
    announcement_type: over.announcement_type ?? null, source: over.source ?? 'asx.com.au historical announcements',
  };
}

// ---------------------------------------------------------------- time zone

await test('Sydney time: AEDT +11:00 and AEST +10:00', () => {
  const dec = utcFromSydneyWall(2026, 12, 16, 17, 10);
  assert.equal(new Date(dec).toISOString(), '2026-12-16T06:10:00.000Z');
  assert.deepEqual(sydneyTimeFromUtc(dec), { sydney_time: '2026-12-16T17:10:00+11:00', utc_time: '2026-12-16T06:10:00Z' });
  const jul = utcFromSydneyWall(2025, 7, 2, 9, 2);
  assert.equal(new Date(jul).toISOString(), '2025-07-01T23:02:00.000Z');
  assert.deepEqual(sydneyTimeFromUtc(jul), { sydney_time: '2025-07-02T09:02:00+10:00', utc_time: '2025-07-01T23:02:00Z' });
  // Midnight and noon in 12-hour form.
  const midnight = utcFromSydneyWall(2026, 3, 5, 0, 5);
  assert.deepEqual(sydneyTimeFromUtc(midnight), { sydney_time: '2026-03-05T00:05:00+11:00', utc_time: '2026-03-04T13:05:00Z' });
});

await test('Sydney time: daylight-saving boundaries', () => {
  // DST starts 2026-10-04 02:00 AEST -> 03:00 AEDT; DST ends 2026-04-05 03:00 AEDT -> 02:00 AEST.
  assert.equal(sydneyOffsetMin(Date.UTC(2026, 9, 3, 15, 30)), 600);
  assert.equal(sydneyOffsetMin(Date.UTC(2026, 9, 3, 16, 30)), 660);
  assert.equal(sydneyOffsetMin(Date.UTC(2026, 3, 4, 14, 30)), 660);
  assert.equal(sydneyOffsetMin(Date.UTC(2026, 3, 4, 17, 30)), 600);
  assert.equal(sydneyTimeFromUtc(utcFromSydneyWall(2026, 10, 4, 1, 30)).sydney_time, '2026-10-04T01:30:00+10:00');
  assert.equal(sydneyTimeFromUtc(utcFromSydneyWall(2026, 10, 4, 3, 30)).sydney_time, '2026-10-04T03:30:00+11:00');
  assert.equal(sydneyTimeFromUtc(utcFromSydneyWall(2026, 4, 5, 1, 30)).sydney_time, '2026-04-05T01:30:00+11:00');
  assert.equal(sydneyTimeFromUtc(utcFromSydneyWall(2026, 4, 5, 3, 30)).sydney_time, '2026-04-05T03:30:00+10:00');
});

await test('formatTime shows Sydney local time with the UTC equivalent', () => {
  assert.equal(formatTime({ sydney_time: '2026-12-16T17:10:00+11:00', utc_time: '2026-12-16T06:10:00Z' }), '16 Dec 2026, 5:10 pm Sydney (06:10 UTC)');
  assert.equal(formatTime({ sydney_time: '2026-12-14T09:17:00+11:00', utc_time: '2026-12-13T22:17:00Z' }), '14 Dec 2026, 9:17 am Sydney (2026-12-13 22:17 UTC)');
  assert.equal(formatTime({ sydney_time: '2026-03-05T00:05:00+11:00', utc_time: '2026-03-04T13:05:00Z' }), '5 Mar 2026, 12:05 am Sydney (2026-03-04 13:05 UTC)');
  assert.equal(formatTime({ sydney_time: '2026-06-01T12:00:00+10:00', utc_time: '2026-06-01T02:00:00Z' }), '1 Jun 2026, 12:00 pm Sydney (02:00 UTC)');
});

// ---------------------------------------------------------------- HTML parsing

await test('parseHistoricalPage: rows, price-sensitive marker, pages, idsId links, entities', () => {
  const p = parseHistoricalPage(HIST_HTML);
  assert.equal(p.displayName, 'WOOLWORTHS GROUP LIMITED');
  assert.equal(p.invalidCode, false);
  assert.equal(p.rows.length, 6);
  const r0 = p.rows[0]!;
  assert.deepEqual({ date: r0.date, time: r0.time, ps: r0.price_sensitive, pages: r0.pages, id: r0.document_id, url: r0.document_url, h: r0.headline },
    { date: '2026-12-21', time: '16:55', ps: false, pages: 2, id: '03181348', url: 'https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03181348', h: 'Appendix 3Y - Jon Alferness' });
  const r1 = p.rows[1]!;
  assert.equal(r1.date, '2026-12-16'); assert.equal(r1.time, '17:10'); assert.equal(r1.price_sensitive, true); assert.equal(r1.pages, 3);
  assert.equal(r1.headline, 'Further update on criminal cyber incidents');
  const r2 = p.rows[2]!;
  assert.equal(r2.price_sensitive, false); assert.equal(r2.pages, 1); assert.equal(r2.headline, 'Woolworths Group investigating cyber security incident');
  assert.equal(p.rows[3]!.date, '2025-07-02'); assert.equal(p.rows[3]!.time, '09:02');
  // Midnight is 00:05, not 12:05; "&amp;" is decoded.
  assert.equal(p.rows[4]!.time, '00:05'); assert.equal(p.rows[4]!.headline, 'Trading & operational update');
  // Pre-2003 text-summary rows have a header link and no page count.
  const old = p.rows[5]!;
  assert.equal(old.date, '1999-12-23'); assert.equal(old.pages, null); assert.equal(old.document_id, '198999');
  assert.equal(old.document_url, 'https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=header&issuerId=1672&documentNumber=198999&documentDate=1999-12-23');
  assert.equal(old.headline, 'Advice re Employee Share Issue Plan');
});

await test('parseHistoricalPage: invalid code and empty year', () => {
  const bad = parseHistoricalPage(HIST_INVALID);
  assert.equal(bad.invalidCode, true); assert.equal(bad.rows.length, 0); assert.equal(bad.displayName, null);
  const empty = parseHistoricalPage(HIST_EMPTY);
  assert.equal(empty.invalidCode, false); assert.equal(empty.noAnnouncements, true); assert.equal(empty.rows.length, 0);
  assert.equal(empty.displayName, 'MEDIBANK PRIVATE LIMITED');
});

// ---------------------------------------------------------------- JSON parsing and merging

await test('parseLatestJson: items, price sensitivity, documentKey', () => {
  const p = parseLatestJson(LATEST_JSON);
  assert.equal(p.displayName, 'WOOLWORTHS GROUP LIMITED');
  assert.equal(p.issueType, 'CS');
  assert.equal(p.items.length, 3);
  assert.equal(p.items[0]!.document_key, '2924-03175492-2A1717344');
  assert.equal(p.items[0]!.price_sensitive, true);
  assert.equal(p.items[0]!.announcement_type, 'PROGRESS REPORT');
  assert.equal(Date.parse('2026-12-16T06:10:08.000Z'), p.items[0]!.utcMs);
  assert.throws(() => parseLatestJson({ data: {} }), /unexpected JSON shape/);
});

await test('mergeAnnouncements: dedupe by UTC minute and headline, JSON-only items kept, newest first', () => {
  const row = ann({ headline: 'Further update on criminal cyber incidents', utc_time: '2026-12-16T06:10:00Z', price_sensitive: true, pages: 3, document_id: '03179588' });
  const earlier = ann({ headline: 'Woolworths Group investigating cyber security incident', utc_time: '2026-12-04T03:06:00Z', document_id: '03175164' });
  const json = parseLatestJson(LATEST_JSON);
  const merged = mergeAnnouncements([earlier, row], json.items);
  assert.equal(merged.length, 3); // the 06:10:08Z JSON item is the 06:10Z historical row; the late item appears once
  assert.equal(merged[0]!.headline, 'Late filing not yet on the historical page');
  assert.equal(merged[0]!.pages, null);
  assert.equal(merged[0]!.document_id, '2924-03999999-AAAAAAA');
  assert.equal(merged[0]!.document_url, 'https://asx.api.cmfyapp.com/asx-research/1.0/file/2924-03999999-AAAAAAA');
  assert.equal(merged[0]!.source, 'ASX latest announcements JSON');
  assert.equal(merged[0]!.sydney_time, '2026-12-22T16:22:57+11:00');
  const hit = merged.find((a) => a.document_id === '03179588')!;
  assert.equal(hit.document_key, '2924-03175492-2A1717344');
  assert.equal(hit.announcement_type, 'PROGRESS REPORT');
  assert.equal(hit.pages, 3); // the historical row's own page count is kept
  assert.equal(hit.utc_time, '2026-12-16T06:10:00Z');
  assert.equal(merged[2]!.document_id, '03175164');
});

// ---------------------------------------------------------------- topics

await test('detectTopics: the documented topics', () => {
  const ids = (t: string) => detectTopics(t).map((d) => d.id);
  assert.deepEqual(ids('Woolworths cyber announcements in December 2026'), ['cyber']);
  assert.ok(ids('cyber incident update').includes('cyber'));
  assert.deepEqual(ids('Was there a data breach?'), ['cyber', 'data-breach']);
  assert.ok(ids('Was there a ransomware attack?').includes('ransomware'));
  assert.deepEqual(ids('network outage in July'), ['outage']);
  assert.deepEqual(ids('privacy complaint to the OAIC'), ['privacy']);
  assert.ok(ids('further update on the incident').includes('incident-update'));
  assert.deepEqual(ids('request for trading halt'), ['trading-halt']);
  assert.deepEqual(ids('final dividend'), ['dividend']);
  assert.deepEqual(ids('capital raising and buy-back'), ['capital-raising']);
  assert.deepEqual(ids('FY26 results'), ['results']);
  assert.deepEqual(ids('annual general meeting notice'), ['agm']);
  assert.deepEqual(ids('appointment of a new CEO'), ['board']);
  assert.ok(TOPICS.every((t) => t.keywords.length > 0));
});

await test('detectTopics: no topic in plain questions or company names', () => {
  for (const text of [
    'How many ASX announcements did Woolworths Group make in December 2026?',
    'Woolworths Group', 'Medibank Private', 'Qantas Airways', 'Telstra Group', 'Wesfarmers', 'Bunnings', 'Australia Post',
    'Department of Home Affairs', 'ASX announcements', 'last 30 days',
  ]) assert.deepEqual(detectTopics(text).map((d) => d.id), [], text);
});

await test('resolveTopic: keyword filter, literal fallback and no topic', () => {
  const cyber = resolveTopic(null, 'cyber incident')!;
  assert.deepEqual([cyber.ids, cyber.literal], [['cyber'], false]);
  assert.equal(cyber.test('Medibank cyber incident'), true);
  assert.equal(cyber.test('Medibank cybercrime update'), true);
  assert.equal(cyber.test('Cybercrime - OAIC representative complaint'), true);
  assert.equal(cyber.test('Further update on criminal cyber incidents'), true);
  assert.equal(cyber.test('Woolworths Group investigating cyber security incident'), true);
  assert.equal(cyber.test('MyDeal data breach notification'), true);
  assert.equal(cyber.test('Appendix 3Y - Jon Alferness'), false);
  assert.equal(cyber.test('Notification of cessation of securities - QAN'), false);
  const privacy = resolveTopic('privacy', '')!;
  assert.equal(privacy.test('Cybercrime - OAIC representative complaint'), true);
  const upd = resolveTopic(null, 'incident update')!;
  assert.equal(upd.test('Further update on criminal cyber incidents'), true);
  const halt = resolveTopic('trading halt', '')!;
  assert.equal(halt.test('Request for trading halt'), true);
  assert.equal(halt.test('Notification of cessation of securities'), false);
  const literal = resolveTopic('solar farm', '')!;
  assert.equal(literal.literal, true);
  assert.equal(literal.test('Solar farm sold'), true);
  assert.equal(literal.test('Solar assets sold'), false);
  assert.equal(resolveTopic(null, 'How many announcements did WOW make?'), null);
  assert.equal(resolveTopic('  ', 'nothing here'), null);
});

// ---------------------------------------------------------------- name resolution helpers

await test('nameVariants and plausibleName', () => {
  const v = nameVariants('Woolworths Group Limited');
  assert.ok(v.includes('Woolworths Group Limited'));
  assert.ok(v.includes('Woolworths Group'));
  assert.ok(v.includes('Woolworths'));
  assert.ok(nameVariants('Woolworths Group cyber announcements').includes('Woolworths Group'));
  assert.ok(!nameVariants('Australia Post').includes('Australia'));
  assert.equal(plausibleName('Australia Post', 'Commonwealth Bank of Australia'), false);
  assert.equal(plausibleName('Australia', 'Commonwealth Bank of Australia'), false);
  assert.equal(plausibleName('Woolworths Group', 'Woolworths Group Ltd'), true);
  assert.equal(plausibleName('Medibank', 'Medibank Private Ltd.'), true);
  assert.equal(plausibleName('Qantas', 'Qantas Airways Limited'), true);
  assert.equal(plausibleName('Bunnings', 'Bunnings Warehouse Ltd'), true);
  // Ordinary shares are preferred to a fund with a similar name.
  const pick = chooseRow('Woolworths', [
    { code: 'WOW', description: 'Woolworths Group Ltd', type: 'stock' },
    { code: 'WOWF', description: 'Woolworths Fund', type: 'fund' },
  ]);
  assert.equal(pick?.code, 'WOW');
  assert.equal(chooseRow('Australia Post', [{ code: 'CBA', description: 'Commonwealth Bank of Australia', type: 'stock' }]), null);
});

await test('nameVariants and plausibleName: a question phrase resolves to the company it names', () => {
  // "ASX news for Woolworths" names Woolworths, not News Corp; "price sensitive ... by Woolworths" names Woolworths, not a company with "price" in its name.
  assert.deepEqual(nameVariants('news for Woolworths'), ['news for Woolworths', 'for Woolworths', 'Woolworths']);
  assert.ok(nameVariants('price sensitive by Woolworths').includes('Woolworths'));
  assert.ok(nameVariants('media releases for Woolworths').includes('Woolworths'));
  assert.ok(nameVariants('listed Woolworths').includes('Woolworths'));
  assert.equal(plausibleName('news for Woolworths', 'NEWS CORPORATION..'), false);
  assert.equal(plausibleName('news for Woolworths', 'WOOLWORTHS GROUP LIMITED'), true);
  assert.equal(plausibleName('News Corp', 'NEWS CORPORATION..'), true);
  assert.equal(plausibleName('News Corporation', 'NEWS CORPORATION..'), true);
  assert.equal(plausibleName('price sensitive by Woolworths', 'CAPRICE RESOURCES LTD'), false);
});

// ---------------------------------------------------------------- mentions and codes

await test('parseAsxMentions: codes, markers and ASX/Australia mentions', () => {
  const m = (e: string, q = '') => parseAsxMentions(e, q);
  assert.deepEqual([m('WOW').code, m('WOW').marked, m('WOW').mentionsAsx], [null, false, false]);
  assert.deepEqual([m('ASX:WOW').code, m('ASX:WOW').marked, m('ASX:WOW').cleaned], ['WOW', true, '']);
  assert.deepEqual([m('asx:wow').code, m('asx:wow').cleaned], ['WOW', '']);
  assert.deepEqual([m('WOW.AX').code, m('WOW.AX').cleaned], ['WOW', '']);
  assert.deepEqual([m('Woolworths Group (ASX:WOW)').code, m('Woolworths Group (ASX:WOW)').cleaned], ['WOW', 'Woolworths Group ( )']);
  assert.equal(m('ASX-listed Woolworths').code, null);
  assert.equal(m('ASX-listed Woolworths').mentionsAsx, true);
  assert.equal(m('ASX announcements from Woolworths').code, null);
  assert.equal(m('ASX announcements from Woolworths').mentionsAsx, true);
  assert.deepEqual([m('ASX WOW announcements').code, m('ASX WOW announcements').cleaned], ['WOW', 'announcements']);
  assert.equal(m('Australia Post').code, null);
  assert.equal(m('Australia Post').mentionsAsx, true);
  assert.equal(m('Amcor plc', 'Did Amcor announce anything in Australia?').mentionsAsx, true);
  assert.equal(m('Amcor plc (NYSE: AMCR)').mentionsAsx, false);
  assert.equal(m('ASX:ZZZZ').code, 'ZZZZ');
  assert.equal(m('WOW.AX.').code, 'WOW');
});

await test('cleanAsxCode', () => {
  assert.equal(cleanAsxCode('WOW'), 'WOW');
  assert.equal(cleanAsxCode('wow'), 'WOW');
  assert.equal(cleanAsxCode('ASX:WOW'), 'WOW');
  assert.equal(cleanAsxCode('ASX-WOW'), 'WOW');
  assert.equal(cleanAsxCode('WOW.AX'), 'WOW');
  assert.equal(cleanAsxCode('TOOLONG'), null);
  assert.equal(cleanAsxCode('W!'), null);
});

// ---------------------------------------------------------------- response wording

const FIXTURES = [
  ann({ headline: 'Woolworths Group investigating cyber security incident', utc_time: '2026-12-04T03:06:00Z', document_id: '03175164', pages: 2 }),
  ann({ headline: 'Further update on criminal cyber incidents', utc_time: '2026-12-16T06:10:00Z', price_sensitive: true, pages: 3, document_id: '03179588', document_key: '2924-03175492-2A1717344', announcement_type: 'PROGRESS REPORT' }),
  ann({ headline: 'Appendix 3Y - Jon Alferness', utc_time: '2026-12-21T05:55:00Z', document_id: '03181348', pages: 2 }),
];

const baseBuild = {
  code: 'WOW', displayName: 'WOOLWORTHS GROUP LIMITED', askedFrom: '2026-12-01', askedTo: '2026-12-31',
  period: { from: '2026-12-01', to: '2026-12-23', label: 'December 2026', assumed: false },
  announcements: FIXTURES, resolvedFrom: null, notes: ['The period ended after today (2026-12-23), so it was read to 2026-12-23.'],
  sources: [], years: [2026], limit: 500, mode: 'monitor' as const,
};

await test('buildAsxResponse: no topic lists every announcement, newest first, price-sensitive marked', () => {
  const r = buildAsxResponse({ ...baseBuild, topic: null });
  assert.equal(r.filing_count, 3);
  assert.equal(r.filing_count_in_period, 3);
  assert.equal(r.price_sensitive_count, 1);
  assert.equal(r.identifier, 'ASX:WOW');
  assert.equal(r.entity, 'WOOLWORTHS GROUP LIMITED');
  assert.equal(r.answer.startsWith('WOOLWORTHS GROUP LIMITED (ASX:WOW) released 3 ASX announcements from 2026-12-01 to 2026-12-31, 1 of them price-sensitive. Latest: 21 Dec 2026, 4:55 pm Sydney (05:55 UTC): Appendix 3Y - Jon Alferness, https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03181348.'), true, r.answer);
  assert.ok(r.answer.includes('read to 2026-12-23'));
  assert.deepEqual(r.filings, [
    'Appendix 3Y - Jon Alferness (2026-12-21, ASX:WOW)',
    'Further update on criminal cyber incidents [price-sensitive] (2026-12-16, ASX:WOW)',
    'Woolworths Group investigating cyber security incident (2026-12-04, ASX:WOW)',
  ]);
  // Newest first: 21 Dec, 16 Dec, 4 Dec.
  assert.deepEqual(r.urls, [FIXTURES[2]!.document_url, FIXTURES[1]!.document_url, FIXTURES[0]!.document_url]);
  assert.equal(r.announcements.length, 3);
  assert.equal(r.announcements_truncated, false);
  assert.deepEqual(r.period, { from: '2026-12-01', to: '2026-12-31', read_from: '2026-12-01', read_to: '2026-12-23', label: 'December 2026', assumed: false });
  assert.deepEqual(r.latest, { date: '2026-12-21', form: 'ASX announcement', url: FIXTURES[2]!.document_url, headline: 'Appendix 3Y - Jon Alferness' });
  assert.ok(r.brief.length <= 80, r.brief);
  assert.equal(r.brief, 'WOW 3 ASX announcements, December 2026');
  assert.ok(r.method.includes('Australia/Sydney') && r.method.includes('historical announcements list'));
  assert.ok(!Number.isNaN(Date.parse(r.read_at)));
  assert.ok(r.read_at.endsWith('Z'));
});

await test('buildAsxResponse: topic filter wording and counts', () => {
  const topic = resolveTopic('cyber incident', '')!;
  const r = buildAsxResponse({ ...baseBuild, topic });
  assert.equal(r.filing_count, 2);
  assert.equal(r.filing_count_in_period, 3);
  assert.equal(r.price_sensitive_count, 1);
  assert.ok(r.answer.startsWith('WOOLWORTHS GROUP LIMITED (ASX:WOW): 2 of 3 announcements in the period from 2026-12-01 to 2026-12-31 mention cyber security (headline keywords: cyber, cybercrime,'), r.answer);
  assert.ok(r.answer.includes('Latest: 16 Dec 2026, 5:10 pm Sydney (06:10 UTC): Further update on criminal cyber incidents [price-sensitive], https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03179588. 1 of the 2 are price-sensitive.'), r.answer);
  assert.deepEqual(r.filings, [
    'Further update on criminal cyber incidents [price-sensitive] (2026-12-16, ASX:WOW)',
    'Woolworths Group investigating cyber security incident (2026-12-04, ASX:WOW)',
  ]);
  assert.deepEqual(r.topic?.ids, ['cyber']);
  assert.equal(r.brief, 'WOW 2 of 3 ASX announcements mention cyber security');
  // No match in the period.
  const none = buildAsxResponse({ ...baseBuild, topic: resolveTopic('dividend', '')! });
  assert.equal(none.filing_count, 0);
  assert.equal(none.filing_count_in_period, 3);
  assert.ok(none.answer.includes('0 of 3 announcements in the period from 2026-12-01 to 2026-12-31 mention dividend or distribution'), none.answer);
  assert.ok(none.answer.includes('None of the 3 announcements in the period match those keywords.'));
  assert.equal(none.latest, null);
  assert.deepEqual(none.filings, []);
  assert.equal(none.brief, 'WOW 0 of 3 ASX announcements mention dividend or distribution');
  // Literal topic.
  const lit = buildAsxResponse({ ...baseBuild, topic: resolveTopic('appendix 3y', '')! });
  assert.equal(lit.filing_count, 1);
  assert.ok(lit.answer.includes('mentions the words "appendix 3y" (matched literally; not one of the documented topics)'), lit.answer);
});

await test('buildAsxResponse: empty period, limit, list cap, resolved name and notes', () => {
  const empty = buildAsxResponse({ ...baseBuild, announcements: [], topic: resolveTopic('cyber', '')! });
  assert.equal(empty.answer.startsWith('WOOLWORTHS GROUP LIMITED (ASX:WOW) released no ASX announcements from 2026-12-01 to 2026-12-31.'), true, empty.answer);
  assert.equal(empty.latest, null);
  assert.equal(empty.filing_count, 0);
  // A single announcement reads "which is price-sensitive" / "which is not price-sensitive".
  const one = buildAsxResponse({ ...baseBuild, announcements: [FIXTURES[0]!], topic: null });
  assert.ok(one.answer.startsWith('WOOLWORTHS GROUP LIMITED (ASX:WOW) released 1 ASX announcement from 2026-12-01 to 2026-12-31, which is not price-sensitive. Latest: 4 Dec 2026, 2:06 pm Sydney (03:06 UTC): Woolworths Group investigating cyber security incident,'), one.answer);
  const onePs = buildAsxResponse({ ...baseBuild, announcements: [FIXTURES[1]!], topic: null });
  assert.ok(onePs.answer.includes('released 1 ASX announcement from 2026-12-01 to 2026-12-31, which is price-sensitive. Latest: 16 Dec 2026, 5:10 pm Sydney (06:10 UTC): Further update on criminal cyber incidents [price-sensitive],'), onePs.answer);
  // limit cuts the announcements array but not the count.
  const lim = buildAsxResponse({ ...baseBuild, topic: null, limit: 1, mode: 'direct', resolvedFrom: 'The name "Woolworths" was resolved to ASX:WOW (WOOLWORTHS GROUP LIMITED) by the TradingView ASX scanner (query "Woolworths").' });
  assert.equal(lim.filing_count, 3);
  assert.equal(lim.announcements.length, 1);
  assert.equal(lim.announcements_truncated, true);
  assert.ok(lim.answer.includes('The announcements list shows the newest 1 of 3.'));
  assert.ok(lim.answer.endsWith('The name "Woolworths" was resolved to ASX:WOW (WOOLWORTHS GROUP LIMITED) by the TradingView ASX scanner (query "Woolworths").'));
  assert.equal(lim.filings.length, 3);
  // 27 matches: filings capped at 25, announcements carries all 27.
  const many = Array.from({ length: 27 }, (_, i) => ann({ headline: `Cyber incident update ${i + 1}`, utc_time: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), document_id: String(1000 + i) }));
  const capped = buildAsxResponse({ ...baseBuild, announcements: many, topic: resolveTopic('cyber', '')! });
  assert.equal(capped.filing_count, 27);
  assert.equal(capped.filings.length, 25);
  assert.equal(capped.urls.length, 25);
  assert.equal(capped.announcements.length, 27);
  assert.ok(capped.answer.includes('The filings list shows the newest 25 of 27; every match is in "announcements".'));
  // assumed period wording.
  const assumed = buildAsxResponse({ ...baseBuild, topic: null, period: { from: '2025-12-23', to: '2026-12-23', label: 'the last 12 months', assumed: true }, askedFrom: '2025-12-23', askedTo: '2026-12-23' });
  assert.ok(assumed.answer.includes('from 2025-12-23 to 2026-12-23 (the last 12 months, as no period was given)'), assumed.answer);
});

await test('brief80 and announcementTitle', () => {
  assert.equal(brief80('short sentence'), 'short sentence');
  assert.ok(brief80('x'.repeat(100)).length <= 80);
  assert.ok(brief80('word '.repeat(30)).length <= 80);
  assert.equal(announcementTitle(FIXTURES[1]!, 'WOW'), 'Further update on criminal cyber incidents [price-sensitive] (2026-12-16, ASX:WOW)');
});

// ---------------------------------------------------------------- period clamping

await test('clampPeriod: list starts 1998, ends today, at most 10 years', () => {
  const now = new Date('2026-12-23T07:00:00Z');
  const a = clampPeriod('2026-12-01', '2026-12-31', now);
  assert.deepEqual([a.from, a.to, a.future], ['2026-12-01', '2026-12-23', false]);
  assert.ok(a.notes[0]!.includes('read to 2026-12-23'));
  const b = clampPeriod('1990-01-01', '2000-12-31', now);
  assert.deepEqual([b.from, b.to], ['1998-01-01', '2000-12-31']);
  assert.ok(b.notes.some((n) => n.includes('begins in 1998')));
  const c = clampPeriod('2027-01-01', '2027-12-31', now);
  assert.deepEqual([c.future], [true]);
  assert.throws(() => clampPeriod('2010-01-01', '2026-12-23', now), LiveInputError);
});

// ---------------------------------------------------------------- SEC and Companies House regressions (parsing)

await test('SEC EDGAR parse inputs are unchanged', () => {
  const a = splitEntity('Amcor plc (CIK 0001748790)');
  assert.deepEqual([a.name, a.cik, a.ticker, a.forms.length], ['Amcor plc', '1748790', undefined, 0]);
  const t = splitEntity('Brambles 10-Q');
  assert.deepEqual([t.name, t.forms.map((f) => f.label)], ['Brambles', ['10-Q']]);
  const c = splitEntity('ATLASSIAN CORPORATION (TEAM, CIK 0001650372)');
  assert.deepEqual([c.name, c.ticker, c.cik], ['ATLASSIAN CORPORATION', 'TEAM', '1650372']);
  assert.deepEqual(formsIn('How many 8-K filings did Amcor file with the SEC between 2025-10-01 and 2025-12-15?').map((f) => f.label), ['8-K']);
  assert.deepEqual(parsePeriod('Q3 2025'), { from: '2025-07-01', to: '2025-09-30', label: 'Q3 2025', assumed: false });
  assert.deepEqual(parsePeriod('2022'), { from: '2022-01-01', to: '2022-12-31', label: '2022', assumed: false });
  assert.deepEqual(parsePeriod('December 2022'), { from: '2022-12-01', to: '2022-12-31', label: 'December 2022', assumed: false });
  // A month range is read as one window (used for Cascade's "October-December 2022").
  assert.deepEqual(parsePeriod('October-December 2022'), { from: '2022-10-01', to: '2022-12-31', label: 'October to December 2022', assumed: false });
  assert.deepEqual(parsePeriod('last 30 days', new Date('2026-12-23T07:00:00Z')), { from: '2026-11-23', to: '2026-12-23', label: 'the last 30 days', assumed: false });
  // US-exchange-marked symbols and UK names do not look like ASX entities.
  assert.equal(parseAsxMentions('Amcor plc (NYSE: AMCR)').mentionsAsx, false);
  assert.equal(parseAsxMentions('Amcor plc (NYSE: AMCR)').code, null);
  assert.equal(parseAsxMentions('Brambles Limited').code, null);
});

await test('Companies House parse inputs are unchanged', () => {
  const a = splitEntity('Greggs PLC accounts');
  assert.deepEqual([a.name, a.forms.map((f) => f.label)], ['Greggs PLC', ['accounts']]);
  const b = splitEntity('00502851 accounts');
  assert.deepEqual([b.name, b.forms.map((f) => f.label)], ['00502851', ['accounts']]);
  const c = splitEntity('Brambles annual reports');
  assert.deepEqual([c.name, c.forms.map((f) => f.label)], ['Brambles', ['annual reports (10-K, 20-F, 40-F; UK annual accounts)']]);
  assert.equal(parseAsxMentions('Greggs PLC').mentionsAsx, false);
  assert.equal(parseAsxMentions('Greggs PLC').code, null);
  assert.equal(parseAsxMentions('00502851').code, null);
});

// ---------------------------------------------------------------- input validation (no network reached)

await test('asxAnnouncements rejects unusable input with LiveInputError', async () => {
  await assert.rejects(() => asxAnnouncements({}), LiveInputError);
  await assert.rejects(() => asxAnnouncements({ code: 'WOW', from: '2026-13-01', to: '2026-12-31' }), LiveInputError);
  await assert.rejects(() => asxAnnouncements({ code: 'WOW', from: '2026-02-30', to: '2026-03-01' }), LiveInputError);
  await assert.rejects(() => asxAnnouncements({ code: 'WOW', from: '2026-12-31', to: '2026-12-01' }), LiveInputError);
  await assert.rejects(() => asxAnnouncements({ code: 'WOW', from: '2099-01-01', to: '2099-12-31' }), LiveInputError);
  await assert.rejects(() => asxAnnouncements({ code: 'WOW', limit: '0' }), LiveInputError);
  await assert.rejects(() => asxAnnouncements({ code: 'WOW', limit: '1000' }), LiveInputError);
  await assert.rejects(() => asxAnnouncements({ code: 'TOOLONG' }), LiveInputError);
  await assert.rejects(() => asxAnnouncements({ code: 'WOW', from: '2000-01-01', to: '2026-12-31' }), LiveInputError);
  await assert.rejects(() => asxAnnouncements({ company: '   ' }), LiveInputError);
});

// ---------------------------------------------------------------- live smoke

if (process.env.LIVE === '1') {
  const expectRef = async <T extends new (...a: any[]) => Error>(p: Promise<unknown>, cls: T) => {
    await assert.rejects(p, (err: unknown) => { assert.ok(err instanceof cls, `expected ${cls.name}, got ${(err as Error)?.constructor?.name}: ${(err as Error)?.message}`); return true; });
  };
  const sydneyCheck = (a: AsxAnnouncement) => {
    assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(a.sydney_time), a.sydney_time);
    assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(a.utc_time), a.utc_time);
    assert.ok(/[+-](10|11):00$/.test(a.sydney_time), a.sydney_time);
    return true;
  };

  await test('live: Woolworths Group cyber announcements, December 2026', async () => {
    const r = await asxAnnouncements({ company: 'Woolworths Group', from: '2026-12-01', to: '2026-12-31', topic: 'cyber incident' });
    assert.equal(r.identifier, 'ASX:WOW');
    assert.equal(r.entity, 'WOOLWORTHS GROUP LIMITED');
    assert.ok(r.filing_count >= 4, `count ${r.filing_count}`);
    const heads = r.announcements.map((a) => a.headline);
    for (const h of ['Further update on criminal cyber incidents', 'Woolworths investigating further cyber security incident', 'Woolworths Group investigating cyber security incident']) assert.ok(heads.includes(h), h);
    assert.ok(r.announcements.every((a) => /cyber|breach|hack|ransom|malware|phishing|unauthorised/i.test(a.headline)));
    assert.ok(r.announcements.every(sydneyCheck));
    const dec16 = r.announcements.find((a) => a.headline === 'Further update on criminal cyber incidents' && a.utc_time.startsWith('2026-12-16'))!;
    assert.equal(dec16.sydney_time, '2026-12-16T17:10:00+11:00');
    assert.equal(dec16.utc_time, '2026-12-16T06:10:00Z');
    assert.equal(dec16.price_sensitive, true);
    assert.equal(dec16.pages, 3);
    assert.equal(dec16.document_id, '03179588');
    assert.equal(dec16.document_key, '2924-03175492-2A1717344');
    assert.ok(dec16.document_url.startsWith('https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId='));
    assert.ok(r.answer.includes('announcements in the period from 2026-12-01 to 2026-12-31 mention cyber security'));
    assert.ok(r.resolved_from?.includes('TradingView ASX scanner'), String(r.resolved_from));
    assert.ok(r.sources.some((s) => s.name.includes('historical announcements 2026') && s.status === 'ok'));
    assert.ok(r.sources.some((s) => s.name.includes('cmfyapp') && s.status === 'ok'));
    assert.ok(r.brief.length <= 80);
    // Deterministic for identical upstream data.
    const again = await asxAnnouncements({ company: 'Woolworths Group', from: '2026-12-01', to: '2026-12-31', topic: 'cyber incident' });
    assert.deepEqual(again.announcements, r.announcements);
    assert.deepEqual(again.filings, r.filings);
  });

  await test('live: Medibank cyber incident announcements, October-December 2022', async () => {
    const r = await asxAnnouncements({ company: 'Medibank', from: '2022-10-01', to: '2022-12-31', topic: 'cyber incident' });
    assert.equal(r.identifier, 'ASX:MPL');
    assert.equal(r.filing_count, 11);
    assert.equal(r.filing_count_in_period, 27);
    assert.ok(r.announcements.every(sydneyCheck));
    const first = r.announcements.find((a) => a.headline === 'Medibank cyber incident')!;
    assert.ok(first, 'Medibank cyber incident on 13 Oct 2022');
    assert.equal(first.sydney_time, '2022-10-13T11:27:00+11:00');
    assert.equal(first.utc_time, '2022-10-13T00:27:00Z');
    assert.equal(first.price_sensitive, true);
    assert.equal(first.document_id, '02581779');
    const nov7 = r.announcements.find((a) => a.headline === 'Medibank cybercrime update' && a.sydney_time.startsWith('2022-11-07'))!;
    assert.ok(nov7, 'Medibank cybercrime update on 7 Nov 2022');
    assert.equal(nov7.sydney_time, '2022-11-07T08:22:00+11:00');
    assert.equal(nov7.utc_time, '2022-11-06T21:22:00Z');
    assert.equal(nov7.price_sensitive, true);
    assert.equal(r.price_sensitive_count, 7);
    assert.equal(r.price_sensitive_count_in_period, 13);
    // The monitor route reaches the same answer for the same question.
    const m = await monitorFilings('Medibank', 'October-December 2022', 'Medibank announcements about its cyber incident in October-December 2022');
    assert.equal(m.identifier, 'ASX:MPL');
    assert.equal(m.filing_count, 11);
    assert.ok(m.filings[0]!.includes('2022-12-19, ASX:MPL'));
  });

  await test('live: Qantas announcements, July 2025', async () => {
    const r = await asxAnnouncements({ code: 'QAN', from: '2025-07-01', to: '2025-07-31' });
    assert.equal(r.identifier, 'ASX:QAN');
    assert.equal(r.filing_count, 2);
    const cyber = r.announcements.find((a) => a.headline === 'Qantas Cyber Incident')!;
    assert.ok(cyber);
    assert.equal(cyber.sydney_time, '2025-07-02T09:02:00+10:00');
    assert.equal(cyber.utc_time, '2025-07-01T23:02:00Z');
    assert.equal(cyber.price_sensitive, false);
    assert.equal(cyber.pages, 2);
    assert.equal(cyber.document_id, '02964869');
    const m = await monitorFilings('Qantas', 'July 2025', 'Qantas announcements in July 2025');
    assert.equal(m.identifier, 'ASX:QAN');
    assert.equal(m.filing_count, 2);
  });

  await test('live: monitor routing for codes, names with codes and bare names', async () => {
    const dec = await monitorFilings('WOW', 'December 2026');
    assert.equal(dec.identifier, 'ASX:WOW');
    for (const e of ['ASX:WOW', 'WOW.AX', 'Woolworths Group (ASX:WOW)', 'Woolworths Group ASX announcements']) {
      const r = await monitorFilings(e, 'December 2026');
      assert.equal(r.identifier, 'ASX:WOW', e);
      assert.equal(r.filing_count, 10, e);
    }
    const q = await monitorFilings('Woolworths Group', 'December 2026', 'Woolworths Group cyber announcements in December 2026');
    assert.equal(q.identifier, 'ASX:WOW');
    assert.equal(q.filing_count, 4);
    assert.ok(q.answer.includes('4 of 10 announcements in the period from 2026-12-01 to 2026-12-31 mention cyber security'), q.answer);
    const tls = await monitorFilings('Telstra ASX announcements', '2026');
    assert.equal(tls.identifier, 'ASX:TLS');
    // An ASX code that does not exist is a 404, not a silent fallback.
    await expectRef(monitorFilings('ASX:ZZZZ', '2026'), FilingNotFoundError);
    await expectRef(asxAnnouncements({ code: 'ZZZZ' }), LiveNotFoundError);
    await expectRef(asxAnnouncements({ company: 'Australia Post', from: '2026-01-01', to: '2026-12-31' }), LiveNotFoundError);
  });

  await test('live: SEC EDGAR and Companies House routes are unchanged', async () => {
    const amcor = await monitorFilings('Amcor 10-Q', '2025');
    assert.equal(amcor.identifier, 'CIK 1748790');
    assert.equal(amcor.source, 'SEC EDGAR');
    assert.equal(amcor.filing_count, 3);
    const news = await monitorFilings('News Corp', '2025');
    assert.equal(news.identifier, 'CIK 1564708');
    assert.equal(news.source, 'SEC EDGAR');
    assert.ok(news.filing_count > 100);
    const greggs = await monitorFilings('Greggs PLC accounts', '2025');
    assert.equal(greggs.identifier, 'Companies House 00502851');
    assert.equal(greggs.source, 'UK Companies House');
    assert.equal(greggs.filing_count, 1);
    const rio = await monitorFilings('Rio Tinto', '2025');
    assert.equal(rio.source, 'SEC EDGAR');
  });

  await test('live: question phrasing, delisted codes and form filters on ASX routes', async () => {
    // "ASX news for Woolworths" names Woolworths, not News Corp.
    const phrased = await asxAnnouncements({ company: 'ASX news for Woolworths', from: '2026-12-01', to: '2026-12-23' });
    assert.equal(phrased.identifier, 'ASX:WOW');
    assert.equal(phrased.filing_count, 10);
    // A delisted company code is answered from the historical list, via `code` or `company`, in the same process.
    const ncmByCompany = await asxAnnouncements({ company: 'NCM', from: '2022-01-01', to: '2022-12-31' });
    assert.equal(ncmByCompany.identifier, 'ASX:NCM');
    assert.equal(ncmByCompany.filing_count, 111);
    const ncmByCode = await asxAnnouncements({ code: 'NCM', from: '2022-01-01', to: '2022-12-31' });
    assert.equal(ncmByCode.identifier, 'ASX:NCM');
    assert.equal(ncmByCode.filing_count, 111);
    // A form named with a marked ASX code is not applied; the answer says so.
    const wow10k = await monitorFilings('ASX:WOW 10-K', '2026');
    assert.equal(wow10k.identifier, 'ASX:WOW');
    assert.ok(wow10k.answer.includes('ASX announcements carry no SEC or UK form types, so the 10-K filter was not applied'), wow10k.answer);
    // One announcement in a day reads "which is price-sensitive".
    const day = await asxAnnouncements({ code: 'WOW', from: '2026-12-16', to: '2026-12-16' });
    assert.ok(day.answer.includes('released 1 ASX announcement on 2026-12-16, which is price-sensitive.'), day.answer);
  });
}

if (failures.length) {
  console.error(`${passed} passed, ${failures.length} failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`${passed} passed`);
