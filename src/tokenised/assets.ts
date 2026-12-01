/**
 * The tokenised assets the institutional desk covers (Ethereum use case #52),
 * all on Ethereum mainnet, and what their issuers say about them.
 *
 * Addresses: each token address was read back on chain on 1 Dec 2026 before
 * it was written here (name(), symbol(), decimals(), totalSupply()), and the
 * run reads them again at one pinned block: a wrong address becomes a failed
 * check, not a wrong number. `addressSource` says where the address was
 * published; BUIDL's is the one asset whose address no issuer page lists.
 *
 * Disclosures: quoted from the issuers' own pages, read on 1 Dec 2026 between
 * 17:35 and 18:45 UTC. `readBy` says how: 'raw' means the quote (or its
 * marker) is in the page's raw HTML or Markdown, fetched with a plain HTTP GET,
 * and the run re-fetches the page and checks the marker again; 'rendered'
 * means the page is a JavaScript shell (securitize.io) or refuses scripted
 * fetches (sec.gov answers 403 without a declared contact), so the quote was
 * read from a rendered fetch and the run cannot re-check it. `extract` pulls a
 * live figure (AUM, outstanding value) out of the re-fetched page each run.
 * 'pdf' is Backed's termination notice, read from the PDF's text layer; the
 * run re-fetches it (status and hash) but cannot search its compressed bytes.
 */

export interface Disclosure {
  topic: 'issuer' | 'assets' | 'eligibility' | 'transfers' | 'redemption' | 'nav' | 'size' | 'address' | 'status' | 'fees';
  quote: string;
  url: string;
  /** The date the page gives for the quoted text, or null when it gives none */
  asOf: string | null;
  /** Words that must be in the raw page for the quote to still stand (case-insensitive) */
  marker: string | null;
  readBy: 'raw' | 'rendered' | 'pdf';
  /** A live figure to read out of the page's text on each run */
  extract?: { label: string; pattern: string };
}

export type NavSource =
  | { kind: 'oracle'; address: `0x${string}`; fn: 'getPrice' | 'getAssetPrice' | 'latestRoundData'; arg?: `0x${string}`; decimals: number; label: string; source: string; expectDescription?: string }
  | { kind: 'fixed'; value: 1; basis: string }
  | { kind: 'offchain'; basis: string };

export interface ControlRead {
  label: string;
  /** A view function with no arguments (or with `args`) */
  sig: string;
  args?: unknown[];
  /** What the read means for a holder */
  meaning: string;
}

export interface TokenisedAsset {
  symbol: string;
  /** name() expected on chain */
  onChainName: string;
  /** The name the issuer uses today, when it differs from the token's name() */
  currentName?: { name: string; source: string };
  address: `0x${string}`;
  decimals: number;
  addressSource: { url: string; issuer: boolean; note: string };
  issuer: { entity: string; jurisdiction: string; role: string; source: string };
  /** Telegraph CORPORATE_REGISTRY_LOOKUP params; shared issuers are asked once (askKey) */
  registryAsk: { company: string; jurisdiction: string; askKey: string; basis: string };
  /** One Telegraph ask for filings or news about the asset */
  watchAsk: { intent: 'REGULATORY_FILING_MONITOR_GENERAL' | 'NEWS_SEARCH_GENERAL'; params: Record<string, string> };
  /** Ask TOKEN_HOLDER_COUNT too */
  holderAsk: boolean;
  /** An on-chain count of holding wallets, where the token keeps one */
  holderCountFn?: string;
  nav: NavSource;
  controls: ControlRead[];
  /**
   * What the issuer says about transfers between wallets: 'restricted' (only
   * to allowlisted / onboarded wallets), 'open' (freely transferable), or
   * null when no issuer page read says either. Checked by simulating a
   * transfer to a fresh address.
   */
  issuerSaysTransfers: 'restricted' | 'open' | null;
  /** A termination or wind-down date the issuer has announced */
  termination?: { date: string; quote: string; url: string };
  /** Figures from issuer disclosures the desk compares with the chain */
  issuerTotals?: Array<{ label: string; extractLabel: string; meaning: 'all-chains value USD' }>;
  disclosures: Disclosure[];
  /** Control contracts the issuer's docs name: the token's own read must return the same address */
  expectControl?: Array<{ label: string; address: string; disclosure: number }>;
  /** Places where the issuer's own disclosures disagree with each other (indexes into disclosures) */
  conflicts?: Array<{ text: string; disclosures: number[] }>;
  /** Questions the chain cannot answer, and how the desk treats them */
  offChain: string[];
}

export const DISCLOSURES_READ_ON = '2026-12-01';

const ondoAddresses = 'https://docs.ondo.finance/addresses';

export const TOKENISED_ASSETS: TokenisedAsset[] = [
  {
    symbol: 'BUIDL',
    onChainName: 'BlackRock USD Institutional Digital Liquidity Fund',
    address: '0x7712c34205737192402172409a8F7ccef8aA2AEc',
    decimals: 6,
    addressSource: { url: 'https://etherscan.io/address/0x7712c34205737192402172409a8F7ccef8aA2AEc', issuer: false, note: 'no Securitize or BlackRock page read lists the Ethereum address; it is identified by its on-chain name() and symbol() only' },
    issuer: { entity: 'BlackRock USD Institutional Digital Liquidity Fund Ltd.', jurisdiction: 'British Virgin Islands', role: 'fund (issuer); Securitize Markets, LLC is the placement agent named in the Form D', source: 'https://www.sec.gov/Archives/edgar/data/2013810/000201381026000002/0002013810-26-000002.txt' },
    registryAsk: { company: 'BlackRock USD Institutional Digital Liquidity Fund Ltd.', jurisdiction: 'British Virgin Islands', askKey: 'blackrock-buidl-ltd', basis: 'Form D/A of 27 Jul 2026' },
    watchAsk: { intent: 'REGULATORY_FILING_MONITOR_GENERAL', params: { entity: 'BlackRock USD Institutional Digital Liquidity Fund', period: 'last 12 months' } },
    holderAsk: true,
    holderCountFn: 'function walletCount() view returns (uint256)',
    nav: { kind: 'fixed', value: 1, basis: 'issuer: "Seeks a stable $1 NAV"; dividends paid as new BUIDL tokens' },
    controls: [
      { label: 'owner', sig: 'function owner() view returns (address)', meaning: 'the token owner can change its services' },
      { label: 'DS service 1', sig: 'function getDSService(uint256) view returns (address)', args: [1n], meaning: 'a Securitize DS Protocol service the token calls on transfer (service id 1)' },
      { label: 'DS service 4', sig: 'function getDSService(uint256) view returns (address)', args: [4n], meaning: 'DS Protocol service id 4' },
      { label: 'DS service 8', sig: 'function getDSService(uint256) view returns (address)', args: [8n], meaning: 'DS Protocol service id 8' },
      { label: 'cumulative issued', sig: 'function totalIssued() view returns (uint256)', meaning: 'tokens ever issued (before redemptions burned them)' },
    ],
    issuerSaysTransfers: 'restricted',
    disclosures: [
      { topic: 'issuer', quote: 'Issuer "BlackRock USD Institutional Digital Liquidity Fund Ltd.", jurisdiction "VIRGIN ISLANDS, BRITISH", incorporated 2023; exemptions 06c, 3C, 3C.7; total amount sold 5,135,523,412; 28 investors; minimum investment accepted 100,000; sales compensation: Securitize Markets, LLC (Form D/A)', url: 'https://www.sec.gov/Archives/edgar/data/2013810/000201381026000002/0002013810-26-000002.txt', asOf: '2026-07-23 (signed), filed 2026-07-27', marker: null, readBy: 'rendered' },
      { topic: 'transfers', quote: 'BUIDL adheres to high KYC/AML standards and only permits token transfers to whitelisted investors.', url: 'https://securitize.io/blackrock/buidl', asOf: null, marker: null, readBy: 'rendered' },
      { topic: 'eligibility', quote: 'Ethereum share class: "Qualified Purchaser", minimum "$5M", subsequent "$250k", in USD', url: 'https://securitize.io/blackrock/buidl', asOf: null, marker: null, readBy: 'rendered' },
      { topic: 'fees', quote: 'The same page shows two tables that disagree for Ethereum: "50 bps" management fee with a "$5M" minimum, and "20 bps" with a "$1M" minimum; the page does not say which applies', url: 'https://securitize.io/blackrock/buidl', asOf: null, marker: null, readBy: 'rendered' },
      { topic: 'redemption', quote: 'Requests for redemptions must be received in good order by the Transfer Agent between 8:00 AM and 3:00 PM ET ... to achieve same-day settlement.', url: 'https://securitize.io/blackrock/buidl', asOf: null, marker: null, readBy: 'rendered' },
      { topic: 'nav', quote: 'Seeks a stable $1 NAV ... Dividends are accrued each calendar day to the holder of record at 3:00pm ET, and paid out the following business day in the form of new BUIDL tokens.', url: 'https://securitize.io/blackrock/buidl', asOf: null, marker: null, readBy: 'rendered' },
    ],
    conflicts: [{ text: 'Minimum and fee for the Ethereum class: $5M and 50 bps in one table, $1M and 20 bps in another on the same Securitize page, and 100,000 as the minimum investment accepted in the Form D/A', disclosures: [0, 2, 3] }],
    offChain: [
      'NAV: fixed at $1 by the fund\'s objective, not readable on chain; the fund "cannot guarantee" it',
      'Redemption: through the Transfer Agent in USD, 8:00-15:00 ET for same-day settlement; no issuer page read says BUIDL redeems into USDC on Ethereum',
      'Who holds it: the Form D counts 28 investors (all share classes, 23 Jul 2026); the token counts wallets, not investors',
      'Fees and minimum: the issuer page contradicts itself (50 bps / $5M against 20 bps / $1M for Ethereum; the Form D says 100,000): ask the placement agent which applies',
    ],
  },
  {
    symbol: 'OUSG',
    onChainName: 'Ondo Short-Term U.S. Government Bond Fund',
    address: '0x1B19C19393e2d034D8Ff31ff34c81252FcBbee92',
    decimals: 18,
    addressSource: { url: ondoAddresses, issuer: true, note: 'listed as "The OUSG token" on Ethereum' },
    issuer: { entity: 'Ondo I LP', jurisdiction: 'Delaware, United States', role: 'issuer (limited partnership)', source: 'https://ondo.finance/ousg' },
    registryAsk: { company: 'Ondo I LP', jurisdiction: 'Delaware, United States', askKey: 'ondo-i-lp', basis: 'ondo.finance/ousg' },
    watchAsk: { intent: 'NEWS_SEARCH_GENERAL', params: { query: 'Ondo Finance OUSG tokenized treasury fund' } },
    holderAsk: true,
    nav: { kind: 'oracle', address: '0x9Cad45a8BF0Ed41Ff33074449B357C7a1fAb4094', fn: 'getAssetPrice', arg: '0x1B19C19393e2d034D8Ff31ff34c81252FcBbee92', decimals: 18, label: 'OndoOracle.getAssetPrice(OUSG)', source: ondoAddresses },
    controls: [
      { label: 'paused', sig: 'function paused() view returns (bool)', meaning: 'a paused token cannot move' },
      { label: 'KYC registry (token)', sig: 'function kycRegistry() view returns (address)', meaning: 'the registry the token checks on every transfer' },
      { label: 'KYC requirement group', sig: 'function kycRequirementGroup() view returns (uint256)', meaning: 'the KYC group a holder must be in' },
      { label: 'default admin (role member 0)', sig: 'function getRoleMember(bytes32,uint256) view returns (address)', args: ['0x0000000000000000000000000000000000000000000000000000000000000000', 0n], meaning: 'holds DEFAULT_ADMIN_ROLE: can grant every other role' },
      { label: 'default admin count', sig: 'function getRoleMemberCount(bytes32) view returns (uint256)', args: ['0x0000000000000000000000000000000000000000000000000000000000000000'], meaning: 'how many addresses hold DEFAULT_ADMIN_ROLE' },
    ],
    issuerSaysTransfers: 'restricted',
    issuerTotals: [{ label: 'Ondo: current TVL (all chains)', extractLabel: 'tvl', meaning: 'all-chains value USD' }],
    disclosures: [
      { topic: 'issuer', quote: 'The issuer of OUSG is Ondo I LP, a Delaware (USA) limited partnership.', url: 'https://ondo.finance/ousg', asOf: null, marker: 'Ondo I LP', readBy: 'raw' },
      { topic: 'eligibility', quote: 'available solely to persons who are accredited investors ... and qualified purchasers', url: 'https://ondo.finance/ousg', asOf: null, marker: 'qualified purchasers', readBy: 'raw' },
      { topic: 'fees', quote: 'Instant Redemption, 0% Fee ... Management fees are capped at 0.15% and waived until January 1, 2027.', url: 'https://ondo.finance/ousg', asOf: null, marker: 'waived until January 1, 2027', readBy: 'raw', extract: { label: 'tvl', pattern: 'Current TVL\\s*\\$\\s*([\\d.,]+\\s*[MB])' } },
      { topic: 'redemption', quote: 'The minimum for instant redemptions is $5K; the minimum for non-instant redemption is $50K.', url: 'https://docs.ondo.finance/qualified-access-products/ousg/redeeming.md', asOf: null, marker: 'the minimum for non-instant redemption', readBy: 'raw' },
      { topic: 'redemption', quote: 'If you do an instant redemption, the redemption takes place as an atomic transaction so you will receive your USDC at the same time as you send in your OUSG for redemption.', url: 'https://docs.ondo.finance/qualified-access-products/ousg/redeeming.md', asOf: null, marker: 'atomic transaction', readBy: 'raw' },
      { topic: 'transfers', quote: 'OndoIDRegistry 0xcf6958D69d535FD03BD6Df3F4fe6CDcd127D97df: "Addresses that can hold OUSG are stored via this contract"', url: ondoAddresses, asOf: null, marker: '0xcf6958D69d535FD03BD6Df3F4fe6CDcd127D97df', readBy: 'raw' },
    ],
    expectControl: [{ label: 'KYC registry (token)', address: '0xcf6958D69d535FD03BD6Df3F4fe6CDcd127D97df', disclosure: 5 }],
    offChain: [
      'NAV: published on chain by OndoOracle (read at the pinned block); it is updated by Ondo each business day, so it is the issuer\'s figure, not an independent mark',
      'Eligibility: accredited investors and qualified purchasers, checked by Ondo at onboarding, not by the chain',
      'Underlying holdings (BlackRock, Franklin, WisdomTree, Fidelity funds, bank deposits, USDC per Ondo\'s docs): not on chain',
    ],
  },
  {
    symbol: 'USDY',
    onChainName: 'Ondo U.S. Dollar Yield',
    address: '0x96F6eF951840721AdBF46Ac996b59E0235CB985C',
    decimals: 18,
    addressSource: { url: ondoAddresses, issuer: true, note: 'listed as "The USDY token on Ethereum"' },
    issuer: { entity: 'Ondo Global Markets (BVI) Limited', jurisdiction: 'British Virgin Islands', role: 'issuer (BVI business company)', source: 'https://ondo.finance/usdy' },
    registryAsk: { company: 'Ondo Global Markets (BVI) Limited', jurisdiction: 'British Virgin Islands', askKey: 'ondo-global-markets-bvi', basis: 'ondo.finance/usdy' },
    watchAsk: { intent: 'NEWS_SEARCH_GENERAL', params: { query: 'Ondo USDY tokenized note' } },
    holderAsk: true,
    nav: { kind: 'oracle', address: '0x87b126e5518b6a1Bb8465779b4607C45C643DF90', fn: 'getPrice', decimals: 18, label: 'USDYOracleWrapper.getPrice()', source: ondoAddresses },
    controls: [
      { label: 'paused', sig: 'function paused() view returns (bool)', meaning: 'a paused token cannot move' },
      { label: 'allowlist', sig: 'function allowlist() view returns (address)', meaning: 'allowlist contract the token consults' },
      { label: 'blocklist', sig: 'function blocklist() view returns (address)', meaning: 'addresses Ondo has blocked' },
      { label: 'sanctions list', sig: 'function sanctionsList() view returns (address)', meaning: 'sanctions oracle checked on transfer' },
    ],
    issuerSaysTransfers: 'open',
    issuerTotals: [{ label: 'Ondo: value of USDY outstanding (all chains)', extractLabel: 'outstanding', meaning: 'all-chains value USD' }],
    disclosures: [
      { topic: 'issuer', quote: 'USDY tokens are issued by Ondo Global Markets (BVI) Limited, a British Virgin Islands business company.', url: 'https://ondo.finance/usdy', asOf: null, marker: 'British Virgin Islands business company', readBy: 'raw' },
      { topic: 'issuer', quote: 'The same page\'s fact table says: "Issuer Domicile United States"', url: 'https://ondo.finance/usdy', asOf: null, marker: 'Issuer Domicile United States', readBy: 'raw' },
      { topic: 'transfers', quote: 'Transferability: Freely Transferrable (footnote: subject to jurisdictional and other restrictions, including non-availability in the US)', url: 'https://ondo.finance/usdy', asOf: null, marker: 'Freely Transferrable', readBy: 'raw', extract: { label: 'outstanding', pattern: 'Value of USDY Outstanding\\D{0,6}\\$\\s*([\\d.,]+\\s*[MB])' } },
      { topic: 'eligibility', quote: 'accessible to qualifying non-US individual and institutional investors', url: 'https://docs.ondo.finance/general-access-products/usdy/basics', asOf: null, marker: 'qualifying non-US individual and institutional investors', readBy: 'raw' },
      { topic: 'assets', quote: 'USDY issued before 15 Dec 2025 is secured by short-term US Treasuries and bank demand deposits; later issuance by shares of the iShares Short Treasury Bond ETF', url: 'https://docs.ondo.finance/general-access-products/usdy/basics', asOf: null, marker: 'iShares Short Treasury Bond ETF', readBy: 'raw' },
      { topic: 'redemption', quote: 'Instant redeem rate limits depend on the available onchain liquidity', url: 'https://docs.ondo.finance/general-access-products/usdy/rate-limits.md', asOf: null, marker: 'Instant redeem rate limits depend on the available onchain liquidity', readBy: 'raw' },
      { topic: 'nav', quote: 'USDYOracleWrapper 0x87b126e5518b6a1Bb8465779b4607C45C643DF90: "A stable entry point for reading the USDY price"; the ContinuousPriceOracle is "The USDY price oracle from November 1, 2026"', url: ondoAddresses, asOf: '2026-11-01 (oracle change)', marker: '0x87b126e5518b6a1Bb8465779b4607C45C643DF90', readBy: 'raw' },
    ],
    conflicts: [{ text: 'Issuer domicile: the page names the issuer as "Ondo Global Markets (BVI) Limited, a British Virgin Islands business company", and its own fact table says "Issuer Domicile United States"', disclosures: [0, 1] }],
    offChain: [
      'NAV: on chain through Ondo\'s oracle wrapper (the issuer\'s own rate), not an independent price',
      'Eligibility: non-US persons only; the chain enforces a blocklist and a sanctions oracle, not nationality',
      'Collateral: Ondo reports the underlying assets and a collateralisation ratio off chain (daily and monthly attestation reports), not on chain',
    ],
  },
  {
    symbol: 'USTB',
    onChainName: 'Invesco Short Duration US Government Securities Fund',
    address: '0x43415eB6ff9DB7E26A15b704e7A3eDCe97d31C4e',
    decimals: 6,
    addressSource: { url: 'https://docs.superstate.com/investors/smart-contracts.md', issuer: true, note: 'listed as "USTB Token Proxy"' },
    issuer: { entity: 'Invesco Short Duration US Government Securities Fund, a series of a Delaware Statutory Trust (investment manager Invesco Advisers, Inc.; transfer agent Superstate Services LLC)', jurisdiction: 'Delaware, United States', role: 'fund', source: 'https://www.superstate.com/ustb' },
    registryAsk: { company: 'Superstate Services LLC', jurisdiction: 'United States', askKey: 'superstate-services-llc', basis: 'named as transfer agent on superstate.com/ustb; the trust\'s own name is not on the pages read' },
    watchAsk: { intent: 'REGULATORY_FILING_MONITOR_GENERAL', params: { entity: 'Superstate Short Duration US Government Securities Fund USTB', period: 'last 12 months' } },
    holderAsk: true,
    nav: { kind: 'oracle', address: '0xe4fa682f94610ccd170680cc3b045d77d9e528a8', fn: 'latestRoundData', decimals: 6, label: 'Superstate USTB Continuous Price Oracle', source: 'https://docs.superstate.com/investors/smart-contracts.md', expectDescription: 'Realtime USTB Net Asset Value per Share (NAV/S) Oracle' },
    controls: [
      { label: 'owner', sig: 'function owner() view returns (address)', meaning: 'Superstate admin: mints, allowlists and can force-burn (per Superstate docs)' },
      { label: 'paused', sig: 'function paused() view returns (bool)', meaning: 'a paused token cannot move' },
      { label: 'accounting paused', sig: 'function accountingPaused() view returns (bool)', meaning: 'mints and burns stopped' },
      { label: 'allowlist', sig: 'function allowlist() view returns (address)', meaning: 'allowlist the token checks' },
    ],
    issuerSaysTransfers: 'restricted',
    issuerTotals: [{ label: 'Superstate: assets under management (all networks)', extractLabel: 'aum', meaning: 'all-chains value USD' }],
    disclosures: [
      { topic: 'issuer', quote: 'Investment manager "Invesco Advisers, Inc."; transfer agent "Superstate Services LLC"; "The Fund is a series of a Delaware Statutory Trust"; administrator "The Bank of New York Mellon"', url: 'https://www.superstate.com/ustb', asOf: 'As of Nov 30, 2026', marker: 'Delaware Statutory Trust', readBy: 'raw', extract: { label: 'aum', pattern: 'Assets under management\\s*\\$([\\d,]+)' } },
      { topic: 'eligibility', quote: 'Shares will be offered solely to persons who are accredited investors and are also qualified purchasers or knowledgeable employees.', url: 'https://www.superstate.com/ustb', asOf: null, marker: 'accredited investors and are also qualified purchasers', readBy: 'raw' },
      { topic: 'eligibility', quote: 'Fund page fact table: "Minimum investment" "$1,000,000"', url: 'https://www.superstate.com/ustb', asOf: 'As of Nov 30, 2026', marker: '$1,000,000', readBy: 'raw' },
      { topic: 'eligibility', quote: 'The minimum initial investment is $100,000 unless waived by Superstate.', url: 'https://docs.superstate.com/investors/tokenized-funds/available-funds/invesco-ustb.md', asOf: null, marker: 'minimum initial investment is $100,000', readBy: 'raw' },
      { topic: 'transfers', quote: 'USTB is freely transferable between wallet addresses on the Allowlist.', url: 'https://docs.superstate.com/investors/tokenized-funds/available-funds/invesco-ustb.md', asOf: null, marker: 'freely transferable between wallet addresses on the Allowlist', readBy: 'raw' },
      { topic: 'redemption', quote: 'Proceeds are paid as U.S. Dollars to a bank account, or USDC to an Ethereum, Solana, or Plume address', url: 'https://docs.superstate.com/investors/tokenized-funds/available-funds/invesco-ustb.md', asOf: null, marker: 'Proceeds are paid as U.S. Dollars to a bank account, or USDC', readBy: 'raw' },
      { topic: 'address', quote: 'Superstate USTB Continuous Price Oracle 0xe4fa682f94610ccd170680cc3b045d77d9e528a8; AllowlistV4 Proxy 0xBcBC2b4FB2AbE1C598C9ea91E0b03338e4728D1f. "Our smart contracts are upgradable and various functions are gated behind the Superstate Admin Address"', url: 'https://docs.superstate.com/investors/smart-contracts.md', asOf: null, marker: '0xBcBC2b4FB2AbE1C598C9ea91E0b03338e4728D1f', readBy: 'raw' },
    ],
    expectControl: [{ label: 'allowlist', address: '0xBcBC2b4FB2AbE1C598C9ea91E0b03338e4728D1f', disclosure: 6 }],
    conflicts: [{ text: 'Minimum investment: "$1,000,000" on the fund page, "$100,000 unless waived by Superstate" in the docs', disclosures: [2, 3] }],
    offChain: [
      'NAV: Superstate\'s continuous oracle (on chain, read at the pinned block) extrapolates the administrator\'s prior valuations; the struck NAV is off chain',
      'Eligibility: accredited investors who are also qualified purchasers; the minimum is $1,000,000 on the fund page and $100,000 in the docs',
      'Redemption: same-day, USD to a bank or USDC on Ethereum, Solana or Plume (issuer docs)',
    ],
  },
  {
    symbol: 'BENJI',
    onChainName: 'Franklin OnChain U.S. Government Money Fund',
    address: '0x3DDc84940Ab509C11B20B76B466933f40b750dc9',
    decimals: 18,
    addressSource: { url: 'https://digitalassets.franklintempleton.com/benji/benji-contracts/', issuer: true, note: 'listed as "BENJI (Ethereum) Fund Token"' },
    issuer: { entity: 'Franklin OnChain U.S. Government Money Fund (FOBXX), a series of Franklin Templeton Trust (SEC CIK 1786958)', jurisdiction: 'United States', role: 'registered money market fund', source: 'https://www.sec.gov/Archives/edgar/data/1786958/000165558926001138/c497k.htm' },
    registryAsk: { company: 'Franklin Templeton Trust', jurisdiction: 'United States', askKey: 'franklin-templeton-trust', basis: 'SEC registrant of FOBXX' },
    watchAsk: { intent: 'REGULATORY_FILING_MONITOR_GENERAL', params: { entity: 'Franklin OnChain U.S. Government Money Fund FOBXX', period: 'last 12 months' } },
    holderAsk: false,
    nav: { kind: 'fixed', value: 1, basis: 'issuer: "The Fund also tries to maintain a stable $1.00 share price"; 1 share = 1 BENJI token' },
    controls: [
      { label: 'Transfer Agent Module has code', sig: '__code__:0x8C8Bfc3151C2161a4baD77268e246A08e5D9c666', meaning: 'the Transfer Agent Module Franklin lists for Ethereum is a deployed contract' },
    ],
    issuerSaysTransfers: 'restricted',
    disclosures: [
      { topic: 'address', quote: 'BENJI (Ethereum) Fund Token 0x3DDc84940Ab509C11B20B76B466933f40b750dc9 ... Transfer Agent Module 0x8C8Bfc3151C2161a4baD77268e246A08e5D9c666', url: 'https://digitalassets.franklintempleton.com/benji/benji-contracts/', asOf: null, marker: '0x8C8Bfc3151C2161a4baD77268e246A08e5D9c666', readBy: 'raw' },
      { topic: 'assets', quote: 'The Fund invests at least 99.5% of its total assets in Government securities, cash and repurchase agreements', url: 'https://www.sec.gov/Archives/edgar/data/1786958/000165558926001138/c497k.htm', asOf: '2026-08-01 (summary prospectus)', marker: null, readBy: 'rendered' },
      { topic: 'nav', quote: 'The Fund also tries to maintain a stable $1.00 share price.', url: 'https://www.sec.gov/Archives/edgar/data/1786958/000165558926001138/c497k.htm', asOf: '2026-08-01 (summary prospectus)', marker: null, readBy: 'rendered' },
      { topic: 'transfers', quote: 'The Fund\'s transfer agent maintains the official record of share ownership via a proprietary blockchain-integrated system ... incorporate a whitelist of permissioned wallets into the relevant smart contract ... limit the transferability of, Fund shares.', url: 'https://www.sec.gov/Archives/edgar/data/1786958/000165558926001138/c497k.htm', asOf: '2026-08-01 (summary prospectus)', marker: null, readBy: 'rendered' },
      { topic: 'redemption', quote: 'The minimum initial purchase for most accounts is $20; shares are redeemed through the App or the Institutional Web Portal, during normal business hours on business days', url: 'https://www.sec.gov/Archives/edgar/data/1786958/000165558926001138/c497k.htm', asOf: '2026-08-01 (summary prospectus)', marker: null, readBy: 'rendered' },
    ],
    offChain: [
      'Ownership of record: the transfer agent\'s system is the official record, not the token: the chain shows tokens, the fund\'s books show shares',
      'NAV: a stable $1.00 is the fund\'s aim, not on chain',
      'Redemption: through Franklin\'s app or institutional portal in USD, business hours only',
    ],
  },
  {
    symbol: 'WTGXX',
    onChainName: 'WisdomTree Government Money Market Digital Fund',
    currentName: { name: 'WisdomTree Treasury Money Market Digital Fund', source: 'https://ir.wisdomtree.com/news-events/press-releases/detail/777/wisdomtree-to-launch-247-trading-and-instant-settlement' },
    address: '0x1feCF3d9d4Fee7f2c02917A66028a48C6706c179',
    decimals: 18,
    addressSource: { url: 'https://ir.wisdomtree.com/news-events/press-releases/detail/704/wisdomtree-launches-new-platform---wisdomtree-connect', issuer: true, note: '"The Ethereum token address for WTGXX is ..." (WisdomTree release, 18 Sep 2024)' },
    issuer: { entity: 'WisdomTree Treasury Money Market Digital Fund (WTGXX), a series of WisdomTree Digital Trust (SEC CIK 1859001)', jurisdiction: 'United States', role: 'registered money market fund; transfer agent WisdomTree Transfers, Inc.', source: 'https://www.sec.gov/Archives/edgar/data/1859001/000121465926013805/pea106113262497.htm' },
    registryAsk: { company: 'WisdomTree Digital Trust', jurisdiction: 'United States', askKey: 'wisdomtree-digital-trust', basis: 'SEC registrant of WTGXX' },
    watchAsk: { intent: 'REGULATORY_FILING_MONITOR_GENERAL', params: { entity: 'WisdomTree Treasury Money Market Digital Fund WTGXX', period: 'last 12 months' } },
    holderAsk: false,
    nav: { kind: 'fixed', value: 1, basis: 'issuer: "seeks to preserve the value of your investment at $1.00 per share"' },
    controls: [
      { label: 'implementation', sig: 'function getImplementation() view returns (address)', meaning: 'upgradeable proxy: the logic contract WisdomTree can replace' },
    ],
    issuerSaysTransfers: null,
    disclosures: [
      { topic: 'address', quote: 'The Ethereum token address for WTGXX is 0x1feCF3d9d4Fee7f2c02917A66028a48C6706c179.', url: 'https://ir.wisdomtree.com/news-events/press-releases/detail/704/wisdomtree-launches-new-platform---wisdomtree-connect', asOf: '2024-09-18', marker: 'The Ethereum token address for WTGXX is', readBy: 'raw' },
      { topic: 'nav', quote: 'Although the Fund seeks to preserve the value of your investment at $1.00 per share, it cannot guarantee it will do so.', url: 'https://ir.wisdomtree.com/news-events/press-releases/detail/704/wisdomtree-launches-new-platform---wisdomtree-connect', asOf: '2024-09-18', marker: '$1.00 per share', readBy: 'raw' },
      { topic: 'eligibility', quote: 'Once onboarded, institutional users will be able to purchase or redeem via US dollars.', url: 'https://ir.wisdomtree.com/news-events/press-releases/detail/704/wisdomtree-launches-new-platform---wisdomtree-connect', asOf: '2024-09-18', marker: 'purchase or redeem via US dollars', readBy: 'raw' },
      { topic: 'redemption', quote: 'USDC will initially be the available stablecoin for these trades. Read more about the WisdomTree Treasury Money Market Digital Fund here.', url: 'https://ir.wisdomtree.com/news-events/press-releases/detail/777/wisdomtree-to-launch-247-trading-and-instant-settlement', asOf: '2026-02-24', marker: 'USDC will initially be the available stablecoin', readBy: 'raw' },
    ],
    offChain: [
      'NAV: $1.00 is the fund\'s aim, not on chain',
      'Name: WisdomTree now calls the fund "WisdomTree Treasury Money Market Digital Fund"; the token still answers name() with the old "Government" name',
      'Transfer restrictions: no WisdomTree page read states them; the run tests a transfer to a fresh address instead',
      'AUM: wisdomtree.com refused scripted fetches (HTTP 403), so no issuer total is compared',
    ],
  },
  {
    symbol: 'bIB01',
    onChainName: 'Backed IB01 $ Treasury Bond 0-1yr',
    address: '0xCA30c93B02514f86d5C86a6e375E3A330B435Fb5',
    decimals: 18,
    addressSource: { url: 'https://assets.backed.fi/products/bib01', issuer: true, note: 'Ethereum entry under "Smart Contracts" on the product page' },
    issuer: { entity: 'Backed Assets (JE) Limited', jurisdiction: 'Jersey', role: 'issuer; tokenizer Backed Finance AG', source: 'https://assets.backed.fi/products/bib01' },
    registryAsk: { company: 'Backed Assets (JE) Limited', jurisdiction: 'Jersey', askKey: 'backed-assets-je', basis: 'termination notice of 13 Nov 2026' },
    watchAsk: { intent: 'NEWS_SEARCH_GENERAL', params: { query: 'Backed Finance bTokens termination' } },
    holderAsk: false,
    nav: { kind: 'offchain', basis: 'bIB01 tracks the iShares $ Treasury Bond 0-1yr UCITS ETF (IE00BGSF1X88); its price is not on chain' },
    controls: [
      { label: 'owner', sig: 'function owner() view returns (address)', meaning: 'can set minter, burner, pauser and the sanctions list' },
      { label: 'minter', sig: 'function minter() view returns (address)', meaning: 'can mint' },
      { label: 'burner', sig: 'function burner() view returns (address)', meaning: 'can burn' },
      { label: 'pauser', sig: 'function pauser() view returns (address)', meaning: 'can pause transfers' },
      { label: 'sanctions list', sig: 'function sanctionsList() view returns (address)', meaning: 'sanctions oracle checked on transfer' },
    ],
    issuerSaysTransfers: null,
    termination: { date: '2026-12-31', quote: 'The Termination Date for each Terminated Product is 31 December 2026 ... The Issuer does not intend to charge Investor Fees in respect of the redemption of the Terminated Products.', url: 'https://cdn.prod.website-files.com/655f3efc4be468487052e35a/6af720c5064bb6493a1a59ce_Termination%20Notice%20-%20bToken%20Products%20(Nr%201-17).pdf' },
    disclosures: [
      { topic: 'status', quote: 'bTokens are no longer available for new issuance. Redemption is fully supported for existing holders.', url: 'https://assets.backed.fi/products/bib01', asOf: 'Last updated on February 5, 2026', marker: 'no longer available for new issuance', readBy: 'raw' },
      { topic: 'status', quote: 'Termination notice: issuer Backed Assets (JE) Limited, St. Helier, Jersey, dated 13 November 2026; "The Termination Date for each Terminated Product is 31 December 2026"', url: 'https://cdn.prod.website-files.com/655f3efc4be468487052e35a/6af720c5064bb6493a1a59ce_Termination%20Notice%20-%20bToken%20Products%20(Nr%201-17).pdf', asOf: '2026-11-13', marker: null, readBy: 'pdf' },
      { topic: 'assets', quote: 'Underlying: iShares $ Treasury Bond 0-1yr UCITS ETF, ISIN IE00BGSF1X88', url: 'https://assets.backed.fi/products/bib01', asOf: 'Last updated on February 5, 2026', marker: 'IE00BGSF1X88', readBy: 'raw' },
      { topic: 'eligibility', quote: 'You will only be able to purchase from us Backed tokenized financial assets if you qualify as a "Qualified Investor"', url: 'https://assets.backed.fi/products/bib01', asOf: null, marker: 'Qualified Investor', readBy: 'raw' },
    ],
    offChain: [
      'Price: the ETF trades off chain; no on-chain NAV, so no mark is struck',
      'Termination: every bToken ends on 31 December 2026; holders must redeem with the issuer (no fee, per the notice) or sell before then',
      'Eligibility: qualified investors, not US persons; the chain enforces only a sanctions oracle',
    ],
  },
  {
    symbol: 'bCSPX',
    onChainName: 'Backed CSPX Core S&P 500',
    address: '0x1e2c4fb7ede391d116e6b41cd0608260e8801d59',
    decimals: 18,
    addressSource: { url: 'https://assets.backed.fi/products/bcspx', issuer: true, note: 'Ethereum entry under "Smart Contracts" on the product page' },
    issuer: { entity: 'Backed Assets (JE) Limited', jurisdiction: 'Jersey', role: 'issuer; tokenizer Backed Finance AG', source: 'https://assets.backed.fi/products/bcspx' },
    registryAsk: { company: 'Backed Assets (JE) Limited', jurisdiction: 'Jersey', askKey: 'backed-assets-je', basis: 'termination notice of 13 Nov 2026' },
    watchAsk: { intent: 'NEWS_SEARCH_GENERAL', params: { query: 'Backed bCSPX tokenized S&P 500 ETF' } },
    holderAsk: false,
    nav: { kind: 'offchain', basis: 'bCSPX tracks the iShares Core S&P 500 UCITS ETF (IE00B5BMR087); its price is not on chain' },
    controls: [
      { label: 'owner', sig: 'function owner() view returns (address)', meaning: 'can set minter, burner, pauser and the sanctions list' },
      { label: 'minter', sig: 'function minter() view returns (address)', meaning: 'can mint' },
      { label: 'burner', sig: 'function burner() view returns (address)', meaning: 'can burn' },
      { label: 'pauser', sig: 'function pauser() view returns (address)', meaning: 'can pause transfers' },
      { label: 'sanctions list', sig: 'function sanctionsList() view returns (address)', meaning: 'sanctions oracle checked on transfer' },
    ],
    issuerSaysTransfers: null,
    termination: { date: '2026-12-31', quote: 'The Termination Date for each Terminated Product is 31 December 2026 ... The Issuer does not intend to charge Investor Fees in respect of the redemption of the Terminated Products.', url: 'https://cdn.prod.website-files.com/655f3efc4be468487052e35a/6af720c5064bb6493a1a59ce_Termination%20Notice%20-%20bToken%20Products%20(Nr%201-17).pdf' },
    disclosures: [
      { topic: 'status', quote: 'bTokens are no longer available for new issuance. Redemption is fully supported for existing holders.', url: 'https://assets.backed.fi/products/bcspx', asOf: null, marker: 'no longer available for new issuance', readBy: 'raw' },
      { topic: 'assets', quote: 'Underlying: iShares Core S&P 500 UCITS ETF, ISIN IE00B5BMR087', url: 'https://assets.backed.fi/products/bcspx', asOf: null, marker: 'IE00B5BMR087', readBy: 'raw' },
    ],
    offChain: [
      'Price: the ETF trades off chain; no on-chain NAV, so no mark is struck',
      'Termination: ends on 31 December 2026 (same notice as bIB01)',
    ],
  },
  {
    symbol: 'USYC',
    onChainName: 'US Yield Coin',
    address: '0x136471a34f6ef19fE571EFFC1CA711fdb8E49f2b',
    decimals: 6,
    addressSource: { url: 'https://developers.circle.com/tokenized/usyc/smart-contracts', issuer: true, note: 'Circle developer docs' },
    issuer: { entity: 'Circle International Bermuda Limited (for Hashnote International Short Duration Yield Fund Ltd., a CIMA-licensed Cayman fund)', jurisdiction: 'Bermuda', role: 'issuer, regulated by the Bermuda Monetary Authority', source: 'https://developers.circle.com/tokenized/usyc/overview.md' },
    registryAsk: { company: 'Circle International Bermuda Limited', jurisdiction: 'Bermuda', askKey: 'circle-international-bermuda', basis: 'Circle developer docs' },
    watchAsk: { intent: 'NEWS_SEARCH_GENERAL', params: { query: 'Circle USYC tokenized money market fund' } },
    holderAsk: false,
    nav: { kind: 'oracle', address: '0x74f2199AEb743f68f05943e5715A33EaF2b61f53', fn: 'latestRoundData', decimals: 18, label: 'USYC oracle (Circle docs)', source: 'https://developers.circle.com/tokenized/usyc/smart-contracts', expectDescription: 'USYC / USD' },
    controls: [
      { label: 'owner', sig: 'function owner() view returns (address)', meaning: 'token owner' },
      { label: 'authority', sig: 'function authority() view returns (address)', meaning: 'the authority contract that gates calls (entitlements)' },
    ],
    issuerSaysTransfers: 'restricted',
    disclosures: [
      { topic: 'issuer', quote: 'USYC is issued by Circle International Bermuda Limited, regulated by the Bermuda Monetary Authority (BMA), and represents an interest in a Cayman Islands mutual fund licensed by the Cayman Islands Monetary Authority (CIMA).', url: 'https://developers.circle.com/tokenized/usyc/overview.md', asOf: null, marker: 'Circle International Bermuda Limited', readBy: 'raw' },
      { topic: 'eligibility', quote: 'USYC is available only to entities that are not U.S. Persons, as defined in Regulation S under the Securities Act of 1933. Eligibility restrictions apply.', url: 'https://developers.circle.com/tokenized/usyc/overview.md', asOf: null, marker: 'not U.S. Persons', readBy: 'raw' },
      { topic: 'redemption', quote: 'USYC positions are entered or exited by exchanging USDC. Subscriptions and redemptions settle atomically in real time (T+0).', url: 'https://developers.circle.com/tokenized/usyc/overview.md', asOf: null, marker: 'settle atomically in real time (T+0)', readBy: 'raw' },
      { topic: 'nav', quote: 'The token price and fund holdings are published through an onchain Oracle.', url: 'https://developers.circle.com/tokenized/usyc/overview.md', asOf: null, marker: 'published through an onchain Oracle', readBy: 'raw' },
      { topic: 'address', quote: 'USYC 0x136471a34f6ef19fE571EFFC1CA711fdb8E49f2b; Oracle 0x74f2199AEb743f68f05943e5715A33EaF2b61f53', url: 'https://developers.circle.com/tokenized/usyc/smart-contracts', asOf: null, marker: '0x74f2199AEb743f68f05943e5715A33EaF2b61f53', readBy: 'raw' },
    ],
    offChain: [
      'Eligibility: non-US entities only (Regulation S), enforced at onboarding and by on-chain entitlements',
      'Minimums and fees: not stated on the Circle pages read',
    ],
  },
];
