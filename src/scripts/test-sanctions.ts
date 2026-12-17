/**
 * Tests the sanctions miner: offline checks of parsing and matching rules,
 * then live screening through the HTTP routes against freshly downloaded lists.
 *   npx tsx src/scripts/test-sanctions.ts            (offline + live)
 *   OFFLINE=1 npx tsx src/scripts/test-sanctions.ts  (offline only)
 */
import { parseCsv } from '../sanctions/csv.js';
import { parseOfac, parseUk, parseUn } from '../sanctions/lists.js';
import { coreTokens, jaroWinkler, SanctionsIndex, scoreNames } from '../sanctions/match.js';
import { buildSanctionsMiner, loadAll } from '../sanctions/miner.js';

let failed = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failed++;
};

// --- offline -----------------------------------------------------------------
check('csv: quotes, commas, newlines', JSON.stringify(parseCsv('a,"b, c","d ""e""\nf"\r\ng,h\n')) === JSON.stringify([['a', 'b, c', 'd "e"\nf'], ['g', 'h']]));
check('tokens: particles and legal forms dropped', JSON.stringify(coreTokens('AL-ASSAD, Bashar')) === '["assad","bashar"]' && JSON.stringify(coreTokens('PJSC Rosneft Oil Company')) === '["rosneft","oil"]');
check('tokens: accents and apostrophes', JSON.stringify(coreTokens("AL QA'IDA")) === '["qaida"]' && JSON.stringify(coreTokens('Müller')) === '["muller"]');
check('jaro-winkler: Assad/Asad close, Maria/Mario not', jaroWinkler('assad', 'asad') >= 0.94 && jaroWinkler('maria', 'mario') < 0.94);
check('match: given name + surname vs surname, given, patronymic', scoreNames(['vladimir', 'putin'], ['putin', 'vladimir', 'vladimirovich']).match);
check('no match: one word against a longer name', !scoreNames(['putin'], ['putin', 'vladimir', 'vladimirovich']).match);
check('no match: two extra words on the listed name', !scoreNames(['maria', 'garcia'], ['garcia', 'duran', 'maria', 'rosario']).match);
check('match: one-word name equal to one-word listing', scoreNames(['hizballah'], ['hizballah']).match);

const sdn = 'ent_num,SDN_Name,SDN_Type,Program,Title,Call_Sign,Vess_type,Tonnage,GRT,Vess_flag,Vess_owner,Remarks\n'
  + `1,"EXAMPLE TRADING LLC",-0- ,"RUSSIA-EO14024] [IFSR",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"a.k.a. 'EXTRA'; Digital Currency Address - ETH 0xAbCdEf0123456789abcdef0123456789ABCDEF01."\n`
  + `2,"DOE, John Quincy","individual","SDGT",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- \n`;
const alt = `1,10,"aka","EXAMPLE TRADE COMPANY",-0- \n`;
const ofac = parseOfac('OFAC_SDN', sdn.split('\n').slice(1).join('\n'), alt);
check('ofac: entries, programs, strong and weak aliases, addresses', ofac.length === 2
  && JSON.stringify(ofac[0]!.programs) === '["RUSSIA-EO14024","IFSR"]'
  && ofac[0]!.names.some((n) => n.text === 'EXTRA' && n.weak)
  && ofac[0]!.names.some((n) => n.text === 'EXAMPLE TRADE COMPANY' && !n.weak)
  && ofac[0]!.addresses[0] === '0xAbCdEf0123456789abcdef0123456789ABCDEF01'
  && ofac[1]!.type === 'individual');
const idx = new SanctionsIndex(ofac);
check('index: weak alias alone is not a match', !idx.screen('Extra').some((h) => h.match));
check('index: address matches case-insensitively', idx.screen('0xabcdef0123456789abcdef0123456789abcdef01').some((h) => h.match && h.by === 'address'));
check('index: "John Doe" matches "DOE, John Quincy"', idx.screen('John Doe').some((h) => h.match));

const un = '<CONSOLIDATED_LIST dateGenerated="2026-12-17T00:00:00Z"><INDIVIDUALS><INDIVIDUAL><FIRST_NAME>ERIC</FIRST_NAME><SECOND_NAME>BADEGE</SECOND_NAME><UN_LIST_TYPE>DRC</UN_LIST_TYPE><REFERENCE_NUMBER>CDi.001</REFERENCE_NUMBER><INDIVIDUAL_ALIAS><QUALITY>Low</QUALITY><ALIAS_NAME>Badege</ALIAS_NAME></INDIVIDUAL_ALIAS></INDIVIDUAL></INDIVIDUALS><ENTITIES><ENTITY><FIRST_NAME>AL-QAIDA &amp; CO</FIRST_NAME><UN_LIST_TYPE>Al-Qaida</UN_LIST_TYPE><REFERENCE_NUMBER>QDe.004</REFERENCE_NUMBER><ENTITY_ALIAS><QUALITY>a.k.a.</QUALITY><ALIAS_NAME>The Base</ALIAS_NAME></ENTITY_ALIAS></ENTITY></ENTITIES></CONSOLIDATED_LIST>';
const unE = parseUn(un);
check('un: individual and entity, alias quality, entities decoded', unE.length === 2 && unE[0]!.name === 'ERIC BADEGE' && unE[0]!.names[1]!.weak && unE[1]!.name === 'AL-QAIDA & CO' && !unE[1]!.names[1]!.weak);

const uk = 'Report Date: 16-Dec-2026\nLast Updated,Unique ID,Name 6,Name 1,Name 2,Name 3,Name 4,Name 5,Name type,Alias strength,Name non-latin script,Regime Name,Designation Type\n'
  + '01/01/2026,RUS0001,PUTIN,Vladimir,Vladimirovich,,,,Primary name,,Владимир Путин,Russia,Individual\n'
  + '01/01/2026,RUS0001,PUTIN,Vladimir,Vladimirovich,,,,Primary name,,Владимир Путин,Russia,Individual\n'
  + '01/01/2026,RUS0001,PUTIN,Vova,,,,,Alias,Low quality a.k.a,,Russia,Individual\n';
const ukE = parseUk(uk);
check('uk: grouped by id, report date, non-latin name, low-quality alias weak', ukE.reportDate === '16-Dec-2026' && ukE.entries.length === 1
  && ukE.entries[0]!.names.length === 3 && ukE.entries[0]!.names.some((n) => n.text === 'Vova PUTIN' && n.weak));

// --- live --------------------------------------------------------------------
if (!process.env.OFFLINE) {
  const s = await loadAll(false);
  console.log(JSON.stringify(s.lists.map((m) => ({ list: m.list, entries: m.entries, published: m.published }))));
  check('live: all four lists loaded', s.lists.length === 4);
  const app = buildSanctionsMiner({ logger: false });
  const cases: [string, boolean][] = [
    ['Vladimir Putin', true], ['Bashar al-Assad', true], ['Kim Jong Un', true], ['Hezbollah', true], ['Al Qaeda', true],
    ['Rosneft', true], ['Islamic Revolutionary Guard Corps', true], ['Lazarus Group', true], ['Garantex', true], ['Mahan Air', true],
    ['Yevgeny Prigozhin', true], ['Banco Nacional de Cuba', true], ['Владимир Путин', true],
    ['Apple Inc', false], ['John Smith', false], ['Maria Garcia', false], ['Microsoft Corporation', false], ['Elon Musk', false],
    ['Siemens AG', false], ['Tornado Cash', false], ['Putin', false],
  ];
  for (const [name, want] of cases) {
    const r = await app.inject({ method: 'GET', url: `/screen?name=${encodeURIComponent(name)}` });
    const b = r.json() as { matched: boolean; answer: string };
    check(`live: ${name} -> ${want ? 'match' : 'no match'}`, r.statusCode === 200 && b.matched === want, b.answer.slice(0, 160));
  }
  const addr = s.index.entriesOf('OFAC_SDN').find((e) => e.addresses.some((a) => a.startsWith('0x')))!.addresses.find((a) => a.startsWith('0x'))!;
  const r = await app.inject({ method: 'POST', url: '/screen', payload: { name: addr.toLowerCase() } });
  check('live: OFAC-listed ETH address (lower case) -> match', (r.json() as { matched: boolean }).matched === true, addr);
  const bad = await app.inject({ method: 'GET', url: '/screen?name=' });
  check('live: empty name -> 400', bad.statusCode === 400);
  await app.close();
}

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
