/**
 * ERC-8004 ("Trustless Agents") identity registries, read only (Ethereum use
 * case #50). Nothing here signs or sends.
 *
 * Addresses: the official deployments listed in the README of
 * github.com/erc-8004/erc-8004-contracts at commit b9e466c (2026-08-15). The
 * same vanity address is used on every mainnet (0x8004A169…a432) and every
 * testnet (0x8004A818…BD9e). Read back on 1 Dec 2026: name() "AgentIdentity",
 * symbol() "AGENT", getVersion() "2.0.0" on Ethereum, Ethereum Sepolia, Base
 * and Base Sepolia.
 *
 * An agent is an ERC-721 token: agentId = tokenId, agentURI = tokenURI, which
 * resolves to a registration file ({type, name, description, services[],
 * x402Support, active, registrations[], supportedTrust[]}, ERC8004SPEC.md).
 */
import { createPublicClient, http, parseAbi, type PublicClient } from 'viem';
import { mainnet, sepolia } from 'viem/chains';
import { readAny } from '../treasury/rpc.js';

export const ERC8004_SOURCE = 'https://github.com/erc-8004/erc-8004-contracts/blob/b9e466c250744a7e06b13dff9d3c2844ed64f825/README.md';

export const ERC8004_REGISTRIES = {
  ethereum: { chainId: 1, identity: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432', reputation: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63', explorer: 'https://etherscan.io' },
  sepolia: { chainId: 11155111, identity: '0x8004A818BFB912233c491871b3d84c89A494BD9e', reputation: '0x8004B663056A597Dffe9eCcC1965A193B7388713', explorer: 'https://sepolia.etherscan.io' },
  baseSepolia: { chainId: 84532, identity: '0x8004A818BFB912233c491871b3d84c89A494BD9e', reputation: '0x8004B663056A597Dffe9eCcC1965A193B7388713', explorer: 'https://sepolia.basescan.org' },
  monadTestnet: { chainId: 10143, identity: '0x8004A818BFB912233c491871b3d84c89A494BD9e', reputation: '0x8004B663056A597Dffe9eCcC1965A193B7388713', explorer: 'https://testnet.monadscan.com' },
} as const;
export type RegistryNet = keyof typeof ERC8004_REGISTRIES;

export const IDENTITY_ABI = parseAbi([
  'function name() view returns (string)', 'function symbol() view returns (string)', 'function getVersion() view returns (string)',
  'function ownerOf(uint256) view returns (address)', 'function tokenURI(uint256) view returns (string)',
  'function getAgentWallet(uint256) view returns (address)', 'function getMetadata(uint256,string) view returns (bytes)',
  'function register(string agentURI) returns (uint256)',
]);

const SEPOLIA_RPCS = ['https://ethereum-sepolia-rpc.publicnode.com', 'https://sepolia.rpc.thirdweb.com', 'https://rpc.sepolia.ethpandaops.io'];

/** Run a read on the network's public endpoints, first answer wins. */
export async function onNet<T>(net: 'ethereum' | 'sepolia', fn: (c: PublicClient) => Promise<T>): Promise<{ value: T; source: string }> {
  if (net === 'ethereum') return readAny('ethereum', fn);
  const errors: string[] = [];
  for (const url of SEPOLIA_RPCS) {
    try {
      const c = createPublicClient({ chain: net === 'sepolia' ? sepolia : mainnet, transport: http(url, { timeout: 10_000, retryCount: 0 }) }) as unknown as PublicClient;
      return { value: await fn(c), source: url };
    } catch (err) {
      errors.push(`${new URL(url).host}: ${(err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 80)}`);
    }
  }
  throw new Error(`no ${net} endpoint answered (${errors.join('; ')})`);
}

export interface RegistryInfo { net: string; address: string; name: string; symbol: string; version: string; highestAgentId: number; block: string; source: string }

/**
 * The registry's identity and its highest agent id. ERC-8004 ids count up from
 * 1 with no totalSupply, so the highest id is found by doubling, then halving,
 * on ownerOf (a burned id in the middle could hide later ones; the README says so).
 */
export async function registryInfo(net: 'ethereum' | 'sepolia'): Promise<RegistryInfo> {
  const address = ERC8004_REGISTRIES[net].identity as `0x${string}`;
  const r = await onNet(net, async (c) => {
    const block = await c.getBlockNumber();
    const [name, symbol, version] = await Promise.all((['name', 'symbol', 'getVersion'] as const).map((fn) => c.readContract({ address, abi: IDENTITY_ABI, functionName: fn, blockNumber: block }) as Promise<string>));
    const exists = async (id: number) => c.readContract({ address, abi: IDENTITY_ABI, functionName: 'ownerOf', args: [BigInt(id)], blockNumber: block }).then(() => true, (e: Error) => { if (/revert|nonexistent|ERC721/i.test(String(e.message))) return false; throw e; });
    let lo = 0, hi = 1;
    while (await exists(hi)) { lo = hi; hi *= 2; }
    while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (await exists(mid)) lo = mid; else hi = mid; }
    return { name: String(name), symbol: String(symbol), version: String(version), highestAgentId: lo, block: block.toString() };
  });
  return { net, address, ...r.value, source: r.source };
}

export interface AgentRecord {
  net: string;
  agentId: number;
  owner: string | null;
  agentWallet: string | null;
  agentURI: string | null;
  uriScheme: string | null;
  file: RegistrationFile | null;
  fileError: string | null;
}

export interface RegistrationFile {
  type?: string;
  name?: string;
  description?: string;
  services?: Array<{ name?: string; endpoint?: string; version?: string; skills?: unknown[]; domains?: unknown[] }>;
  endpoints?: Array<{ name?: string; endpoint?: string }>;
  x402Support?: boolean;
  active?: boolean;
  registrations?: Array<{ agentId?: number; agentRegistry?: string }>;
  supportedTrust?: string[];
}

/** Decode a data: URI, or fetch https:// and ipfs:// (through a public gateway). Untrusted content: parsed as JSON only. */
export async function loadRegistrationFile(uri: string): Promise<{ file: RegistrationFile | null; error: string | null }> {
  try {
    let text: string;
    if (uri.startsWith('data:')) {
      const comma = uri.indexOf(',');
      const meta = uri.slice(5, comma);
      const body = uri.slice(comma + 1);
      text = meta.includes(';base64') ? Buffer.from(body, 'base64').toString('utf8') : decodeURIComponent(body);
    } else if (uri.startsWith('ipfs://') || uri.startsWith('https://')) {
      const url = uri.startsWith('ipfs://') ? `https://ipfs.io/ipfs/${uri.slice(7)}` : uri;
      const res = await fetch(url, { signal: AbortSignal.timeout(12_000), headers: { accept: 'application/json' } });
      if (!res.ok) return { file: null, error: `HTTP ${res.status}` };
      text = (await res.text()).slice(0, 200_000);
    } else return { file: null, error: `unsupported URI scheme ${uri.slice(0, 12)}` };
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { file: null, error: 'not a JSON object' };
    return { file: parsed as RegistrationFile, error: null };
  } catch (err) {
    return { file: null, error: (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 120) };
  }
}

export async function readAgent(net: 'ethereum' | 'sepolia', agentId: number): Promise<AgentRecord> {
  const address = ERC8004_REGISTRIES[net].identity as `0x${string}`;
  try {
    const r = await onNet(net, async (c) => {
      const id = BigInt(agentId);
      const [owner, uri, wallet] = await Promise.all([
        c.readContract({ address, abi: IDENTITY_ABI, functionName: 'ownerOf', args: [id] }),
        c.readContract({ address, abi: IDENTITY_ABI, functionName: 'tokenURI', args: [id] }),
        c.readContract({ address, abi: IDENTITY_ABI, functionName: 'getAgentWallet', args: [id] }).catch(() => null),
      ]);
      return { owner, uri, wallet };
    });
    const uri = r.value.uri;
    const loaded = uri ? await loadRegistrationFile(uri) : { file: null, error: 'empty agentURI' };
    return { net, agentId, owner: r.value.owner, agentWallet: r.value.wallet, agentURI: uri.length > 300 ? `${uri.slice(0, 300)}…` : uri, uriScheme: uri.split(':')[0] ?? null, file: loaded.file, fileError: loaded.error };
  } catch (err) {
    return { net, agentId, owner: null, agentWallet: null, agentURI: null, uriScheme: null, file: null, fileError: (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 160) };
  }
}
