/**
 * Season II Part 2 final entries, through the signed submission API
 * (https://anjoman.ai/docs/using/hackathon-submission-api).
 *
 * Every item (31 miners, the adapters that won a seat, every eligible eval-pool row) is signed by the
 * wallet that registered it, REGISTRY_MINER_KEY (0x5Eff…3a50), and filed under the Anjoman account ACCOUNT.
 *
 *   npx tsx src/scripts/submit-part2.ts                       # dry run: builds and checks every payload
 *   ACCOUNT=0x… SEND=1 npx tsx src/scripts/submit-part2.ts    # signs and sends
 *   ONLY=MINER|WASM|EVAL  ITEM=<id or row hash>  LIMIT=<n>    # narrow a run
 *
 * Signed messages and signatures are never written out. Saved entry ids go to
 * telegraph/part2-submissions.json (ids, tracks and items only).
 */
import 'dotenv/config';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';

const API = 'https://backend.telegraphprotocol.com';
const NODE = 'https://devnode.telegraphprotocol.com';
const REPO = 'https://github.com/mrnetwork0001/Truvian';
const WALLET = '0x5Eff20c89f0D7abE9A59295Be18Cdc9bA3f03a50';
const SEND = process.env.SEND === '1';
const ONLY = process.env.ONLY;
const ITEM = process.env.ITEM;
const LIMIT = Number(process.env.LIMIT ?? Infinity);
const OUT = 'telegraph/part2-submissions.json';

const CONTACT = {
  contactName: 'Truvian (mrnetwork0001)',
  contactEmail: 'mrnetwork0001@gmail.com',
  discordUsername: 'mrnetwork001',
};

type Track = 'MINER' | 'WASM' | 'EVAL';

// ---------- MCP evidence, read from telegraph/mcp-evidence/README.md ----------

interface Ask { date: string; tool: string; request: string; miner: string; result: string; receipt: string }

function readAsks(): Ask[] {
  const asks: Ask[] = [];
  let date = '';
  for (const line of readFileSync('telegraph/mcp-evidence/README.md', 'utf8').split('\n')) {
    const h = line.match(/^## (.+)$/);
    if (h) { date = h[1]!.trim(); continue; }
    if (!line.startsWith('| `telegraph_ask')) continue;
    const c = line.split('|').slice(1, -1).map((s) => s.trim());
    if (c.length < 6) continue;
    asks.push({ date, tool: c[0]!, request: c[1]!, miner: c[2]!, result: c[3]!, receipt: c[5]! });
  }
  return asks;
}
const ASKS = readAsks();

const MCP_CLIENT =
  'Client: Claude Code 2.1.337 with @telegraphprotocol/telegraph-protocol-mcp 2.4.2 (key mode, escrow, caps $0.30 per ask and $3 per day). ' +
  'Network: Telegraph V2 on Ethereum Sepolia (11155111), node devnode.telegraphprotocol.com. ' +
  `Full record: ${REPO}/blob/main/telegraph/mcp-evidence/README.md (113 paid asks with receipts on twelve UTC dates, 18 Dec 2026 to 1 Jan 2027).`;

function fmtAsk(a: Ask): string {
  return `${a.date}: ${a.tool.replace(/`/g, '')}, ${a.request.replace(/`/g, '')} -> ${a.miner.replace(/`/g, '')}: ${a.result.replace(/`/g, '')}. Cost $0.01, receipt ${a.receipt.replace(/`/g, '')}.`;
}

function mcpFor(pred: (a: Ask) => boolean, n = 3): string {
  const hits = ASKS.filter(pred).slice(-n);
  const any = hits.length ? hits : ASKS.filter((a) => a.miner.startsWith('6390')).slice(-1);
  return clip(`${MCP_CLIENT}\nMission-related requests through Telegraph MCP:\n- ${any.map(fmtAsk).join('\n- ')}`);
}

// ---------- the inventory doc (miner and adapter rows) ----------

const DOC = readFileSync('docs/SUBMISSION-PART2.md', 'utf8');
function docRow(id: number): string[] | undefined {
  const line = DOC.split('\n').find((l) => l.startsWith(`| ${id} |`));
  return line?.split('|').slice(1, -1).map((s) => s.trim().replace(/`/g, ''));
}

// ---------- miners ----------

type Mission = 'business-commerce' | 'healthcare-life-sciences' | 'science-engineering';
interface MinerDef { id: number; dir: string; path: string; sources: string; missions: Mission[]; example: string; consumption?: string }

const BC: Mission[] = ['business-commerce'];
const SE: Mission[] = ['science-engineering'];
const BS: Mission[] = ['business-commerce', 'science-engineering'];
const T = 'https://truth.truvian.xyz';

const MINERS: MinerDef[] = [
  { id: 6389, dir: 'src/registry', path: 'registry', missions: BC, example: `${T}/registry/company?company=Siemens%20AG&jurisdiction=DE`,
    sources: 'Companies House, Zefix, Brønnøysund, ARES, Sirene, PRH and GLEIF for company status; EU VIES and the Brønnøysund VAT register for VAT numbers.' },
  { id: 6390, dir: 'src/sanctions', path: 'sanctions', missions: BC, example: `${T}/sanctions/screen?name=Gazprombank`,
    sources: 'OFAC SDN and non-SDN, UN Consolidated and UK Sanctions List, refreshed daily; names, vessels and crypto addresses.' },
  { id: 6477, dir: 'src/live', path: 'vuln', missions: SE, example: `${T}/vuln/triage?cve_id=CVE-2023-34362`,
    sources: "NVD's primary CVSS v3.1 score (then v3.0, then the CNA's), CISA KEV and FIRST EPSS, on the CVE lookup in src/cve/." },
  { id: 6478, dir: 'src/academic', path: 'academic', missions: ['healthcare-life-sciences', 'science-engineering'], example: `${T}/academic/search?query=randomized%20controlled%20trials%20of%20tirzepatide%20in%20type%202%20diabetes%20since%202022`,
    sources: 'PubMed E-utilities and OpenAlex; study type, date window and peer review are read from the question.' },
  { id: 6479, dir: 'src/filings', path: 'filings', missions: BC, example: `${T}/filings/monitor?entity=Microsoft%20Corp.%20(MSFT)%20Form%2010-Q&period=2025-01-01%20to%202025-12-31`,
    sources: 'SEC EDGAR submissions, UK Companies House filing history and ASX announcements, counted by form over a period.' },
  { id: 6480, dir: 'src/macro', path: 'macro', missions: BS, example: `${T}/macro/indicator?indicator=Federal%20Funds%20Effective%20Rate&country=US&year=2024`,
    sources: 'World Bank WDI, FRED for the US federal funds rate, US Treasury Fiscal Data for total public debt.' },
  { id: 6560, dir: 'src/ssl', path: 'ssl', missions: SE, example: `${T}/ssl/verify?host=example.com`,
    sources: 'A live TLS handshake on port 443 verified against the public trust store; expired, self-signed, mismatched and untrusted certificates are named with issuer and expiry.' },
  { id: 6561, dir: 'src/dns', path: 'dns', missions: SE, example: `${T}/dns/lookup?name=example.com&record_type=MX`,
    sources: 'DNS over HTTPS (Cloudflare, Google fallback) for A, AAAA, CNAME, MX, NS, TXT, SOA, CAA, SRV and PTR.' },
  { id: 6562, dir: 'src/weather', path: 'weather', missions: SE, example: `${T}/weather/verify?location=Lisbon&date=2026-12-15`,
    sources: 'Open-Meteo historical weather (best match, ECMWF IFS, ERA5) with Open-Meteo geocoding; the forecast API\'s past days for the newest dates.' },
  { id: 6563, dir: 'src/emailsec', path: 'emailsec', missions: BC, example: `${T}/emailsec/check?domain=example.com&record_type=TXT`,
    sources: 'DNS over HTTPS for SPF, DMARC, MX and DKIM (40 selectors), each key listed with its mail service, type and size.' },
  { id: 7014, dir: 'src/live', path: 'fx', missions: BC, example: `${T}/fx/rate?currency=EUR`, sources: 'Median of ExchangeRate-API, the ECB (Frankfurter), the fawazahmed0 currency API, Coinbase, FloatRates and Kraken; a source more than 1% off is dropped.' },
  { id: 7015, dir: 'src/live', path: 'fx', missions: BC, example: `${T}/fx/rate?currency=SEK`, sources: 'Median of ExchangeRate-API, the ECB (Frankfurter), the fawazahmed0 currency API, Coinbase, FloatRates and Kraken; a source more than 1% off is dropped.' },
  { id: 7016, dir: 'src/live', path: 'fx', missions: BC, example: `${T}/fx/rate?currency=CAD`, sources: 'Median of ExchangeRate-API, the ECB (Frankfurter), the fawazahmed0 currency API, Coinbase, FloatRates and Kraken; a source more than 1% off is dropped.' },
  { id: 7017, dir: 'src/live', path: 'crypto', missions: BC, example: `${T}/crypto/price?symbol=ETH`, sources: 'Median of US-dollar markets (Coinbase, Kraken, Bitstamp, Gemini, Binance.US) and CoinGecko; USDT books are not used.' },
  { id: 7018, dir: 'src/live', path: 'temperature', missions: SE, example: `${T}/temperature/now?location=Sydney`, sources: 'Median of Open-Meteo current conditions, MET Norway locationforecast and wttr.in.' },
  { id: 7019, dir: 'src/live', path: 'forecast', missions: SE, example: `${T}/forecast/window?location=Melbourne&window_hours=24`, sources: "Open-Meteo's hourly forecast over the next N hours: high, low, peak chance of precipitation, most severe condition." },
  { id: 7020, dir: 'src/live', path: 'ipgeo', missions: SE, example: `${T}/ipgeo/locate?ip=1.1.1.1`, sources: 'Six services (ipinfo.io, ipwho.is, ip-api.com, FreeIPAPI, ipapi.co, GeoJS); the location is the medoid of the results that agree within 100 km.' },
  { id: 7021, dir: 'src/live', path: 'beacon', missions: SE, example: `${T}/beacon/validator?validator_index=1000`, sources: 'Beacon-node API (PublicNode, ChainSafe Lodestar fallback), head and finalized states.' },
  { id: 7022, dir: 'src/live', path: 'onchain', missions: SE, example: `${T}/onchain/metric?address=0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2&block=21000000&chain=ethereum&metric=balance`, sources: 'Balance and nonce at a block from two archive nodes of different providers that must agree exactly.' },
  { id: 7026, dir: 'src/live', path: 'stock', missions: BC, example: `${T}/stock/price?ticker=NVDA`, sources: 'Median last regular-session trade from Nasdaq, CNBC, Robinhood, Webull and TradingView; a service more than 1% off is dropped.' },
  { id: 7027, dir: 'src/live', path: 'gas', missions: SE, example: `${T}/gas/price?chain=base`, sources: "Median eth_gasPrice of two to seven public RPC endpoints per chain (16 EVM chains), each checked with eth_chainId; the transfer fee uses the native coin's median USD price." },
  { id: 7028, dir: 'src/live', path: 'holders', missions: SE, example: `${T}/holders/count?token=0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984&chain=ethereum`, sources: 'GeckoTerminal, with Ethplorer (Ethereum) or Binplorer (BNB Chain) where they exist; GoPlus as a cross-check only.' },
  { id: 7029, dir: 'src/live', path: 'financial', missions: BC, example: `${T}/financial/data?asset=ETH`, sources: 'Crypto market caps from CoinGecko, CoinPaprika and CoinLore; US company caps from Robinhood, Webull and TradingView, checked against Nasdaq and CNBC.' },
  { id: 7032, dir: 'src/live', path: 'convert', missions: BC, example: `${T}/convert/currency?from_currency=AUD&to_currency=USD&amount=250`, sources: "The amount times the FX miners' median rate per US dollar; other pairs use the cross rate of the two medians." },
  { id: 7033, dir: 'src/cve', path: 'cve', missions: SE, example: `${T}/cve/lookup?cve_id=CVE-2021-44228`, sources: "NVD's primary CVSS v3.1 score, then v3.0, the CNA's v3.x, v4.0 and v2, with CVE.org as the fallback record." },
  { id: 7052, dir: 'src/live', path: 'intel/asx', missions: BC, example: `${T}/intel/asx/price?ticker=WES`,
    sources: 'Median of four market data services for the ASX price; declared endpoints for past closes (/reaction), ASX announcements, ABS input-output consequences (/io/*) and SOCI Act obligations (/soci/*) for Telegraph Cascade.',
    consumption: 'Used by other teams through Telegraph: Osuwon\'s Rewind reads past closes through /reaction; the shared Telegraph Cascade app (ace-coderr/telegraph-cascade) reads market reactions through /reaction since our merged PR #2 (27 Dec), and PR #42 adds /io/situation; Countersign\'s Cascade app (countersign.ink/cascade.html) calls the live price, /reaction, /io/scenarios and /soci/classify over Telegraph. First Countersign answer on record: signal 0x1dea7f60e9ed724c788e2baebf2d13937933548536a1650d7cf692a133d6c631, receipt 0x4f558176cfde265131dd8594828e05e9a4e1d657767b2e9b37343ded0d3121ff (27 Dec); /io/scenarios receipt 0xeb312f45192897995d8bd6a93aaffea93cf79fe4e9256ed665648f0ec43f62d5 and /soci/classify receipt 0xe74582b04c5e028f77a1204ca52d38a54267fe8ff8ebc46d2635e6f7828c755e (30 Dec).' },
  { id: 7056, dir: 'src/live', path: 'intel/threat', missions: BC, example: `${T}/intel/threat/indicator?indicator=1.2.3.4`, sources: 'Six keyless IP and domain blocklists, IPsum among them, merged with each listing named.' },
  { id: 7064, dir: 'src/live', path: 'intel/news', missions: BC, example: `${T}/intel/news/search?query=Australian%20cyber%20security`, sources: 'Public news RSS feeds across outlets, searched by query and deduplicated, newest first.' },
  { id: 7065, dir: 'src/live', path: 'intel/headlines', missions: BC, example: `${T}/intel/headlines/list?topic=Australian%20cyber%20security`, sources: 'Public news RSS feeds (six feeds, dozens of outlets), the past 24 hours on a topic, newest first.' },
  { id: 7067, dir: 'src/live', path: 'intel/grid', missions: SE, example: `${T}/intel/grid/price?node_or_zone=SP15&interval_start=2026-12-22T19:00:00Z`, sources: "CAISO OASIS day-ahead locational marginal prices (PRC_LMP) for a CAISO node or zone (NP15, SP15, ZP26, PG&E, SCE, SDG&E, VEA) and hour." },
  { id: 7068, dir: 'src/live', path: 'intel/url', missions: BC, example: `${T}/intel/url/verdict?url=https://www.google.com/`,
    sources: 'Protective DNS resolvers and public phishing and malware lists for the verdict; declared /deps/* endpoints for third-party dependencies seen on public sites.',
    consumption: "Countersign's Cascade app calls 7068 /deps/shared over Telegraph (30 Dec, woolworths.com.au and coles.com.au: 9 medium-evidence shared vendors): signal 0x313a655323c0f2c1232b45b5699d677595ba8f158367db02866e17c7830d2371, receipt 0x7561891022e554c37ca0da47093ecf926a8eb1e66046743d29d4a13c32b0d270." },
  { id: 7997, dir: 'src/live', path: 'intel/peg', missions: BC, example: `${T}/intel/peg/verify?stablecoin=USDC`,
    sources: "Median of live US-dollar markets (Coinbase, Kraken, Bitstamp, Gemini, Binance.US, CoinGecko), one outlier dropped, against the peg; deviation in basis points." },
  { id: 7998, dir: 'src/live', path: 'intel/token', missions: BC, example: `${T}/intel/token/security?token=USDC&chain=base`,
    sources: "GoPlus token security read on demand (honeypot, mint, blacklist, pause, taxes, hidden owner) with the chain itself (code and the EIP-1967 proxy slot) from public RPCs." },
  { id: 7999, dir: 'src/live', path: 'intel/address', missions: BC, example: `${T}/intel/address/risk?address=0x8589427373D6D84E98730D7795D8f6f8731FDA16&chain=ethereum`,
    sources: "GoPlus address security, the addresses named in OFAC actions (Tornado Cash, Ronin exploiter) and the chain itself (code, EIP-7702 delegation, nonce)." },
  { id: 8000, dir: 'src/live', path: 'intel/poison', missions: BC, example: `${T}/intel/poison/check?address=0xd8da00000000000000000000000000000aa96045&intended_address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045&chain=ethereum`,
    sources: "Exact comparison with the intended address (shared leading and trailing characters), or a search of the wallet's Ethereum history (Routescan) where zero-value-only look-alikes are the planted ones." },
  { id: 8001, dir: 'src/live', path: 'intel/destination', missions: BC, example: `${T}/intel/destination/verify?address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045&recipient=vitalik.eth&chain=base&asset=USDC`,
    sources: "ENS resolution on Ethereum mainnet compared exactly with the destination, its code and history on the target chain, GoPlus flags and a look-alike warning." },
  { id: 8002, dir: 'src/live', path: 'intel/simulate', missions: BC, example: `${T}/intel/simulate/tx?chain=base&transaction=%7B%22from%22%3A%220xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045%22%2C%22to%22%3A%220x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913%22%2C%22data%22%3A%220xa9059cbb000000000000000000000000000000000000000000000000000000000000dead00000000000000000000000000000000000000000000000000000000000f4240%22%7D`,
    sources: "eth_call and eth_estimateGas on public RPCs at the latest block, revert reasons decoded, approvals, permits and transfers decoded from the calldata." },
  { id: 8003, dir: 'src/live', path: 'intel/signing', missions: BC, example: `${T}/intel/signing/risk?chain=ethereum&origin=app.uniswap.org&payload=%7B%22to%22%3A%220xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48%22%2C%22data%22%3A%220x095ea7b3000000000000000000000000111111125421ca6dc452d289314280a0f8842a65ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff%22%7D`,
    sources: "Rules on the payload (EIP-712 permits and Permit2, marketplace orders, unlimited approvals, setApprovalForAll, eth_sign hashes, seed-phrase requests) with GoPlus checks on every spender and the requesting site." },
  { id: 8004, dir: 'src/live', path: 'intel/funds', missions: BC, example: `${T}/intel/funds/trace?subject=0x1Db3439a222C519ab44bb1144fC28167b4Fa6EE6&chain=ethereum`,
    sources: "The largest incoming ETH transfer per hop (Routescan, up to four hops), each address labelled from known exchange and bridge addresses, OFAC-named addresses and GoPlus flags." },
];

// Two registrations have no MCP ask of their own on record: the node refused to route any ask on 31 Dec 23:30 UTC (503).
// Their entries cite the ask to the registration that runs the same code, and say so.
const MCP_SIBLING: Record<number, { id: number; note: string }> = {
  6477: { id: 7033, note: 'No MCP ask to 6477 itself is on record (the node returned 503 for every ask at 31 Dec 23:30 UTC). 6477 runs the same CVE lookup (src/cve/) as 7033, whose MCP asks are below.' },
  7014: { id: 7015, note: 'No MCP ask to 7014 itself is on record (the node returned 503 for every ask at 31 Dec 23:30 UTC). 7014 runs the same FX median (src/live/fx.ts) as 7015, whose MCP asks are below.' },
};

const LIVE_HOW = 'pm2 app truvian-live (src/live/miner.ts, port 8815)';
function howToRun(m: MinerDef): string {
  const start = m.dir === 'src/live' || m.id === 6477
    ? 'npx tsx src/live/miner.ts   (port LIVE_MINER_PORT, default 8815)'
    : `npx tsx ${m.dir}/miner.ts`;
  return clip(
    `git clone ${REPO} && cd Truvian && npm ci\n${start}\n` +
    `Live: the registered endpoint is ${T}/${m.path}/ (nginx in front of ${m.dir === 'src/live' || m.id === 6477 ? LIVE_HOW : `systemd unit truvian-${m.path}`} on our own server). ` +
    `Example: curl -s '${m.example}'\n` +
    `Through Telegraph: telegraph_ask_miner with miner=${m.id} and the intent's params, or a ranked telegraph_ask on the intent. ` +
    `Tests: npm run test:miner. Keyless public sources only, so no API keys are needed to run it.`,
  );
}

async function nodeMiner(id: number) {
  const r = await fetch(`${NODE}/api/miners/${id}`);
  if (!r.ok) throw new Error(`node miner ${id}: HTTP ${r.status}`);
  return ((await r.json()) as any).miner as {
    registration_id: number; slug: string; miner_address: string; activation_status: string; yaml_url: string; yaml_hash: string;
    supported_intents: string[]; min_price_usdc: number; registered_at: string; updated_at: string;
    validation: { intent_id: string; state: string; basis: string; asked: number; graded: number; passed: number; decided_at: string; routable: boolean }[];
  };
}

// Registered 1 Jan 2027 for the eight wallet-safety intents: when the node has not indexed one yet,
// the entry is built from the registration (tx, served YAML and its hash) instead.
const NEW_REG: Record<number, { slug: string; intent: string; yaml: string; tx: string; sibling: number }> = JSON.parse(process.env.NEW_REG ?? '{}');
async function minerOrRegistration(id: number) {
  const r = await fetch(`${NODE}/api/miners/${id}`).catch(() => null);
  const j: any = r?.ok ? await r.json().catch(() => null) : null;
  if (j?.miner?.slug) return j.miner as Awaited<ReturnType<typeof nodeMiner>>;
  const nr = NEW_REG[id];
  if (!nr) return nodeMiner(id);
  const body = await (await fetch(nr.yaml)).arrayBuffer();
  const { createHash } = await import('node:crypto');
  return {
    registration_id: id, slug: nr.slug, miner_address: WALLET, activation_status: `registered on chain 1 Jan 2027 (tx ${nr.tx}); the node had not indexed it yet at filing`,
    yaml_url: nr.yaml, yaml_hash: `0x${createHash('sha256').update(Buffer.from(body)).digest('hex')}`, supported_intents: [nr.intent], min_price_usdc: 10000,
    registered_at: '2027-01-01', updated_at: '2027-01-01', validation: [],
  };
}

async function minerEntry(m: MinerDef) {
  const n = await minerOrRegistration(m.id);
  if (n.miner_address.toLowerCase() !== WALLET.toLowerCase()) throw new Error(`${m.id} is not ours`);
  const row = docRow(m.id);
  const intents = n.supported_intents.join(', ');
  const pairs = (n.validation ?? []).map((v) =>
    `${n.slug} (registration ${m.id}) x ${v.intent_id}: ${v.state}` +
    (v.graded ? `, ${v.passed} of ${v.graded} graded asks passed` : ', no graded question reached it (the node lists it inconclusive and routable)') +
    `, routable ${v.routable}, decided ${v.decided_at}.`).join('\n') ||
    n.supported_intents.map((i) => `${n.slug} (registration ${m.id}) x ${i}: registered ${n.registered_at}, validation by the node pending at filing.`).join('\n');
  const details: Record<string, string> = {
    pairs: clip(
      `Miner identity: ${n.slug}, registration ${m.id}, wallet ${WALLET}, status ${n.activation_status} (node, checked ${new Date().toISOString().slice(0, 10)}).\n${pairs}\n` +
      `Quality: ${m.sources}\n` +
      `Availability and serving conditions: endpoint ${T}/${m.path}/, served around the clock from our own server; minimum price ${n.min_price_usdc / 1e6} USDC per ask; ` +
      `YAML ${n.yaml_url} (sha256 ${n.yaml_hash}); registered ${n.registered_at}, last updated ${n.updated_at}. One intent per registration, so one validation cannot take another down.`,
    ),
    mcp: NEW_REG[m.id] && !ASKS.some((a) => a.miner.startsWith(`${m.id} `))
      ? clip(`${m.id} was registered on 1 Jan 2027, after Telegraph opened its intent; no MCP ask had reached it at filing. It runs on the same server and code base as ${NEW_REG[m.id]!.sibling}, ${NEW_REG[m.id]!.sibling === 7017 ? 'whose US-dollar market median it reuses' : 'whose public RPC list per chain (src/live/gas.ts) it reuses'}; MCP asks to ${NEW_REG[m.id]!.sibling} are below.\n${mcpFor((a) => a.miner.startsWith(`${NEW_REG[m.id]!.sibling} `))}`)
      : MCP_SIBLING[m.id] && !ASKS.some((a) => a.miner.startsWith(`${m.id} `))
      ? clip(`${MCP_SIBLING[m.id]!.note}\n${mcpFor((a) => a.miner.startsWith(`${MCP_SIBLING[m.id]!.id} `))}`)
      : mcpFor((a) => a.miner.startsWith(`${m.id} `)),
  };
  if (m.consumption) details.consumption = clip(m.consumption);
  return {
    track: 'MINER' as Track, item: String(m.id), path: '/hackathon/signed/submissions',
    body: {
      projectName: `Truvian ${n.slug} (${intents})`,
      githubUrl: `${REPO}/tree/main/${m.dir}`,
      accessUrl: `${T}/${m.path}/`,
      liveUrl: m.example,
      howToRun: howToRun(m),
      evidence: clip(
        `Registration and updates (Ethereum Sepolia, Diamond 0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b): ${row?.[5] ?? 'see the inventory'}.\n` +
        `Node status: ${row?.[6] ?? n.activation_status}. Live check: ${NODE}/api/miners/${m.id}\n` +
        `Inventory with every transaction and YAML hash: ${REPO}/blob/main/docs/SUBMISSION-PART2.md`,
      ),
      publicSummary: clip(`${n.slug} answers ${intents} on Telegraph from public primary sources: ${m.sources}`),
      missions: m.missions,
      details,
    },
  };
}

// ---------- adapters (the three that won a seat) ----------

interface WasmDef { id: number; pkg: string; runnable: string; version: string; baseline: string }
const WASMS: WasmDef[] = [
  { id: 1582, pkg: 'ssm', runnable: 'ssm', version: 'ssm v1: LoRA (lora-v2, F32) on the shared MiniCheck foundation minicheck-deberta-v3-large (identity ec915083…b726), trained on generated sanctions-screening pairs',
    baseline: 'Judged by the node at epoch 220: won SANCTIONS_SCREENING_MATCH at 26 of 30 pairs against the incumbent 1453 at 22 of 30 (margin 2, corpus 2d2ae3986c42). Champion until 19 Dec 19:27 UTC. Followed by v2 (1780, re-exported as 1982).' },
  { id: 1672, pkg: 'crl2', runnable: 'crl2', version: 'crl v2: LoRA on the MiniCheck foundation trained on 3,600 corporate-registry pairs (seed 21); held-out 94.00% vs v1 92.67% and the then incumbent 1434 80.83%',
    baseline: 'Judged by the node: won CORPORATE_REGISTRY_LOOKUP at 27 of 30 pairs against the incumbent 2077 at 24 of 30 (margin 2, corpus bddd73af2fae). Champion until 30 Dec 03:24 UTC, when another team\'s 2519 won the seat.' },
  { id: 1982, pkg: 'ssm2b', runnable: 'ssm2b', version: 'ssm v2b: four-projection LoRA on 4,000 gen_sanctions2.py rows (the 1780 weights re-exported); held-out 98.25% vs v1 95.00%, 1453 77.25%, then champion 1659 61.75%',
    baseline: 'Judged by the node: won SANCTIONS_SCREENING_MATCH at 28 of 30 pairs against the incumbent 1659 at 25 of 30 (margin 2, corpus cf8df2f212d7). Champion from 25 Dec until 29 Dec 13:27 UTC.' },
];

async function wasmEntry(w: WasmDef) {
  const r = await fetch(`${NODE}/api/wasm/${w.id}`);
  const d = ((await r.json()) as any).wasm;
  if (d.author_address.toLowerCase() !== WALLET.toLowerCase()) throw new Error(`${w.id} is not ours`);
  const row = docRow(w.id);
  const family = d.intent_id as string;
  return {
    track: 'WASM' as Track, item: String(w.id), path: '/hackathon/signed/submissions',
    body: {
      projectName: `Truvian evaluator adapter ${w.id} (${family})`,
      githubUrl: `${REPO}/tree/main/evaluator/adapter-ref`,
      accessUrl: d.wasm_url,
      liveUrl: `${NODE}/api/wasm/${w.id}`,
      howToRun: clip(
        `git clone ${REPO} && cd Truvian/evaluator/adapter-ref\n` +
        `Package: ${d.wasm_url} (sha256 ${d.wasm_hash}); runnable endpoint the node calls: ${d.wasm_runnable_url}.\n` +
        `Score it against other packages on the same pairs: python3 score_packages.py --help (README.md lists the generators, the six reference styles and the result files).`,
      ),
      evidence: clip(`Registration tx ${row?.[2] ?? ''} from ${WALLET}. Node result: ${d.eval?.reason ?? row?.[3] ?? ''}. Live: ${NODE}/api/wasm/${w.id}`),
      publicSummary: clip(`A ${family} evaluator adapter on the shared MiniCheck foundation that won the ${family} champion seat on the Telegraph node in Part 2.`),
      missions: ['business-commerce'] as Mission[],
      details: {
        intent: family,
        version: clip(w.version),
        baseline: clip(`${w.baseline} Tests: evaluator/adapter-ref/score_packages.py on the held-out sets and the node's captured public pairs; results in evaluator/adapter-ref/README.md.`),
        mcp: mcpFor((a) => a.request.includes(family)),
      },
    },
  };
}

// ---------- eval pool rows (eligible only) ----------

const POOL_INTENTS = [
  'CORPORATE_REGISTRY_LOOKUP_GENERAL', 'VENDOR_VERIFY_GENERAL', 'SANCTIONS_SCREENING_MATCH_GENERAL', 'CVE_LOOKUP_CVSS',
  'MACRO_ECONOMIC_INDICATOR_GENERAL', 'REGULATORY_FILING_MONITOR_GENERAL', 'ACADEMIC_SEARCH_GENERAL', 'DNS_RECORD_LOOKUP_GENERAL',
  'ONCHAIN_METRIC_VERIFY_GENERAL', 'EMAIL_SECURITY_GENERAL', 'VALIDATOR_PERFORMANCE_VERIFY_GENERAL', 'GAS_PRICE_GENERAL',
  'WEATHER_FORECAST_VERIFY_GENERAL', 'VULNERABILITY_TRIAGE_GENERAL', 'FINANCIAL_DATA_GENERAL', 'SSL_VERIFICATION_CERT',
  'STOCK_PRICE_US_EQUITY', 'CURRENCY_EXCHANGE_CONVERT', 'FX_NOW_EUR', 'FX_NOW_SEK', 'FX_NOW_CAD', 'CRYPTO_PRICE_USD',
  'WEATHER_CHECK_TEMPERATURE', 'STOCK_PRICE_ASX_EQUITY', 'URL_SCAN_VERDICT', 'GRID_POWER_PRICE_GENERAL', 'THREAT_INTELLIGENCE_INDICATOR',
];

function poolInventory(intent: string): string {
  const lines = DOC.split('\n').filter((l) => l.startsWith(`| \`${intent}\` |`))
    .map((l) => l.split('|').slice(1, -1).map((s) => s.trim().replace(/`/g, '')))
    .map((c) => (c[1] === 'truth source' ? `truth source ${c[3]}` : `batch ${c[1]}: ${c[2]} rows, body sha256 ${c[3]}`));
  return lines.join('; ');
}

async function evalEntries() {
  const out = [];
  for (const intent of POOL_INTENTS) {
    const r = await fetch(`${NODE}/api/evalpool/submissions/mine?submitter=${WALLET}&intent_id=${intent}`);
    const rows = (((await r.json()) as any).rows ?? []) as { row_hash: string; status: string; provenance_class: string; created_at: string }[];
    const fam = intent.replace(/_GENERAL$/, '');
    const mcp = mcpFor((a) => a.request.includes(intent) || a.request.includes(fam));
    for (const row of rows.filter((x) => x.status === 'eligible')) {
      const truth = rows.length === 1;
      out.push({
        track: 'EVAL' as Track, item: row.row_hash, path: '/hackathon/signed/eval-submissions',
        body: {
          projectName: `Truvian ${truth ? 'truth source' : 'evaluation pool'}: ${intent}`,
          missions: [(intent === 'ACADEMIC_SEARCH_GENERAL' ? 'healthcare-life-sciences' : 'business-commerce') as Mission],
          evidence: clip(`Row ${row.row_hash}, ${row.provenance_class}, status ${row.status} on the node (uploaded ${row.created_at}). Live: ${NODE}/api/evalpool/submissions/mine?submitter=${WALLET}&intent_id=${intent}`),
          details: {
            inventory: clip(
              `${intent}, contributor ${WALLET}, uploaded signed with src/scripts/upload-evalpool.ts. Our material for this intent: ${poolInventory(intent) || `${rows.length} rows`}. ` +
              `This item: row ${row.row_hash} (${row.status}, ${row.provenance_class}). ` +
              (truth
                ? 'A truth source: the miner\'s own descriptor under a truth- slug, checked against the intent\'s question keys and an independent reference before upload.'
                : 'Provenance: every reference was read from the primary public record (registers, official lists, NVD, SEC EDGAR, World Bank, PubMed, DNS resolvers, archive nodes, NOAA and others), cross-checked by a second source and answered again by the live miner before upload; each worse answer is a real mistake for the intent. ') +
              `Builders: src/scripts/build-*-pool.ts. Rows stay private (protected evaluation material). Tables: ${REPO}/blob/main/evaluator/pool-registry/README.md`,
            ),
            mcp,
          },
        },
      });
    }
  }
  return out;
}

// ---------- signing and sending ----------

function clip(s: string, max = 4000): string { return s.length <= max ? s : `${s.slice(0, max - 1)}…`; }

function check(e: { track: Track; item: string; body: Record<string, any> }) {
  const d = e.body.details as Record<string, string>;
  const need = e.track === 'MINER' ? ['pairs', 'mcp'] : e.track === 'WASM' ? ['intent', 'version', 'baseline', 'mcp'] : ['mcp'];
  for (const k of need) if (!d[k]?.trim()) throw new Error(`${e.track} ${e.item}: details.${k} missing`);
  if (JSON.stringify(d).length > 20000) throw new Error(`${e.track} ${e.item}: details over 20,000`);
  if (e.track !== 'EVAL') {
    for (const k of ['projectName', 'githubUrl', 'accessUrl', 'howToRun', 'evidence', 'publicSummary']) if (!e.body[k]) throw new Error(`${e.track} ${e.item}: ${k} missing`);
  }
  for (const k of ['githubUrl', 'accessUrl', 'liveUrl', 'demoUrl']) {
    const v = e.body[k];
    if (v && (!String(v).startsWith('https://') || String(v).length > 500)) throw new Error(`${e.track} ${e.item}: bad ${k}`);
  }
  for (const [k, v] of Object.entries(e.body)) if (typeof v === 'string' && v.length > 4000) throw new Error(`${e.track} ${e.item}: ${k} too long`);
  const leak = /node IP|13\.237\.89\.59|PRIVATE_KEY|REGISTRY_MINER_KEY=/;
  if (leak.test(JSON.stringify(e.body))) throw new Error(`${e.track} ${e.item}: forbidden text`);
}

async function main() {
  const account = process.env.ACCOUNT;
  if (SEND && !/^0x[0-9a-fA-F]{40}$/.test(account ?? '')) throw new Error('ACCOUNT=0x… (the Anjoman account wallet) is required to send');

  const entries: { track: Track; item: string; path: string; body: Record<string, any> }[] = [];
  if (!ONLY || ONLY === 'MINER') for (const m of MINERS) if (!ITEM || ITEM === String(m.id)) entries.push(await minerEntry(m));
  if (!ONLY || ONLY === 'WASM') for (const w of WASMS) if (!ITEM || ITEM === String(w.id)) entries.push(await wasmEntry(w));
  if (!ONLY || ONLY === 'EVAL') for (const e of await evalEntries()) if (!ITEM || ITEM === e.item) entries.push(e);
  entries.forEach(check);

  const counts = entries.reduce((a, e) => ({ ...a, [e.track]: (a[e.track] ?? 0) + 1 }), {} as Record<string, number>);
  console.log('built', counts);

  if (!SEND) {
    const preview = process.env.PREVIEW;
    if (preview) writeFileSync(preview, JSON.stringify(entries, null, 1));
    console.log('dry run: nothing signed or sent', preview ? `(preview in ${preview})` : '');
    return;
  }

  const raw = process.env.REGISTRY_MINER_KEY?.trim();
  if (!raw) throw new Error('REGISTRY_MINER_KEY missing');
  const wallet = privateKeyToAccount((raw.startsWith('0x') ? raw : `0x${raw}`) as `0x${string}`);
  if (wallet.address.toLowerCase() !== WALLET.toLowerCase()) throw new Error('REGISTRY_MINER_KEY is not 0x5Eff…3a50');

  const saved: Record<string, { id?: string; status: number; note?: string }> =
    existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
  let sent = 0;
  for (const e of entries) {
    const key = `${e.track}:${e.item}`;
    const EDIT = process.env.EDIT === '1';
    if (EDIT ? !saved[key]?.id || saved[key]!.id === 'already-submitted' || e.track === 'EVAL' : saved[key]?.id) continue;
    if (sent >= LIMIT) break;
    const message = ['Telegraph Hackathon S2P2', `Action: ${EDIT ? 'edit' : 'submit'}`, `Track: ${e.track}`, `Item: ${e.item}`, `Account: ${account}`, `Issued: ${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}`].join('\n');
    const signature = await wallet.signMessage({ message });
    let res: Response;
    for (;;) {
      res = await fetch(EDIT ? `${API}/hackathon/signed/submissions/${saved[key]!.id}` : `${API}${e.path}`, { method: EDIT ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, signature, ...CONTACT, ...e.body }) });
      if (res.status !== 429) break;
      await new Promise((r) => setTimeout(r, 15000));
    }
    const text = await res.text();
    let json: any; try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 300) }; }
    const id = json?.id ?? json?.submission?.id ?? json?.entry?.id;
    if (EDIT) { console.log(res.status, key, 'edit', res.ok ? 'ok' : text.slice(0, 200)); sent++; await new Promise((r) => setTimeout(r, 2100)); continue; }
    saved[key] = res.ok ? { id: String(id ?? 'ok'), status: res.status } : { status: res.status, note: String(json?.error ?? json?.message ?? json?.raw ?? '').slice(0, 300) };
    if (res.status === 409) saved[key] = { id: 'already-submitted', status: 409 };
    console.log(res.status, key, saved[key].id ?? saved[key].note);
    writeFileSync(OUT, JSON.stringify(saved, null, 1));
    sent++;
    if (!res.ok && res.status !== 409 && res.status !== 400) { console.error('stopping on', res.status); break; }
    await new Promise((r) => setTimeout(r, 2100));
  }
  const ok = Object.values(saved).filter((v) => v.id).length;
  console.log(`done: ${ok} filed of ${Object.keys(saved).length} tried`);
}

main().catch((err) => { console.error(err.message ?? err); process.exit(1); });
