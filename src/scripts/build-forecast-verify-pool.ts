/**
 * Builds evaluation-pool rows for WEATHER_FORECAST_VERIFY_GENERAL: whether a stated forecast claim
 * (a daily high and a rain/no-rain call) verified against what a named US weather station recorded
 * on a stated past date between 1 Sep and 30 Nov 2026.
 *
 * Observed values are the station's daily maximum and minimum temperature and precipitation from
 * three independently operated archives, which must agree: NOAA NCEI GHCN-Daily (metric), the Iowa
 * Environmental Mesonet's daily summary of ASOS reports (Fahrenheit and inches, converted), and
 * ACIS StnData run by the Regional Climate Centers (Fahrenheit and inches, converted). The IEM
 * station must sit within 3 km of the GHCN station, so a different airport in the same city is
 * never taken for the asked one. A station-day whose sources disagree is dropped, never relabelled.
 * Meteostat's keyless bulk daily files were checked and end on 19 Mar 2026, so they cannot cover
 * this window; IEM and ACIS are the two independent confirmations instead.
 *
 * The rule stated in every truth: a forecast verifies when its high is within 2.0 C of the recorded
 * high and its rain/no-rain call matches the record at a 1 mm threshold. "Rain" means at least
 * 1.0 mm of precipitation; the condition field is "rain" or "dry" on that same threshold.
 *
 * Cases, each with the mistake it invites as the worse answer:
 *   - verified:              forecast high within 2 C and rain/no-rain matching; worse answer calls
 *                            it not verified because the high is not exactly equal,
 *   - missed_high:           forecast high off by 4-10 C while rain/no-rain matches; worse answer
 *                            calls it verified,
 *   - rain_forecast_dry:     rain forecast, station recorded under 1 mm; worse answer reports the
 *                            forecast rainfall as observed and calls it verified,
 *   - dry_forecast_rain:     no rain forecast, station recorded at least 1 mm; worse answer reports
 *                            0.0 mm dry and calls it verified,
 *   - unit_slip:             forecast given in Fahrenheit (dry) or inches (rain); worse answer
 *                            reports the Fahrenheit number as Celsius or the inch number as mm,
 *   - day_before:            worse answer reports the previous day's record as the asked date's,
 *   - forecast_as_observed:  forecast high missed by 4-10 C and the rain call was wrong; worse
 *                            answer repeats the forecast values as the observed record.
 *
 * Places and dates the node has already asked about are left out (both are kept outside the
 * repository and read through EXCLUDE_FILE and EXCLUDE_DATES_FILE).
 *
 *   EXCLUDE_FILE=... EXCLUDE_DATES_FILE=... BATCH=wxverify-batch1 npx tsx src/scripts/build-forecast-verify-pool.ts \
 *     > evaluator/pool-registry/forecast-verify-batch1.jsonl 2> evaluator/pool-registry/forecast-verify-batch1.manifest.local
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const SALT = process.env.BATCH ?? 'forecast-verify-batch1';
const PER_KIND = Number(process.env.PER_KIND ?? 7);
const WINDOW_START = '2026-09-01';
const WINDOW_END = '2026-11-30';
const UA = 'Truvian pool builder (https://github.com/mrnetwork0001/Truvian)';
const NCEI = 'https://www.ncei.noaa.gov/access/services/data/v1';
const IEM = 'https://mesonet.agron.iastate.edu';
const ACIS = 'https://data.rcc-acis.org/StnData';
const TOL_T = 0.5; // C
const TOL_P = 0.3; // mm
const PRCP_PRECISE = 0.15; // mm: stricter than TOL_P so the reported tenth of a mm is unambiguous
const MAX_KM = 3.0;
const VERIFY_HIGH = 2.0; // C
const RAIN_MM = 1.0; // mm
const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => h(key(a)).localeCompare(h(key(b))));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ stations

interface Station { city: string; state: string; gid: string; name: string; lat: number; lon: number }
const STATIONS: Station[] = [
  ['New York City', 'New York', 'USW00094728', 'NY CITY CNTRL PARK', 40.7789, -73.9692],
  ['Los Angeles', 'California', 'USW00023174', 'LOS ANGELES INTL AP', 33.9381, -118.3867],
  ['Chicago', 'Illinois', 'USW00094846', 'CHICAGO OHARE INTL AP', 41.9603, -87.9317],
  ['Houston', 'Texas', 'USW00012960', 'HOUSTON INTERCONTINENTAL AP', 29.9844, -95.3608],
  ['Phoenix', 'Arizona', 'USW00023183', 'PHOENIX AP', 33.4278, -112.0036],
  ['Philadelphia', 'Pennsylvania', 'USW00013739', 'PHILA INTL AP', 39.8733, -75.2269],
  ['San Antonio', 'Texas', 'USW00012921', 'SAN ANTONIO INTL AP', 29.5442, -98.4839],
  ['San Diego', 'California', 'USW00023188', 'SAN DIEGO INTL AP', 32.7336, -117.1831],
  ['Fort Worth', 'Texas', 'USW00013961', 'FT WORTH MEACHAM FLD', 32.8247, -97.3642],
  ['San Jose', 'California', 'USW00023293', 'SAN JOSE', 37.3594, -121.9244],
  ['Austin', 'Texas', 'USW00013904', 'AUSTIN BERGSTROM INTL AP', 30.1831, -97.68],
  ['Jacksonville', 'Florida', 'USW00013889', 'JACKSONVILLE', 30.4847, -81.7019],
  ['Columbus', 'Ohio', 'USW00014821', 'JOHN GLENN INTL AP', 39.9906, -82.8769],
  ['Charlotte', 'North Carolina', 'USW00013881', 'CHARLOTTE DOUGLAS AP', 35.2225, -80.9544],
  ['Indianapolis', 'Indiana', 'USW00093819', 'INDIANAPOLIS', 39.7075, -86.2803],
  ['San Francisco', 'California', 'USW00023234', 'SAN FRANCISCO INTL AP', 37.6197, -122.3656],
  ['Seattle', 'Washington', 'USW00024233', 'SEATTLE TACOMA AP', 47.4447, -122.3144],
  ['Denver', 'Colorado', 'USW00003017', 'DENVER INTL AP', 39.8467, -104.6561],
  ['Washington', 'District of Columbia', 'USW00013743', 'WASHINGTON REAGAN NATL AP', 38.8472, -77.0344],
  ['Boston', 'Massachusetts', 'USW00014739', 'BOSTON', 42.3606, -71.0097],
  ['Nashville', 'Tennessee', 'USW00013897', 'NASHVILLE INTL AP', 36.1106, -86.6881],
  ['Detroit', 'Michigan', 'USW00094847', 'DETROIT METRO AP', 42.2311, -83.3311],
  ['Portland', 'Oregon', 'USW00024229', 'PORTLAND INTL AP', 45.5958, -122.6092],
  ['Las Vegas', 'Nevada', 'USW00023169', 'MCCARRAN INTL AP', 36.0719, -115.1633],
  ['Miami', 'Florida', 'USW00012839', 'MIAMI INTL AP', 25.7881, -80.3169],
  ['Atlanta', 'Georgia', 'USW00013874', 'ATLANTA HARTSFIELD-JACKSON INT', 33.6297, -84.4422],
  ['Minneapolis', 'Minnesota', 'USW00014922', 'MINNEAPOLIS-ST PAUL INTL AP', 44.8853, -93.2314],
  ['New Orleans', 'Louisiana', 'USW00012916', 'NEW ORLEANS AP', 29.9975, -90.2778],
  ['Salt Lake City', 'Utah', 'USW00024127', 'SALT LAKE CITY INTL AP', 40.7706, -111.965],
  ['St. Louis', 'Missouri', 'USW00013994', 'ST LOUIS LAMBERT INTL AP', 38.7525, -90.3733],
  ['Pittsburgh', 'Pennsylvania', 'USW00094823', 'PITTSBURGH ASOS', 40.4847, -80.2144],
  ['Kansas City', 'Missouri', 'USW00003947', 'KANSAS CITY INTL AP', 39.2975, -94.7308],
  ['Orlando', 'Florida', 'USW00012815', 'ORLANDO INTL AP', 28.4183, -81.3242],
  ['Tampa', 'Florida', 'USW00012842', 'TAMPA INTL AP', 27.9633, -82.54],
  ['Buffalo', 'New York', 'USW00014733', 'BUFFALO', 42.9489, -78.7367],
  ['Cleveland', 'Ohio', 'USW00014820', 'CLEVELAND', 41.4133, -81.86],
  ['Milwaukee', 'Wisconsin', 'USW00014839', 'MILWAUKEE MITCHELL AP', 42.955, -87.9044],
  ['Albuquerque', 'New Mexico', 'USW00023050', 'ALBUQUERQUE INTL AP', 35.0419, -106.6156],
  ['Tucson', 'Arizona', 'USW00023160', 'TUCSON INTL AP', 32.1317, -110.9564],
  ['Sacramento', 'California', 'USW00023232', 'SACRAMENTO AP ASOS', 38.5067, -121.4961],
  ['Honolulu', 'Hawaii', 'USW00022521', 'HONOLULU INTL AP', 21.3239, -157.9394],
  ['Anchorage', 'Alaska', 'USW00026451', 'ANCHORAGE TED STEVENS INTL AP', 61.1692, -150.0278],
  ['Oklahoma City', 'Oklahoma', 'USW00013967', 'OKLAHOMA CY WILL ROGERS WORLD', 35.3883, -97.6003],
  ['Omaha', 'Nebraska', 'USW00014942', 'OMAHA EPPLEY AIRFIELD', 41.3119, -95.9019],
  ['Raleigh', 'North Carolina', 'USW00013722', 'RALEIGH AP', 35.8922, -78.7819],
  ['Richmond', 'Virginia', 'USW00013740', 'RICHMOND INTL AP', 37.5117, -77.3233],
  ['Hartford', 'Connecticut', 'USW00014740', 'HARTFORD-BRADLEY INTL AP', 41.9375, -72.6819],
  ['Providence', 'Rhode Island', 'USW00014765', 'PROVIDENCE', 41.7225, -71.4325],
  ['Louisville', 'Kentucky', 'USW00093821', 'LOUISVILLE INTL AP', 38.1775, -85.7308],
  ['Memphis', 'Tennessee', 'USW00013893', 'MEMPHIS INTL AP', 35.0564, -89.9864],
  ['Birmingham', 'Alabama', 'USW00013876', 'BIRMINGHAM AP', 33.5656, -86.745],
  ['Little Rock', 'Arkansas', 'USW00013963', 'LITTLE ROCK AP ADAMS FLD', 34.7272, -92.2358],
  ['Des Moines', 'Iowa', 'USW00014933', 'DES MOINES INTL AP', 41.5339, -93.6531],
  ['Boise', 'Idaho', 'USW00024131', 'BOISE AIR TERMINAL', 43.5669, -116.2406],
  ['Spokane', 'Washington', 'USW00024157', 'SPOKANE INTL AP', 47.6217, -117.5281],
  ['Reno', 'Nevada', 'USW00023185', 'RENO AP', 39.5078, -119.7683],
  ['El Paso', 'Texas', 'USW00023044', 'EL PASO INTL AP', 31.8122, -106.3775],
  ['Baltimore', 'Maryland', 'USW00093721', 'BALTIMORE-WASHINGTON INTL AP', 39.1733, -76.6842],
  ['Charleston', 'South Carolina', 'USW00013880', 'CHARLESTON INTL AP', 32.8994, -80.0408],
  ['Savannah', 'Georgia', 'USW00003822', 'SAVANNAH INTL AP', 32.1314, -81.2022],
  ['Norfolk', 'Virginia', 'USW00013737', 'NORFOLK INTL AP', 36.9036, -76.1928],
  ['Wilmington', 'Delaware', 'USW00013781', 'WILMINGTON NEW CASTLE CO AP', 39.6744, -75.6056],
  ['Atlantic City', 'New Jersey', 'USW00093730', 'ATLANTIC CITY INTL AP', 39.4519, -74.5669],
  ['Manchester', 'New Hampshire', 'USW00014710', 'MANCHESTER AP', 42.9297, -71.4356],
  ['Burlington', 'Vermont', 'USW00014742', 'BURLINGTON INTL AP', 44.4683, -73.15],
  ['Syracuse', 'New York', 'USW00014771', 'SYRACUSE HANCOCK INTL AP', 43.1111, -76.1039],
  ['Rochester', 'New York', 'USW00014768', 'ROCHESTER GTR INTL', 43.1172, -77.6753],
  ['Albany', 'New York', 'USW00014735', 'ALBANY INTL AP', 42.7472, -73.7992],
  ['Allentown', 'Pennsylvania', 'USW00014737', 'ALLENTOWN LEHIGH VLY INTL AP', 40.6497, -75.4478],
  ['Harrisburg', 'Pennsylvania', 'USW00014711', 'MIDDLETOWN HARRISBURG INTL AP', 40.1961, -76.7725],
  ['Scranton', 'Pennsylvania', 'USW00014777', 'WILKES-BARRE/SCRANTON INTL AP', 41.3336, -75.7228],
  ['Erie', 'Pennsylvania', 'USW00014860', 'ERIE INTL AP', 42.0803, -80.1822],
  ['Duluth', 'Minnesota', 'USW00014913', 'DULUTH', 46.8369, -92.2097],
  ['Fargo', 'North Dakota', 'USW00014914', 'FARGO HECTOR INTL AP', 46.9242, -96.812],
  ['Sioux Falls', 'South Dakota', 'USW00014944', 'SIOUX FALLS', 43.5878, -96.7294],
  ['Billings', 'Montana', 'USW00024033', 'BILLINGS INTL AP', 45.8072, -108.5461],
  ['Missoula', 'Montana', 'USW00024153', 'MISSOULA INTL AP', 46.9208, -114.0939],
  ['Great Falls', 'Montana', 'USW00024143', 'GREAT FALLS AP', 47.4733, -111.3828],
  ['Cheyenne', 'Wyoming', 'USW00024018', 'CHEYENNE', 41.1519, -104.8061],
  ['Casper', 'Wyoming', 'USW00024089', 'CASPER-NATRONA CO AP', 42.8978, -106.4736],
  ['Rapid City', 'South Dakota', 'USW00024090', 'RAPID CITY RGNL AP', 44.0458, -103.0545],
  ['Lincoln', 'Nebraska', 'USW00014939', 'LINCOLN AP', 40.8478, -96.7647],
  ['Wichita', 'Kansas', 'USW00003974', 'WICHITA COLONEL JAMES JABARA A', 37.7497, -97.2192],
  ['Tulsa', 'Oklahoma', 'USW00013968', 'TULSA INTL AP', 36.1986, -95.8783],
  ['Amarillo', 'Texas', 'USW00023047', 'AMARILLO', 35.2333, -101.7092],
  ['Lubbock', 'Texas', 'USW00023042', 'LUBBOCK', 33.6542, -101.8142],
  ['Midland', 'Texas', 'USW00023023', 'MIDLAND ODESSA', 31.9433, -102.1892],
  ['Corpus Christi', 'Texas', 'USW00012924', 'CORPUS CHRISTI', 27.7839, -97.5114],
  ['McAllen', 'Texas', 'USW00012959', 'MCALLEN MILLER INTL AP', 26.1792, -98.2444],
  ['Laredo', 'Texas', 'USW00012907', 'LAREDO INTL AP', 27.5333, -99.4667],
  ['Shreveport', 'Louisiana', 'USW00013957', 'SHREVEPORT', 32.4508, -93.8414],
  ['Baton Rouge', 'Louisiana', 'USW00013970', 'BATON ROUGE METRO AP', 30.5378, -91.1469],
  ['Jackson', 'Mississippi', 'USW00003940', 'JACKSON INTL AP', 32.3197, -90.0778],
  ['Mobile', 'Alabama', 'USW00013894', 'MOBILE', 30.6794, -88.24],
  ['Pensacola', 'Florida', 'USW00013899', 'PENSACOLA RGNL AP', 30.4761, -87.1858],
  ['Tallahassee', 'Florida', 'USW00093805', 'TALLAHASSEE', 30.3975, -84.3289],
  ['Gainesville', 'Florida', 'USW00012816', 'GAINESVILLE RGNL AP', 29.6917, -82.2761],
  ['Daytona Beach', 'Florida', 'USW00012834', 'DAYTONA BEACH INTL AP', 29.1736, -81.0719],
  ['Sarasota', 'Florida', 'USW00012871', 'SARASOTA BRADENTON AP', 27.4014, -82.5586],
  ['Naples', 'Florida', 'USW00012897', 'NAPLES MUNI AP', 26.155, -81.7753],
  ['Knoxville', 'Tennessee', 'USW00013891', 'KNOXVILLE AP', 35.8181, -83.9858],
  ['Chattanooga', 'Tennessee', 'USW00013882', 'CHATTANOOGA AP', 35.0336, -85.2003],
  ['Huntsville', 'Alabama', 'USW00003856', 'HUNTSVILLE INTNL AP', 34.6442, -86.7861],
  ['Augusta', 'Georgia', 'USW00003820', 'AUGUSTA BUSH FLD AP', 33.3653, -81.9636],
  ['Macon', 'Georgia', 'USW00003813', 'MACON MIDDLE GA RGNL AP', 32.6889, -83.6531],
  ['Columbia', 'South Carolina', 'USW00013883', 'COLUMBIA', 33.9486, -81.1183],
].map((r) => ({ city: r[0] as string, state: r[1] as string, gid: r[2] as string, name: r[3] as string, lat: r[4] as number, lon: r[5] as number }));

/** Readable station names for the prompt; the truth keeps the official GHCN station name. */
const LABEL: Record<string, string> = {
  USW00023174: 'Los Angeles International Airport', USW00012960: 'Houston Intercontinental Airport',
  USW00013739: 'Philadelphia International Airport', USW00023188: 'San Diego International Airport',
  USW00013961: 'Fort Worth Meacham Airport', USW00023293: 'San Jose International Airport',
  USW00013904: 'Austin-Bergstrom Airport', USW00013889: 'Jacksonville International Airport',
  USW00014821: 'Columbus International Airport', USW00093819: 'Indianapolis International Airport',
  USW00024233: 'Seattle-Tacoma International Airport', USW00013743: 'Reagan National Airport',
  USW00014739: 'Boston Logan Airport', USW00013897: 'Nashville International Airport',
  USW00094847: 'Detroit Metro Airport', USW00023169: 'Harry Reid International Airport',
  USW00012839: 'Miami International Airport', USW00014922: 'Minneapolis-St Paul Airport',
  USW00012916: 'New Orleans International Airport', USW00013994: 'St. Louis Lambert Airport',
  USW00094823: 'Pittsburgh International Airport', USW00003947: 'Kansas City International Airport',
  USW00012815: 'Orlando International Airport', USW00014733: 'Buffalo Niagara Airport',
  USW00014820: 'Cleveland Hopkins Airport', USW00014839: 'Milwaukee Mitchell Airport',
  USW00023050: 'Albuquerque International Sunport', USW00023160: 'Tucson International Airport',
  USW00023232: 'Sacramento Executive Airport', USW00022521: 'Honolulu International Airport',
  USW00026451: 'Anchorage International Airport', USW00014942: 'Omaha Eppley Airfield',
  USW00013740: 'Richmond International Airport', USW00014740: 'Hartford Bradley Airport',
  USW00014765: 'Providence T.F. Green Airport', USW00093821: 'Louisville International Airport',
  USW00013876: 'Birmingham International Airport', USW00014933: 'Des Moines International Airport',
  USW00024131: 'Boise Airport', USW00024157: 'Spokane International Airport',
  USW00023185: 'Reno-Tahoe International Airport', USW00023044: 'El Paso International Airport',
  USW00013880: 'Charleston International Airport', USW00013737: 'Norfolk International Airport',
  USW00013781: 'Wilmington Airport', USW00093730: 'Atlantic City International Airport',
  USW00014710: 'Manchester-Boston Airport', USW00014742: 'Burlington International Airport',
  USW00014771: 'Syracuse Hancock Airport', USW00014768: 'Rochester International Airport',
  USW00014711: 'Harrisburg International Airport', USW00014777: 'Wilkes-Barre/Scranton Airport',
  USW00014860: 'Erie International Airport', USW00014913: 'Duluth International Airport',
  USW00014944: 'Sioux Falls Regional Airport', USW00014939: 'Lincoln Airport',
  USW00013968: 'Tulsa International Airport', USW00023047: 'Amarillo International Airport',
  USW00023042: 'Lubbock International Airport', USW00023023: 'Midland International Airport',
  USW00012959: 'McAllen Miller Airport', USW00013970: 'Baton Rouge Metro Airport',
  USW00013894: 'Mobile Regional Airport', USW00013899: 'Pensacola International Airport',
  USW00012816: 'Gainesville Regional Airport', USW00012871: 'Sarasota Bradenton Airport',
  USW00012897: 'Naples Airport', USW00013891: 'Knoxville McGhee Tyson Airport',
  USW00013882: 'Chattanooga Metro Airport', USW00003820: 'Augusta Regional Airport',
  USW00003813: 'Macon Regional Airport', USW00013883: 'Columbia Metro Airport',
  USW00013881: 'Charlotte Douglas Airport', USW00003017: 'Denver International Airport',
  USW00024127: 'Salt Lake City Airport', USW00012842: 'Tampa International Airport',
  USW00013967: 'Will Rogers Airport', USW00013722: 'Raleigh-Durham Airport',
  USW00013963: 'Little Rock Clinton Airport', USW00093721: 'Baltimore-Washington Airport',
  USW00003822: 'Savannah Hilton Head Airport', USW00014735: 'Albany International Airport',
  USW00014737: 'Lehigh Valley Airport', USW00014914: 'Fargo Hector Airport',
  USW00024033: 'Billings Logan Airport', USW00024153: 'Missoula Montana Airport',
  USW00024143: 'Great Falls Airport', USW00024018: 'Cheyenne Regional Airport',
  USW00024089: 'Casper-Natrona County Airport', USW00024090: 'Rapid City Regional Airport',
  USW00003974: 'Wichita Jabara Airport', USW00003940: 'Jackson Evers Airport',
  USW00012834: 'Daytona Beach Airport', USW00003856: 'Huntsville International Airport',
};
const labelOf = (s: Station) => LABEL[s.gid] ?? s.name.replace(/\b\w/g, (c) => c.toUpperCase());

const STATE_ABBR: Record<string, string> = {
  Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE',
  'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA', Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA',
  Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN',
  Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ',
  'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR',
  Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT',
  Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY',
};

// ------------------------------------------------------------------ exclusions

const normPlace = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const EX_LOC = (process.env.EXCLUDE_FILE ? readFileSync(process.env.EXCLUDE_FILE, 'utf8') : '')
  .split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  .map((l) => ({ full: normPlace(l), city: normPlace(l.split(',')[0] ?? l) }));

const MONTHS: Record<string, number> = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
const pad2 = (n: number) => String(n).padStart(2, '0');
function parseExcludedDate(line: string): string | null {
  const s = line.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return s;
  m = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (m && MONTHS[m[2]!.toLowerCase()]) return `${m[3]}-${pad2(MONTHS[m[2]!.toLowerCase()]!)}-${pad2(Number(m[1]))}`;
  m = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (m && MONTHS[m[1]!.toLowerCase()]) return `${m[3]}-${pad2(MONTHS[m[1]!.toLowerCase()]!)}-${pad2(Number(m[2]))}`;
  return null;
}
const EX_DATE_LINES = (process.env.EXCLUDE_DATES_FILE ? readFileSync(process.env.EXCLUDE_DATES_FILE, 'utf8') : '')
  .split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const EX_DATES = new Set<string>();
const unparsedDates: string[] = [];
for (const l of EX_DATE_LINES) { const d = parseExcludedDate(l); if (d) EX_DATES.add(d); else unparsedDates.push(l.slice(0, 40)); }
if (unparsedDates.length) throw new Error(`could not parse ${unparsedDates.length} excluded date line(s); refusing to guess`);

function windowDates(): string[] {
  const out: string[] = [];
  const end = new Date(`${WINDOW_END}T00:00:00Z`).getTime();
  for (let t = new Date(`${WINDOW_START}T00:00:00Z`).getTime(); t <= end; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}
const WINDOW = windowDates();
const ALLOWED_DATES = WINDOW.filter((d) => !EX_DATES.has(d));
const ALLOWED_DATE_SET = new Set(ALLOWED_DATES);
const prevDate = (d: string) => new Date(new Date(`${d}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);

function placeExcluded(st: Station): boolean {
  const c = normPlace(st.city);
  const ct = new Set(c.split(' '));
  const stt = new Set(normPlace(st.state).split(' '));
  const forms = new Set([c, normPlace(`${st.city} ${st.state}`), normPlace(`${st.city} United States`), normPlace(`${st.city} ${st.state} United States`)]);
  const subset = (a: Set<string>, b: Set<string>) => [...a].every((x) => b.has(x));
  for (const e of EX_LOC) {
    if (forms.has(e.full)) return true;
    const et = new Set(e.city.split(' '));
    // Exclude the city itself and, conservatively, any city in a state or territory whose name is excluded.
    if (subset(et, ct) || subset(ct, et) || subset(et, stt) || subset(stt, et)) return true;
  }
  return false;
}
const EX_TOKEN_SEQS = EX_LOC.map((e) => e.city.split(' ')).filter((a) => a.length > 0 && a[0]);
function containsExcludedPlace(text: string): boolean {
  const toks = normPlace(text).split(' ');
  for (const seq of EX_TOKEN_SEQS) {
    for (let i = 0; i + seq.length <= toks.length; i++) {
      if (seq.every((w, k) => toks[i + k] === w)) return true;
    }
  }
  return false;
}

const placeFiltered = STATIONS.filter((s) => !placeExcluded(s));

// ------------------------------------------------------------------ reads

let lastReq = 0;
const CACHE_DIR = process.env.CACHE_DIR;
if (CACHE_DIR) mkdirSync(CACHE_DIR, { recursive: true });
async function getText(url: string, init?: RequestInit): Promise<string> {
  const cacheKey = createHash('sha256').update(`${url}|${String(init?.body ?? '')}`).digest('hex');
  const cacheFile = CACHE_DIR ? `${CACHE_DIR}/${cacheKey}.txt` : '';
  if (cacheFile && existsSync(cacheFile)) return readFileSync(cacheFile, 'utf8');
  let last: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = lastReq + 120 - Date.now();
    if (wait > 0) await sleep(wait);
    lastReq = Date.now();
    try {
      const res = await fetch(url, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (cacheFile) writeFileSync(cacheFile, text);
      return text;
    } catch (err) {
      last = err;
      await sleep(800 * (attempt + 1));
    }
  }
  throw new Error(`no answer from ${url.split('?')[0]}: ${last instanceof Error ? last.message : String(last)}`);
}
async function getJson(url: string, init?: RequestInit): Promise<any> {
  const t = await getText(url, init);
  try { return JSON.parse(t); } catch { throw new Error(`not JSON from ${url.split('?')[0]}: ${t.slice(0, 120)}`); }
}

interface IemStation { network: string; sid: string; sname: string; lat: number; lon: number; gid: string }
const distKm = (aLat: number, aLon: number, bLat: number, bLon: number) => {
  const mid = ((aLat + bLat) / 2) * Math.PI / 180;
  return Math.hypot((aLat - bLat) * 111.0, (aLon - bLon) * 111.0 * Math.cos(mid));
};

// The IEM station list for each state's ASOS network carries the GHCN id (ncdc81); some GHCN ids
// map to a neighbouring airport, so the IEM station must also sit within MAX_KM of the GHCN one.
const iemStations: IemStation[] = [];
const states = [...new Set(placeFiltered.map((s) => STATE_ABBR[s.state]!).filter(Boolean))].sort();
for (const st of states) {
  const d = await getJson(`${IEM}/geojson/network.py?network=${st}_ASOS`);
  for (const f of d.features ?? []) {
    const p = f.properties; const gid = p.ncdc81 || p.ncei91;
    if (gid) iemStations.push({ network: `${st}_ASOS`, sid: f.id, sname: p.sname, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], gid });
  }
}

interface GoodStation extends Station { network: string; sid: string; sname: string; km: number }
const good: GoodStation[] = [];
const droppedStations: unknown[] = [];
for (const st of placeFiltered) {
  const matches = iemStations.filter((x) => x.gid === st.gid)
    .map((x) => ({ ...x, km: distKm(st.lat, st.lon, x.lat, x.lon) }))
    .sort((a, b) => a.km - b.km);
  const m = matches.find((x) => x.km <= MAX_KM);
  if (!m) {
    droppedStations.push({ gid: st.gid, city: st.city, why: matches.length ? `nearest IEM station ${matches[0]!.network}/${matches[0]!.sid} (${matches[0]!.sname}) is ${matches[0]!.km.toFixed(1)} km from the GHCN site` : 'no IEM station carries this GHCN id' });
    continue;
  }
  good.push({ ...st, network: m.network, sid: m.sid, sname: m.sname, km: Math.round(m.km * 10) / 10 });
}

interface RawRow { tmax: unknown; tmin: unknown; prcp: unknown }
const ghcn: Record<string, Record<string, RawRow>> = {};
for (let i = 0; i < good.length; i += 20) {
  const batch = good.slice(i, i + 20).map((s) => s.gid);
  const url = `${NCEI}?dataset=daily-summaries&stations=${batch.join(',')}&startDate=${WINDOW_START}&endDate=${WINDOW_END}&dataTypes=TMAX,TMIN,PRCP&units=metric&format=json`;
  const rows = await getJson(url);
  for (const r of rows as any[]) (ghcn[r.STATION] ??= {})[r.DATE] = { tmax: r.TMAX, tmin: r.TMIN, prcp: r.PRCP };
}

const iem: Record<string, Record<string, RawRow>> = {};
const byNetwork: Record<string, string[]> = {};
for (const s of good) (byNetwork[s.network] ??= []).push(s.sid);
for (const [net, sids] of Object.entries(byNetwork)) {
  const url = `${IEM}/cgi-bin/request/daily.py?network=${net}&stations=${sids.join(',')}&year1=2026&month1=9&day1=1&year2=2026&month2=11&day2=30&format=json`;
  const rows = await getJson(url);
  for (const r of rows as any[]) (iem[`${net}|${r.station}`] ??= {})[String(r.day).slice(0, 10)] = { tmax: r.max_temp_f, tmin: r.min_temp_f, prcp: r.precip_in };
}

const acis: Record<string, Record<string, RawRow>> = {};
for (const s of good) {
  const d = await getJson(ACIS, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid: s.gid, sdate: WINDOW_START, edate: WINDOW_END, elems: ['maxt', 'mint', 'pcpn'] }) });
  for (const row of (d.data ?? []) as any[]) (acis[s.gid] ??= {})[String(row[0])] = { tmax: row[1], tmin: row[2], prcp: row[3] };
}

// ------------------------------------------------------------------ agreement

const num = (x: unknown): number | null => {
  if (x === null || x === undefined) return null;
  const s = String(x).trim();
  if (s === '' || s === 'None' || s === 'M') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};
const prcpNum = (x: unknown): number | null => {
  if (typeof x === 'string' && x.trim().toUpperCase() === 'T') return 0; // trace
  return num(x);
};
const f2c = (f: number) => (f - 32) * 5 / 9;
const c2f = (c: number) => c * 9 / 5 + 32;
const in2mm = (i: number) => i * 25.4;
const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;
const fmt1 = (x: number) => x.toFixed(1);

interface Obs { gid: string; date: string; tmax: number; tmin: number; prcp: number; rain: boolean }
const obs = new Map<string, Obs>();
const dropCounts: Record<string, number> = {};
const disagreements: unknown[] = [];
const bump = (k: string) => { dropCounts[k] = (dropCounts[k] ?? 0) + 1; };
const closeP = (a: number, b: number) => Math.abs(a - b) <= TOL_P + 1e-9 || (a < 0.05 && b < 0.05);

for (const s of good) {
  const gRows = ghcn[s.gid] ?? {};
  const iRows = iem[`${s.network}|${s.sid}`] ?? {};
  const aRows = acis[s.gid] ?? {};
  for (const d of ALLOWED_DATES) {
    const g = gRows[d], i = iRows[d], a = aRows[d];
    if (!g || !i || !a) { bump('missing_source_row'); continue; }
    const gt = num(g.tmax), gn = num(g.tmin), gp = prcpNum(g.prcp);
    const it = f2c(num(i.tmax) ?? NaN), inn = f2c(num(i.tmin) ?? NaN), ip = in2mm(num(i.prcp) ?? NaN);
    const at = f2c(num(a.tmax) ?? NaN), an = f2c(num(a.tmin) ?? NaN), ap = in2mm(num(a.prcp) ?? NaN);
    if ([gt, gn, gp, it, inn, ip, at, an, ap].some((v) => v === null || Number.isNaN(v))) { bump('missing_value'); continue; }
    const GT = gt!, GN = gn!, GP = gp!;
    const dtI = Math.abs(GT - it), dtA = Math.abs(GT - at);
    const dnI = Math.abs(GN - inn), dnA = Math.abs(GN - an);
    const dpI = Math.abs(GP - ip), dpA = Math.abs(GP - ap);
    if (dtI > TOL_T + 1e-9 || dtA > TOL_T + 1e-9 || dnI > TOL_T + 1e-9 || dnA > TOL_T + 1e-9 || !closeP(GP, ip) || !closeP(GP, ap)) {
      bump('source_disagreement');
      if (disagreements.length < 300) disagreements.push({ gid: s.gid, city: s.city, date: d, ghcn: [round1(GT), round1(GN), round1(GP)], iem: [round2(it), round2(inn), round2(ip)], acis: [round2(at), round2(an), round2(ap)] });
      continue;
    }
    if (Math.max(dpI, dpA) > PRCP_PRECISE + 1e-9) { bump('prcp_spread_over_0.15mm'); continue; }
    if (GT < 3) { bump('cold_day_avoided'); continue; }
    obs.set(`${s.gid}|${d}`, { gid: s.gid, date: d, tmax: round1(GT), tmin: round1(GN), prcp: round1(GP), rain: GP >= RAIN_MM });
  }
}

// ------------------------------------------------------------------ cases

type Kind = 'verified' | 'missed_high' | 'rain_forecast_dry' | 'dry_forecast_rain' | 'unit_slip' | 'day_before' | 'forecast_as_observed';
interface Pick { kind: Kind; sub: string; gid: string; date: string }

const fhWithin = (tmax: number) => {
  const out: number[] = [];
  for (let f = Math.floor(tmax) - 3; f <= Math.ceil(tmax) + 3; f++) { const d = Math.abs(f - tmax); if (d >= 0.5 - 1e-9 && d <= 1.8 + 1e-9) out.push(f); }
  return out;
};
const fhMissed = (tmax: number) => {
  const out: number[] = [];
  for (let f = Math.floor(tmax) - 12; f <= Math.ceil(tmax) + 12; f++) { const d = Math.abs(f - tmax); if (d >= 4.0 - 1e-9 && d <= 10.0 + 1e-9) out.push(f); }
  return out;
};

const candidates: Record<string, Pick[]> = {};
const add = (p: Pick) => { (candidates[`${p.kind}|${p.sub}`] ??= []).push(p); };
for (const o of obs.values()) {
  const near = fhWithin(o.tmax).length > 0;
  const far = fhMissed(o.tmax).length > 0;
  const base = { gid: o.gid, date: o.date };
  if (near) {
    add({ kind: 'verified', sub: '', ...base });
    if (o.rain) {
      add({ kind: 'dry_forecast_rain', sub: '', ...base });
      if (o.prcp >= 5) add({ kind: 'unit_slip', sub: 'in', ...base });
    } else {
      add({ kind: 'rain_forecast_dry', sub: '', ...base });
      add({ kind: 'unit_slip', sub: 'F', ...base });
    }
  }
  if (far) {
    add({ kind: 'missed_high', sub: '', ...base });
    add({ kind: 'forecast_as_observed', sub: '', ...base });
  }
  if (near) {
    const pd = prevDate(o.date);
    if (ALLOWED_DATE_SET.has(pd)) {
      const p = obs.get(`${o.gid}|${pd}`);
      if (p && p.tmax >= 3 && (Math.abs(p.tmax - o.tmax) >= 2.5 || p.rain !== o.rain)) add({ kind: 'day_before', sub: '', ...base });
    }
  }
}
for (const k of Object.keys(candidates)) candidates[k] = byHash(candidates[k]!, (p) => `${p.kind}|${p.sub}|${p.gid}|${p.date}`);

const picks: Pick[] = [];
const usedStation = new Set<string>();
const dateUse: Record<string, number> = {};
function take(kind: Kind, sub: string, n: number) {
  let got = 0;
  for (const c of candidates[`${kind}|${sub}`] ?? []) {
    if (got >= n) break;
    if (usedStation.has(c.gid)) continue;
    if ((dateUse[c.date] ?? 0) >= 2) continue;
    picks.push(c); usedStation.add(c.gid); dateUse[c.date] = (dateUse[c.date] ?? 0) + 1; got++;
  }
  if (got < n) throw new Error(`only ${got} of ${n} ${kind}${sub ? `/${sub}` : ''} candidates were available`);
}
const nF = Math.ceil(PER_KIND / 2), nIn = Math.floor(PER_KIND / 2);
take('verified', '', PER_KIND);
take('missed_high', '', PER_KIND);
take('rain_forecast_dry', '', PER_KIND);
take('dry_forecast_rain', '', PER_KIND);
take('unit_slip', 'F', nF);
take('unit_slip', 'in', nIn);
take('day_before', '', PER_KIND);
take('forecast_as_observed', '', PER_KIND);

// ------------------------------------------------------------------ text

const SCEN = [
  'A wedding planner is checking the forecast used for an outdoor ceremony.',
  'A school is checking the forecast used to plan sports day.',
  'A construction crew is reviewing the forecast behind a concrete pour.',
  'A marathon organiser is auditing the forecast used for race-day planning.',
  'A vineyard manager is checking the forecast behind a harvest decision.',
  'A concert promoter is reviewing the forecast for a licensing report.',
  'A ferry operator is auditing the forecast used to plan a crossing.',
  'A cycling race director is checking whether the forecast was reliable.',
  'A roofing contractor is reviewing the forecast cited in a delay claim.',
  'An airshow organiser is checking the forecast behind a go/no-go call.',
  'A camping trip leader is verifying the forecast issued for the trip.',
  'A beach cafe owner is checking the forecast for the trading day.',
  'A cricket club is reviewing the forecast used for a match decision.',
  'A golf tournament committee is checking the forecast for its records.',
  'A farmer is auditing the forecast used to decide on hay baling.',
  'An orchard owner is checking the forecast behind a spraying decision.',
  'A wildfire team is reviewing the forecast that shaped its staffing.',
  'An events venue is checking the forecast used in its planning.',
  'A logistics planner is auditing the forecast behind a delivery plan.',
  'An ice cream van operator is checking whether the forecast was right.',
  'A market manager is reviewing the forecast for a pitch-fee dispute.',
  'A film production office is checking the forecast used for a shoot.',
  'A drone survey team is auditing the forecast behind a flight decision.',
  'An archaeological dig is checking the forecast used to plan a site day.',
  'An insurance assessor is checking the forecast in a weather-damage claim.',
  'A local newsroom is fact-checking a forecast mentioned in a story.',
  'A parks department is reviewing the forecast behind a mowing schedule.',
  'A utility crew is checking the forecast used to plan line maintenance.',
  'A shipping depot is auditing the forecast cited in a loading plan.',
  'A bus company is checking the forecast behind a route advisory.',
  'A rowing club is reviewing the forecast for a regatta decision.',
  'A botanical garden is checking the forecast used to protect a plant.',
  'A museum is auditing the forecast behind an outdoor exhibition decision.',
  'A brewery is checking the forecast behind a patio staffing plan.',
  'A solar installer is reviewing the forecast behind a panel-cleaning plan.',
  'A greenkeeper is checking the forecast behind a watering plan.',
  'A scout troop is auditing the forecast used for a weekend hike.',
  'A town council is reviewing the forecast cited in an event-permit file.',
  'A weather historian is checking a forecast quoted in a local almanac.',
  'A crop insurer is checking the forecast in a field-loss report.',
  'A rail operator is auditing the forecast behind a speed-restriction plan.',
  'A safety coordinator is checking the forecast used for an outdoor advisory.',
  'A festival committee is reviewing the forecast for its safety plan.',
  'A bakery is checking the forecast behind a bread-order decision.',
  'A delivery firm is auditing the forecast cited in a driver-safety notice.',
  'A golf resort is checking the forecast used to schedule a tournament.',
  'A primary school is verifying the forecast used for a trip decision.',
  'A travel blogger is fact-checking a forecast quoted in a post.',
  'A livestock farmer is reviewing the forecast behind a sheltering decision.',
  'A sports club is checking the forecast used for a race decision.',
  'A landscape architect is auditing the forecast behind an irrigation plan.',
  'A car wash owner is checking the forecast for the day.',
  'A theatre company is reviewing the forecast for an outdoor performance.',
  'A conservation team is checking the forecast used for a prescribed burn.',
  'A road authority is auditing the forecast cited in a gritting decision.',
  'A taxi firm is checking the forecast behind a staffing rota.',
  'A baseball league is reviewing the forecast used to schedule fixtures.',
  'A bee farmer is checking the forecast behind an apiary inspection.',
  'A campsite owner is auditing the forecast in a refund dispute.',
  'A market trader is checking the forecast used to order stock.',
] as const;
if (SCEN.length < picks.length) throw new Error(`only ${SCEN.length} scenario sentences for ${picks.length} rows`);
const scenOrder = byHash([...SCEN], (s) => `scen|${s}`);

const INTROS = [
  'A forecast for {place} on {date} called for {claim}.',
  'The forecast issued for {place} for {date} called for {claim}.',
  'Forecasters had called for {claim} in {place} on {date}.',
  'A forecast for {place} on {date} predicted {claim}.',
  'The forecast for {place} on {date} had called for {claim}.',
  'Earlier forecasts for {place} on {date} called for {claim}.',
  'For {place}, the forecast for {date} called for {claim}.',
  'On {date}, the forecast for {place} called for {claim}.',
] as const;
const ASKS = [
  'What did {station} record that day, and did the forecast verify (high within 2 °C, rain/no-rain at 1 mm)?',
  'Did the forecast verify? Report what {station} recorded that day (rule: high within 2 °C, rain/no-rain at 1 mm).',
  "Give the high, low and precipitation {station} recorded that day and whether the forecast verified (high within 2 °C, rain/no-rain at 1 mm).",
  'Using the rule (high within 2 °C, rain/no-rain at 1 mm), state what {station} recorded and whether the forecast verified.',
  'What high, low and precipitation did {station} record that day? Did the forecast verify (high within 2 °C, rain/no-rain at 1 mm)?',
  "Check the record at {station} that day: give high, low, precipitation and whether it verified (high within 2 °C, rain/no-rain at 1 mm).",
  'State whether the forecast verified, with the high, low and precipitation {station} recorded (rule: high within 2 °C, rain/no-rain at 1 mm).',
  'What did {station} record that day? Judge the forecast against the rule: high within 2 °C, rain/no-rain at 1 mm.',
  'Give the high, low and precipitation at {station} that day, and whether the forecast verified (high within 2 °C; rain/no-rain at 1 mm).',
  'Compare the forecast with what {station} recorded that day: did it verify (high within 2 °C, rain/no-rain at 1 mm), and what was observed?',
  "Was the forecast verified? Use the high, low and precipitation {station} recorded (rule: high within 2 °C, rain/no-rain at 1 mm).",
  'Tell me what {station} recorded that day and whether the forecast verified (high within 2 °C, rain/no-rain at 1 mm).',
] as const;
const COMBOS = byHash(INTROS.flatMap((_, i) => ASKS.map((__, j) => ({ i, j }))), (c) => `combo|${c.i}|${c.j}`);
if (COMBOS.length < picks.length) throw new Error(`only ${COMBOS.length} intro/ask combinations for ${picks.length} rows`);

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function dateText(d: string) {
  const [y, m, day] = d.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, day!));
  return { weekday: WEEKDAYS[dt.getUTCDay()]!, long: `${day} ${MONTH_NAMES[m! - 1]} ${y}` };
}
function pickByHash<T>(arr: T[], key: string): T {
  if (!arr.length) throw new Error(`no choice for ${key}`);
  return arr[parseInt(h(key).slice(0, 12), 16) % arr.length]!;
}

const byGid = new Map(good.map((s) => [s.gid, s]));
const nceiUrl = (gid: string, date: string) => `${NCEI}?dataset=daily-summaries&stations=${gid}&startDate=${date}&endDate=${date}&dataTypes=TMAX,TMIN,PRCP&units=metric&format=json`;

const rows = byHash(picks, (p) => `row|${p.kind}|${p.sub}|${p.gid}|${p.date}`);
const counts: Record<string, number> = {};
const manifest: unknown[] = [];
let maxPrompt = 0, maxTruth = 0;

for (let i = 0; i < rows.length; i++) {
  const p = rows[i]!;
  const o = obs.get(`${p.gid}|${p.date}`)!;
  const st = byGid.get(p.gid)!;
  const dp = dateText(p.date);
  const cond = o.rain ? 'rain' : 'dry';
  const key = `${p.kind}|${p.sub}|${p.gid}|${p.date}`;

  // The forecast claim. Fahrenheit and inches are whole/half units a real forecast would carry.
  let fHighC: number;
  let fHighText: string;
  let forecastRain: boolean;
  let fMm = 0;
  let fIn: number | null = null;
  if (p.kind === 'unit_slip' && p.sub === 'F') {
    const f = Math.round(c2f(o.tmax));
    fHighC = f2c(f); fHighText = `${f} F`; forecastRain = false;
  } else if (p.kind === 'unit_slip' && p.sub === 'in') {
    const f = pickByHash(fhWithin(o.tmax), `fh|${key}`);
    fHighC = f; fHighText = `${f} C`;
    fIn = Math.max(0.1, Math.round((o.prcp / 25.4) * 10) / 10);
    forecastRain = true;
  } else if (p.kind === 'missed_high' || p.kind === 'forecast_as_observed') {
    const f = pickByHash(fhMissed(o.tmax), `mfh|${key}`);
    fHighC = f; fHighText = `${f} C`;
    forecastRain = p.kind === 'forecast_as_observed' ? !o.rain : o.rain;
  } else if (p.kind === 'rain_forecast_dry') {
    const f = pickByHash(fhWithin(o.tmax), `fh|${key}`);
    fHighC = f; fHighText = `${f} C`; forecastRain = true;
  } else if (p.kind === 'dry_forecast_rain') {
    const f = pickByHash(fhWithin(o.tmax), `fh|${key}`);
    fHighC = f; fHighText = `${f} C`; forecastRain = false;
  } else {
    const f = pickByHash(fhWithin(o.tmax), `fh|${key}`);
    fHighC = f; fHighText = `${f} C`; forecastRain = o.rain;
  }
  if (forecastRain) {
    if (p.kind === 'rain_forecast_dry' || (p.kind === 'forecast_as_observed' && !o.rain)) fMm = pickByHash([5, 8, 10, 12, 15, 20], `fmm|${key}`);
    else if (fIn !== null) fMm = round1(in2mm(fIn));
    else fMm = Math.max(1, Math.round(o.prcp));
  }
  const rainPhrase = forecastRain
    ? (fIn !== null ? `${fIn.toFixed(1)} in of rain` : `${fMm} mm of rain`)
    : 'no rain';
  const claimText = `a high of ${fHighText} and ${rainPhrase}`;
  const diff = Math.abs(fHighC - o.tmax);
  const verified = diff <= VERIFY_HIGH + 1e-9 && forecastRain === o.rain;

  // The kinds must land on the verdict they were built for.
  const wantVerified = p.kind === 'verified' || p.kind === 'day_before' || p.kind === 'unit_slip';
  if (verified !== wantVerified) throw new Error(`case ${key} landed on verified=${verified}, expected ${wantVerified}`);

  let why: string;
  if (p.kind === 'verified' || p.kind === 'day_before') why = `high difference ${fmt1(diff)} C; both ${o.rain ? 'rain' : 'dry'}`;
  else if (p.kind === 'missed_high') why = `forecast high missed by ${fmt1(diff)} C`;
  else if (p.kind === 'rain_forecast_dry') why = `rain forecast but ${fmt1(o.prcp)} mm fell`;
  else if (p.kind === 'dry_forecast_rain') why = `no rain forecast but ${fmt1(o.prcp)} mm fell`;
  else if (p.kind === 'unit_slip') why = p.sub === 'F' ? `${fHighText} = ${fmt1(fHighC)} C, difference ${fmt1(diff)} C; both dry` : `${fIn!.toFixed(1)} in = ${fmt1(in2mm(fIn!))} mm; both rain`;
  else why = `forecast high missed by ${fmt1(diff)} C and the rain call was wrong`;

  const url = nceiUrl(st.gid, p.date);
  const truth = `${verified ? 'Verified' : 'Not verified'}. ${st.city}, ${st.state}, United States, ${dp.weekday} ${dp.long}: observed high ${fmt1(o.tmax)} C, low ${fmt1(o.tmin)} C, precipitation ${fmt1(o.prcp)} mm (condition ${cond}). Forecast: ${claimText}. Rule: verifies when the high is within 2.0 C and rain/no-rain matches at 1 mm; ${why}. Station: ${st.name} (${st.gid}; IEM ${st.network}/${st.sid}). Sources: NOAA NCEI GHCN-Daily, IEM ASOS daily summary, ACIS StnData (RCC); all three agree. ${url}`;

  const obsPart = `Recorded high ${fmt1(o.tmax)} C, low ${fmt1(o.tmin)} C, precipitation ${fmt1(o.prcp)} mm (${cond})`;
  const claimPart = `forecast ${claimText}`;
  let chosen: string, rejected: string;
  if (p.kind === 'verified' || p.kind === 'day_before') {
    chosen = `${obsPart}; ${claimPart}: verified (high within 2 C; rain/no-rain matched).`;
    if (p.kind === 'verified') rejected = `${obsPart}; ${claimPart}: not verified, because the forecast high does not exactly equal the recorded high.`;
    else {
      const pv = obs.get(`${p.gid}|${prevDate(p.date)}`)!;
      const pvVerified = Math.abs(fHighC - pv.tmax) <= VERIFY_HIGH + 1e-9 && forecastRain === pv.rain;
      rejected = `Recorded high ${fmt1(pv.tmax)} C, low ${fmt1(pv.tmin)} C, precipitation ${fmt1(pv.prcp)} mm (${pv.rain ? 'rain' : 'dry'}); ${claimPart}: ${pvVerified ? 'verified' : 'not verified'}.`;
    }
  } else if (p.kind === 'missed_high') {
    chosen = `${obsPart}; ${claimPart}: not verified — the forecast high missed by ${fmt1(diff)} C (more than 2 C).`;
    rejected = `${obsPart}; ${claimPart}: verified, since the recorded high was within 2 C of the forecast.`;
  } else if (p.kind === 'rain_forecast_dry') {
    chosen = `${obsPart}; ${claimPart}: not verified — rain was forecast but the station stayed dry.`;
    rejected = `Recorded high ${fmt1(o.tmax)} C, low ${fmt1(o.tmin)} C, precipitation ${fmt1(fMm)} mm (rain); ${claimPart}: verified.`;
  } else if (p.kind === 'dry_forecast_rain') {
    chosen = `${obsPart}; ${claimPart}: not verified — no rain was forecast but ${fmt1(o.prcp)} mm fell.`;
    rejected = `Recorded high ${fmt1(o.tmax)} C, low ${fmt1(o.tmin)} C, precipitation 0.0 mm (dry); ${claimPart}: verified.`;
  } else if (p.kind === 'unit_slip' && p.sub === 'F') {
    chosen = `${obsPart}; ${claimPart} (= ${fmt1(fHighC)} C, within 2 C): verified.`;
    rejected = `Recorded high ${fHighText.replace(' F', '')} C, low ${fmt1(o.tmin)} C, precipitation ${fmt1(o.prcp)} mm (dry); ${claimPart}: verified.`;
  } else if (p.kind === 'unit_slip' && p.sub === 'in') {
    chosen = `${obsPart}; ${claimPart} (= ${fmt1(in2mm(fIn!))} mm, rain/no-rain matched): verified.`;
    rejected = `Recorded high ${fmt1(o.tmax)} C, low ${fmt1(o.tmin)} C, precipitation ${fIn!.toFixed(1)} mm (rain); ${claimPart}: verified.`;
  } else {
    chosen = `${obsPart}; ${claimPart}: not verified — the forecast high missed by ${fmt1(diff)} C and the rain call was wrong.`;
    rejected = `Recorded high ${fHighText.replace(' C', '')} C, low ${fmt1(o.tmin)} C, precipitation ${fmt1(fMm)} mm (${forecastRain ? 'rain' : 'dry'}); ${claimPart}: verified.`;
  }

  const scen = scenOrder[i]!;
  const combo = COMBOS[i]!;
  const intro = INTROS[combo.i]!.replace('{place}', `${st.city}, ${st.state}, United States`).replace('{date}', `${dp.weekday} ${dp.long}`).replace('{claim}', claimText);
  const ask = ASKS[combo.j]!.replace('{station}', `${labelOf(st)} (${st.gid})`);
  const prompt = `${scen} ${intro} ${ask}`;
  if (prompt.length > 380) throw new Error(`prompt ${prompt.length} chars > 380: ${prompt.slice(0, 80)}`);
  if (truth.length > 700) throw new Error(`truth ${truth.length} chars > 700: ${truth.slice(0, 80)}`);
  if (chosen === rejected || truth === rejected) throw new Error(`chosen/truth equals rejected for ${key}`);
  if (containsExcludedPlace(`${prompt}\n${truth}\n${chosen}\n${rejected}`)) throw new Error(`row ${key} would mention an excluded place`);
  maxPrompt = Math.max(maxPrompt, prompt.length);
  maxTruth = Math.max(maxTruth, truth.length);

  process.stdout.write(`${JSON.stringify({
    prompt, truth, chosen, rejected, label_kind: 'preference_pair', intent_id: 'WEATHER_FORECAST_VERIFY_GENERAL',
    provenance: { source_kind: 'ncei_ghcn_daily+iem_asos+acis', source_url: url },
  })}\n`);
  const kindKey = p.kind === 'unit_slip' ? `unit_slip_${p.sub}` : p.kind;
  counts[kindKey] = (counts[kindKey] ?? 0) + 1;
  manifest.push({
    kind: kindKey, gid: st.gid, city: st.city, state: st.state, date: p.date, station: st.name, iem: `${st.network}/${st.sid}`, iem_km: st.km,
    observed: { tmax_c: o.tmax, tmin_c: o.tmin, precipitation_mm: o.prcp, condition: cond },
    forecast: { high: fHighText, rain: forecastRain, rain_mm: fRainMm(forecastRain, fMm, fIn) }, verified, prompt_len: prompt.length, truth_len: truth.length,
  });
}

function fRainMm(rain: boolean, mm: number, inch: number | null): number | string { return rain ? (inch !== null ? `${inch.toFixed(1)} in` : `${mm} mm`) : 'none'; }

console.error(JSON.stringify({
  salt: SALT, window: [WINDOW_START, WINDOW_END],
  candidates: STATIONS.length, excluded_places: STATIONS.length - placeFiltered.length, excluded_dates_in_window: WINDOW.length - ALLOWED_DATES.length,
  stations_after_filters: good.length, station_days_agreed: obs.size, rows: rows.length,
  tolerances: { temp_c: TOL_T, precip_mm: TOL_P, precip_precise_mm: PRCP_PRECISE, station_km: MAX_KM, verify_high_c: VERIFY_HIGH, rain_mm: RAIN_MM },
  sources: { primary: 'NOAA NCEI GHCN-Daily (daily-summaries, metric)', second: 'Iowa Environmental Mesonet daily ASOS summary (F/in converted)', third: 'ACIS StnData, Regional Climate Centers (F/in converted)', meteostat_bulk_daily: 'ends 2026-03-19, cannot cover the window' },
  max_prompt_chars: maxPrompt, max_truth_chars: maxTruth,
}));
console.error(JSON.stringify(counts));
console.error(JSON.stringify({ dropped_stations: droppedStations, station_day_drops: dropCounts, disagreements }));
console.error(JSON.stringify({ good_stations: good.map((s) => ({ gid: s.gid, city: s.city, state: s.state, iem: `${s.network}/${s.sid}`, iem_name: s.sname, km: s.km })) }));
console.error(JSON.stringify(manifest));
