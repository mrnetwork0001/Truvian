/**
 * The chains and public RPC providers the assurance probe measures
 * (P2P.org use case #49), and the fixed things it reads on each chain.
 *
 * Every candidate below was probed on 2026-11-30 at about 23:00 UTC with
 * eth_chainId, eth_blockNumber and eth_getBlockByNumber("finalized")
 * (`npx tsx src/scripts/rpc-assurance.ts --discover` repeats the probe and
 * writes rpc-assurance/discovery.json). `measured: false` marks the ones that
 * failed then, with what they answered; they are re-probed by --discover but
 * not measured every cycle. No candidate needs a key: an endpoint that asks
 * for one is recorded as failed, never configured with ours.
 */
import { keccak256, toHex } from 'viem';

export const ASSURANCE_CHAINS = ['ethereum', 'base', 'arbitrum'] as const;
export type AssuranceChain = (typeof ASSURANCE_CHAINS)[number];

export interface Candidate {
  /** Operator, as named in reports */
  provider: string;
  url: string;
  /** Measured every cycle; false when the 2026-11-30 probe failed */
  measured: boolean;
  /** What the endpoint answered when it was ruled out */
  excluded?: string;
}

export interface ChainSpec {
  chain: AssuranceChain;
  chainId: number;
  label: string;
  /** Average block time in seconds, to turn a block lag into time */
  blockSeconds: number;
  /** A head this many blocks behind the highest observed head still counts as fresh (request timing skew) */
  freshBlocks: number;
  /** State reads are made this many blocks below the majority head (inside every full node's state window) */
  stateDepth: number;
  /** eth_getLogs consistency window (USDC Transfer logs), in blocks, ending at the finalized block: 10, the smallest limit a measured provider enforces (Blast API) */
  logsWindow: number;
  /** Range-limit probe sizes, in blocks */
  logRanges: number[];
  usdc: `0x${string}`;
  weth: `0x${string}`;
  /** A Uniswap v3 USDC/WETH 0.05% pool: its USDC balance and its logs */
  pool: `0x${string}`;
  /** An address whose native balance rarely moves, so a "now" answer can be compared */
  quiet: `0x${string}`;
  /** The chain name Telegraph intents take */
  telegraphChain: string;
  candidates: Candidate[];
}

/** vitalik.eth: holds ETH on all three chains and seldom moves it */
const QUIET = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';

/** Upgraded(address): emitted by the USDC proxy almost never, so a range query with it returns (almost) nothing and only tests the range limit */
export const UPGRADED_TOPIC = keccak256(toHex('Upgraded(address)'));
export const TRANSFER_TOPIC = keccak256(toHex('Transfer(address,address,uint256)'));

export const CHAINS: Record<AssuranceChain, ChainSpec> = {
  ethereum: {
    chain: 'ethereum', chainId: 1, label: 'Ethereum', blockSeconds: 12, freshBlocks: 1, stateDepth: 8, logsWindow: 10, logRanges: [10, 50, 100, 1_000, 10_000],
    usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    pool: '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640', quiet: QUIET, telegraphChain: 'ethereum',
    candidates: [
      { provider: 'drpc', url: 'https://eth.drpc.org', measured: true },
      { provider: 'MEV Blocker', url: 'https://rpc.mevblocker.io', measured: true },
      { provider: 'Nodies (POKT)', url: 'https://eth-pokt.nodies.app', measured: true },
      { provider: 'thirdweb', url: 'https://1.rpc.thirdweb.com', measured: true },
      { provider: 'PublicNode', url: 'https://ethereum-rpc.publicnode.com', measured: true },
      { provider: '1RPC', url: 'https://1rpc.io/eth', measured: true },
      { provider: 'ZAN', url: 'https://api.zan.top/eth-mainnet', measured: true },
      { provider: 'Blast API', url: 'https://eth-mainnet.public.blastapi.io', measured: true },
      { provider: 'BlockRazor', url: 'https://eth.blockrazor.xyz', measured: true },
      { provider: 'Flashbots', url: 'https://rpc.flashbots.net', measured: true },
      { provider: 'Cloudflare', url: 'https://cloudflare-eth.com', measured: false, excluded: 'rpc -32046 Cannot fulfill request' },
      { provider: 'LlamaRPC', url: 'https://eth.llamarpc.com', measured: false, excluded: 'HTTP 525' },
      { provider: 'MeowRPC', url: 'https://eth.meowrpc.com', measured: false, excluded: 'HTTP 429 after the first call' },
      { provider: 'Merkle', url: 'https://eth.merkle.io', measured: false, excluded: 'rpc -32005 Rate limit exceeded' },
      { provider: 'BlockPI', url: 'https://ethereum.blockpi.network/v1/rpc/public', measured: false, excluded: 'rpc 100021 Apikey not found' },
      { provider: 'Ankr', url: 'https://rpc.ankr.com/eth', measured: false, excluded: 'rpc -32000 Unauthorized: API key required' },
      { provider: 'OnFinality', url: 'https://eth.api.onfinality.io/public', measured: false, excluded: 'rpc -32029 Too Many Requests' },
      { provider: 'Tenderly', url: 'https://gateway.tenderly.co/public/mainnet', measured: false, excluded: 'timed out after 8 s' },
      { provider: 'OmniaTech', url: 'https://endpoints.omniatech.io/v1/eth/mainnet/public', measured: false, excluded: 'HTTP 521' },
      { provider: 'payload.de', url: 'https://rpc.payload.de', measured: false, excluded: 'fetch failed (no connection)' },
    ],
  },
  base: {
    chain: 'base', chainId: 8453, label: 'Base', blockSeconds: 2, freshBlocks: 2, stateDepth: 30, logsWindow: 10, logRanges: [10, 50, 100, 1_000, 10_000],
    usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', weth: '0x4200000000000000000000000000000000000006',
    pool: '0xd0b53D9277642d899DF5C87A3966A349A798F224', quiet: QUIET, telegraphChain: 'base',
    candidates: [
      { provider: 'Base (Coinbase)', url: 'https://mainnet.base.org', measured: true },
      { provider: 'drpc', url: 'https://base.drpc.org', measured: true },
      { provider: 'Nodies (POKT)', url: 'https://base-pokt.nodies.app', measured: true },
      { provider: 'thirdweb', url: 'https://8453.rpc.thirdweb.com', measured: true },
      { provider: 'PublicNode', url: 'https://base-rpc.publicnode.com', measured: true },
      { provider: '1RPC', url: 'https://1rpc.io/base', measured: true },
      { provider: 'Blast API', url: 'https://base-mainnet.public.blastapi.io', measured: true },
      { provider: 'OnFinality', url: 'https://base.api.onfinality.io/public', measured: true },
      { provider: 'LlamaRPC', url: 'https://base.llamarpc.com', measured: false, excluded: 'HTTP 525' },
      { provider: 'MeowRPC', url: 'https://base.meowrpc.com', measured: false, excluded: 'HTTP 429 after the first call' },
      { provider: 'BlockPI', url: 'https://base.blockpi.network/v1/rpc/public', measured: false, excluded: 'rpc 100021 Apikey not found' },
      { provider: 'Ankr', url: 'https://rpc.ankr.com/base', measured: false, excluded: 'rpc -32000 Unauthorized: API key required' },
      { provider: 'Tenderly', url: 'https://base.gateway.tenderly.co', measured: false, excluded: 'timed out after 8 s' },
      { provider: 'OmniaTech', url: 'https://endpoints.omniatech.io/v1/base/mainnet/public', measured: false, excluded: 'HTTP 521' },
      { provider: 'Base developer access', url: 'https://developer-access-mainnet.base.org', measured: false, excluded: 'fetch failed (no connection)' },
      { provider: 'BlockRazor', url: 'https://base.blockrazor.xyz', measured: false, excluded: 'fetch failed (no connection)' },
    ],
  },
  arbitrum: {
    chain: 'arbitrum', chainId: 42161, label: 'Arbitrum One', blockSeconds: 0.25, freshBlocks: 20, stateDepth: 240, logsWindow: 10, logRanges: [10, 50, 100, 1_000, 10_000],
    usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', weth: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    pool: '0xC6962004f452bE9203591991D15f6b388e09E8D0', quiet: QUIET, telegraphChain: 'arbitrum',
    candidates: [
      { provider: 'Arbitrum Foundation', url: 'https://arb1.arbitrum.io/rpc', measured: true },
      { provider: 'drpc', url: 'https://arbitrum.drpc.org', measured: true },
      { provider: 'Nodies (POKT)', url: 'https://arb-pokt.nodies.app', measured: true },
      { provider: 'thirdweb', url: 'https://42161.rpc.thirdweb.com', measured: true },
      { provider: 'PublicNode', url: 'https://arbitrum-one-rpc.publicnode.com', measured: true },
      { provider: 'Blast API', url: 'https://arbitrum-one.public.blastapi.io', measured: true },
      { provider: 'MeowRPC', url: 'https://arbitrum.meowrpc.com', measured: true },
      { provider: '1RPC', url: 'https://1rpc.io/arb', measured: true },
      { provider: 'BlockPI', url: 'https://arbitrum.blockpi.network/v1/rpc/public', measured: false, excluded: 'rpc 100021 Apikey not found' },
      { provider: 'Ankr', url: 'https://rpc.ankr.com/arbitrum', measured: false, excluded: 'rpc -32000 Unauthorized: API key required' },
      { provider: 'OnFinality', url: 'https://arbitrum.api.onfinality.io/public', measured: false, excluded: 'rpc -32029 Too Many Requests' },
      { provider: 'Tenderly', url: 'https://arbitrum.gateway.tenderly.co', measured: false, excluded: 'timed out after 8 s' },
    ],
  },
};

export function measuredProviders(chain: AssuranceChain): Candidate[] {
  return CHAINS[chain].candidates.filter((c) => c.measured);
}
