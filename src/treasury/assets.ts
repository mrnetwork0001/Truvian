/**
 * The stablecoins the treasury desk covers (Ethereum use case #51), and the
 * example portfolios it is applied to.
 *
 * Every contract address below was read back on chain on 30 Nov 2026 before
 * it was written here (symbol(), decimals(), a Chainlink feed's description(),
 * a pool's coins()/token0()/token1(), the LitePSM's gem() and pocket(), Aave's
 * getReserveData()), and the report reads them again on every run: a wrong
 * address turns into a failed check, not a wrong number.
 *
 * Issuer disclosures were read from the issuers' own pages on 30 Nov 2026
 * (quoted, with the date each page gives). The run fetches each page again
 * and records whether it still answers and still carries the quoted date.
 */
import type { EvmChain } from './rpc.js';

export type Symbol = 'USDC' | 'USDT' | 'DAI' | 'USDS' | 'PYUSD';

export interface Deployment {
  chain: Extract<EvmChain, 'ethereum' | 'base'>;
  address: `0x${string}`;
  decimals: number;
  /** How the token on this chain is issued; checked on chain where a bridge function exists */
  issuance: 'issuer-native' | 'bridged' | 'unknown';
}

export interface Stablecoin {
  symbol: Symbol;
  issuer: string;
  /** How a holder gets dollars back */
  model: string;
  deployments: Deployment[];
  /** Chainlink <SYMBOL> / USD on Ethereum (8 decimals); description() is checked on every run */
  chainlinkUsd: `0x${string}`;
  /** Aave v3 reserves to read (supply rate, available liquidity) */
  aave: Array<Extract<EvmChain, 'ethereum' | 'base'>>;
  /** Telegraph CRYPTO_YIELD_RATE asks (Aave v3), per chain */
  yieldAsks: Array<Extract<EvmChain, 'ethereum' | 'base'>>;
  /** Telegraph ASSET_RESERVE_ATTESTATION ask, for fiat-backed issuers */
  reserveAsk: boolean;
  news: string;
}

export const STABLECOINS: Stablecoin[] = [
  {
    symbol: 'USDC', issuer: 'Circle', model: 'fiat-backed; redeemable 1:1 with Circle through a Circle Mint account',
    deployments: [
      { chain: 'ethereum', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6, issuance: 'issuer-native' },
      { chain: 'base', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6, issuance: 'issuer-native' },
    ],
    chainlinkUsd: '0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6', aave: ['ethereum', 'base'], yieldAsks: ['ethereum', 'base'], reserveAsk: true, news: 'Circle USDC',
  },
  {
    symbol: 'USDT', issuer: 'Tether', model: 'fiat-backed; redeemable with Tether by verified customers, minimum 100,000 USD',
    deployments: [
      { chain: 'ethereum', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6, issuance: 'issuer-native' },
      { chain: 'base', address: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2', decimals: 6, issuance: 'bridged' },
    ],
    chainlinkUsd: '0x3E7d1eAB13ad0104d2750B8863b489D65364e32D', aave: ['ethereum'], yieldAsks: ['ethereum'], reserveAsk: true, news: 'Tether USDT',
  },
  {
    symbol: 'DAI', issuer: 'Sky (formerly MakerDAO)', model: 'crypto- and RWA-collateralised; no issuer redemption, 1:1 swap to USDC through the LitePSM',
    deployments: [
      { chain: 'ethereum', address: '0x6B175474E89094C44Da98b954EedeAC495271d0F', decimals: 18, issuance: 'issuer-native' },
      { chain: 'base', address: '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb', decimals: 18, issuance: 'bridged' },
    ],
    chainlinkUsd: '0xAed0c38402a5d19df6E4c03F4E2DceD6e29c1ee9', aave: [], yieldAsks: [], reserveAsk: false, news: 'Sky USDS DAI stablecoin',
  },
  {
    symbol: 'USDS', issuer: 'Sky', model: 'Sky stablecoin, 1:1 convertible with DAI; no issuer redemption, 1:1 swap to USDC',
    deployments: [
      { chain: 'ethereum', address: '0xdC035D45d973E3EC169d2276DDab16f1e407384F', decimals: 18, issuance: 'issuer-native' },
      { chain: 'base', address: '0x820C137fa70C8691f0e44Dc420a5e53c168921Dc', decimals: 18, issuance: 'unknown' },
    ],
    chainlinkUsd: '0xfF30586cD0F29eD462364C7e81375FC0C71219b1', aave: [], yieldAsks: [], reserveAsk: false, news: 'Sky USDS',
  },
  {
    symbol: 'PYUSD', issuer: 'Paxos (for PayPal)', model: 'fiat-backed; redeemable with Paxos by Paxos customers, no redemption fee',
    deployments: [{ chain: 'ethereum', address: '0x6c3ea9036406852006290770BEdFcAbA0e23A0e8', decimals: 6, issuance: 'issuer-native' }],
    chainlinkUsd: '0x8f1dF6D7F2db73eECE86a18b4381F4707b918FB1', aave: ['ethereum'], yieldAsks: ['ethereum'], reserveAsk: true, news: 'PayPal PYUSD',
  },
];

export const AAVE_POOL: Record<'ethereum' | 'base', `0x${string}`> = {
  ethereum: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
  base: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
};

/** Sky's LitePSM (USDC): gem() is USDC, the USDC sits in pocket(); tin/tout are the swap fees (WAD). */
export const LITE_PSM = { address: '0xf6e72Db5454dd049d0788e411b06CfAF16853042', pocket: '0x37305B1cD40574E4C5Ce33f8e8306Be057fD7341' } as const;
/** sUSDS (Sky Savings Rate, ssr() per second, RAY). */
export const SUSDS = '0xa3931d71877C0E7a3148CB7Eb4463524FEc27fbD' as const;
/** Base's OptimismPortal on Ethereum: how long a withdrawal from Base waits before it can be finalised. */
export const BASE_PORTAL = '0x49048044D57e1C92A77f79988d21Fa8fAF74E97e' as const;

/** DEX pools a holder would exit through, all on Ethereum. Coins are read on every run. */
export interface ExitPool {
  key: string;
  label: string;
  address: `0x${string}`;
  kind: 'curve' | 'univ3';
  coins: Symbol[];
}

export const EXIT_POOLS: ExitPool[] = [
  { key: 'curve-3pool', label: 'Curve 3pool (DAI/USDC/USDT)', address: '0xbEbc44782C7dB0a1A60Cb6fe97d0b483032FF1C7', kind: 'curve', coins: ['DAI', 'USDC', 'USDT'] },
  { key: 'univ3-usdc-usdt', label: 'Uniswap v3 USDC/USDT 0.01%', address: '0x3416cF6C708Da44DB2624D63ea0AAef7113527C6', kind: 'univ3', coins: ['USDC', 'USDT'] },
  { key: 'curve-pyusd-usdc', label: 'Curve PYUSD/USDC', address: '0x383E6b4437b59fff47B619CBA855CA29342A8559', kind: 'curve', coins: ['PYUSD', 'USDC'] },
];

/** A disclosure as read on the issuer's page: the words quoted, and the date the page gives (null when it gives none). */
export interface Disclosure {
  symbol: Symbol;
  topic: 'reserves' | 'attestation' | 'redemption' | 'supply';
  quote: string;
  asOf: string | null;
  url: string;
  /** A string the page carried when read; the run checks whether it still does */
  marker: string | null;
}

export const DISCLOSURES_READ_ON = '2026-11-30';

export const DISCLOSURES: Disclosure[] = [
  { symbol: 'USDC', topic: 'reserves', quote: 'The majority of the USDC reserve is held in the Circle Reserve Fund (USDXX), an SEC-registered 2a-7 government money market fund.', asOf: '2026-11-23', url: 'https://www.circle.com/transparency', marker: 'USDXX' },
  { symbol: 'USDC', topic: 'attestation', quote: 'Circle publishes monthly reserve attestations by a Big Four accounting firm. (Latest linked report: October 2026.)', asOf: '2026-10', url: 'https://www.circle.com/transparency', marker: 'attestation' },
  { symbol: 'USDC', topic: 'supply', quote: '$67.8B USDC in circulation', asOf: '2026-11-23', url: 'https://www.circle.com/usdc', marker: 'circulation' },
  { symbol: 'USDC', topic: 'redemption', quote: 'You may not redeem USDC with Circle unless and until you open a Circle Mint account. / Mint is not available to individuals or small businesses.', asOf: '2026-10-15', url: 'https://www.circle.com/legal/usdc-terms', marker: 'Circle Mint' },
  { symbol: 'USDT', topic: 'reserves', quote: "All Tether tokens are pegged at 1-to-1 with a matching fiat currency and are backed 100% by Tether's Reserves.", asOf: null, url: 'https://tether.to/en/transparency/', marker: 'Reserves' },
  { symbol: 'USDT', topic: 'redemption', quote: 'Minimum Tether Token acquisition or redemption amount: 100,000 USD. Fee per redemption: the greater of $1,000 or 0.1%. Verification: 150 USD in Tether Tokens.', asOf: null, url: 'https://tether.to/en/fees/', marker: '100,000' },
  { symbol: 'USDS', topic: 'reserves', quote: 'USDS Collateral $9.62B; USDS Supply 6.21B (total and circulating supply across USDS and DAI).', asOf: null, url: 'https://sky.money/', marker: 'Collateral' },
  { symbol: 'DAI', topic: 'redemption', quote: '1:1 USDC to USDS conversion. Both ways. Swap anytime. No fees, no slippage.', asOf: null, url: 'https://sky.money/', marker: 'USDC' },
  { symbol: 'PYUSD', topic: 'attestation', quote: 'Attestation reports posted on or after February 28, 2025 are issued by KPMG LLP. (Latest linked report: October 2026.)', asOf: '2026-10', url: 'https://www.paxos.com/pyusd-transparency', marker: 'KPMG' },
  { symbol: 'PYUSD', topic: 'reserves', quote: 'Reserves are held 100% in US dollar deposits, US treasuries and cash equivalents. $2.5B+ PYUSD in circulation.', asOf: null, url: 'https://www.paxos.com/pyusd', marker: 'treasuries' },
  { symbol: 'PYUSD', topic: 'redemption', quote: 'Only Customers may purchase USD Stablecoins from us or redeem USD Stablecoins from us. / Paxos will not charge you fees for redeeming USD Stablecoins.', asOf: '2026-06-30', url: 'https://paxos.com/stablecoin-terms-conditions/', marker: 'redeem' },
];

/** Redemption terms as rules, from the disclosures above (USD). */
export const REDEMPTION: Record<Symbol, { direct: boolean; who: string; minUsd: number | null; feeUsd: (amount: number) => number | null; route: string }> = {
  USDC: { direct: true, who: 'Circle Mint account holders (not individuals or small businesses)', minUsd: null, feeUsd: () => null, route: 'Circle Mint' },
  USDT: { direct: true, who: 'verified Tether customers (150 USD verification fee)', minUsd: 100_000, feeUsd: (a) => Math.max(1_000, a * 0.001), route: 'Tether' },
  PYUSD: { direct: true, who: 'Paxos customers', minUsd: null, feeUsd: () => 0, route: 'Paxos' },
  DAI: { direct: false, who: 'anyone, through the LitePSM (USDC out)', minUsd: null, feeUsd: () => null, route: 'LitePSM swap to USDC' },
  USDS: { direct: false, who: 'anyone, converted to DAI then through the LitePSM (USDC out)', minUsd: null, feeUsd: () => null, route: 'DAI-USDS converter, then LitePSM' },
};

export interface Holding {
  symbol: Symbol;
  chain: 'ethereum' | 'base';
  venue: 'wallet' | 'aave-v3';
  usd: number;
}

export interface Portfolio {
  id: string;
  /** Always says EXAMPLE: these are representative portfolios, not a client's */
  label: string;
  purpose: string;
  holdings: Holding[];
  policy: { maxIssuerSharePct: number; mustRedeemDirect: boolean; maxPoolSharePct: number; maxAaveSharePct: number };
}

export const EXAMPLE_PORTFOLIOS: Portfolio[] = [
  {
    id: 'EX-1', label: 'EXAMPLE: corporate operating treasury, $40M', purpose: 'Operating cash a company holds on chain to pay suppliers; must be redeemable with the issuer.',
    holdings: [
      { symbol: 'USDC', chain: 'ethereum', venue: 'wallet', usd: 20_000_000 },
      { symbol: 'USDC', chain: 'base', venue: 'wallet', usd: 8_000_000 },
      { symbol: 'USDT', chain: 'ethereum', venue: 'wallet', usd: 8_000_000 },
      { symbol: 'PYUSD', chain: 'ethereum', venue: 'wallet', usd: 4_000_000 },
    ],
    policy: { maxIssuerSharePct: 60, mustRedeemDirect: true, maxPoolSharePct: 5, maxAaveSharePct: 10 },
  },
  {
    id: 'EX-2', label: 'EXAMPLE: fund yield sleeve, $15M', purpose: 'Stablecoins a fund lends on Aave v3 and holds in USDS; must be able to leave within a day.',
    holdings: [
      { symbol: 'USDC', chain: 'ethereum', venue: 'aave-v3', usd: 6_000_000 },
      { symbol: 'USDT', chain: 'ethereum', venue: 'aave-v3', usd: 4_000_000 },
      { symbol: 'USDS', chain: 'ethereum', venue: 'wallet', usd: 3_000_000 },
      { symbol: 'USDC', chain: 'base', venue: 'aave-v3', usd: 2_000_000 },
    ],
    policy: { maxIssuerSharePct: 70, mustRedeemDirect: false, maxPoolSharePct: 5, maxAaveSharePct: 10 },
  },
  {
    id: 'EX-3', label: 'EXAMPLE: payments company settlement float, $2M', purpose: 'Float a payments company keeps on Base and Ethereum to settle merchant payouts.',
    holdings: [
      { symbol: 'USDC', chain: 'base', venue: 'wallet', usd: 1_400_000 },
      { symbol: 'PYUSD', chain: 'ethereum', venue: 'wallet', usd: 550_000 },
      { symbol: 'USDT', chain: 'base', venue: 'wallet', usd: 50_000 },
    ],
    policy: { maxIssuerSharePct: 75, mustRedeemDirect: true, maxPoolSharePct: 5, maxAaveSharePct: 10 },
  },
];
