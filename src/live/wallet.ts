/**
 * The eight wallet-safety intents Telegraph opened on 1 Jan 2027, each answered from keyless public
 * sources read on demand (EVM chains from GAS_CHAINS: ethereum, base, arbitrum, optimism, polygon, bsc…):
 *
 *   STABLECOIN_PEG_VERIFY_GENERAL        /intel/peg/verify        live USD markets (median), deviation in bps
 *   TOKEN_SECURITY_VERIFY_GENERAL        /intel/token/security    GoPlus token security + the chain itself (code, EIP-1967 proxy slot)
 *   BLOCKCHAIN_ADDRESS_RISK_GENERAL      /intel/address/risk      GoPlus address security + the chain (code, nonce)
 *   ADDRESS_POISONING_DETECTION_GENERAL  /intel/poison/check      exact comparison with the intended address
 *   PAYMENT_DESTINATION_VERIFY_GENERAL   /intel/destination/verify ENS resolution on Ethereum, code on the chain, GoPlus
 *   TRANSACTION_SIMULATION_GENERAL       /intel/simulate/tx       eth_call and eth_estimateGas on two public RPCs, calldata decoded
 *   TRANSACTION_SIGNING_RISK_GENERAL     /intel/signing/risk      rules on the payload (approvals, permits, eth_sign) + GoPlus on the spender
 *   SOURCE_OF_FUNDS_TRACE_GENERAL        /intel/funds/trace       Blockscout: largest incoming transfer, hop by hop, labelled
 *
 * A source that cannot be read is listed as unavailable, never as a clean result.
 */
import { createPublicClient, decodeFunctionData, formatUnits, getAddress, http, isAddress, maxUint256, parseAbi, type Hex } from 'viem';
import { mainnet } from 'viem/chains';
import { normalize } from 'viem/ens';
import { GAS_CHAINS, parseGasChain } from './gas.js';
import { cryptoPrice } from './crypto.js';
import { LiveInputError, LiveNotFoundError, LiveUpstreamError, getJson, getListed, round } from './common.js';

type Input = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const now = () => new Date().toISOString();

// ---------- chain access ----------

function chainOf(raw: unknown) {
  const key = parseGasChain(raw || 'ethereum');
  const c = GAS_CHAINS[key]!;
  return { key, ...c };
}

async function rpc(chain: ReturnType<typeof chainOf>, method: string, params: unknown[], opts: { all?: boolean } = {}): Promise<{ result: any; via: string; error?: any }> {
  const errors: string[] = [];
  for (const url of chain.rpcs.slice(0, 4)) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(8_000) });
      if (!res.ok) { errors.push(`${new URL(url).host}: HTTP ${res.status}`); continue; }
      const d: any = await res.json();
      if (d.error) {
        // A revert is an answer, not an outage.
        if (opts.all || /revert|execution|insufficient|out of gas/i.test(String(d.error.message ?? ''))) return { result: null, via: new URL(url).host, error: d.error };
        errors.push(`${new URL(url).host}: ${String(d.error.message ?? '').slice(0, 80)}`);
        continue;
      }
      return { result: d.result, via: new URL(url).host };
    } catch (err) {
      errors.push(`${new URL(url).host}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new LiveUpstreamError(`no ${chain.label} RPC answered ${method}: ${errors.join('; ')}`);
}

function addr(raw: unknown, name: string): `0x${string}` {
  const v = s(raw);
  if (!v) throw new LiveInputError(`${name} is required`);
  if (!isAddress(v, { strict: false })) throw new LiveInputError(`${name} "${v.slice(0, 50)}" is not an EVM address (0x followed by 40 hex characters)`);
  return getAddress(v.toLowerCase());
}

const GOPLUS_CHAIN: Record<string, string> = { ethereum: '1', base: '8453', arbitrum: '42161', optimism: '10', polygon: '137', bsc: '56', avalanche: '43114', linea: '59144', scroll: '534352', zksync: '324', gnosis: '100', mantle: '5000', celo: '42220', sonic: '146', unichain: '130' };

async function goplusAddress(chain: ReturnType<typeof chainOf>, a: string): Promise<{ status: 'read' | 'unavailable'; flags: string[]; raw?: any; error?: string }> {
  const id = GOPLUS_CHAIN[chain.key];
  try {
    const d = await getJson(`https://api.gopluslabs.io/api/v1/address_security/${a.toLowerCase()}${id ? `?chain_id=${id}` : ''}`, { timeoutMs: 9_000 });
    if (d?.code !== 1 || !d.result) return { status: 'unavailable', flags: [], error: String(d?.message ?? 'no result').slice(0, 80) };
    const r = d.result;
    const FLAGS: Record<string, string> = {
      cybercrime: 'linked to cybercrime', money_laundering: 'linked to money laundering', number_of_malicious_contracts_created: 'created malicious contracts',
      financial_crime: 'linked to financial crime', darkweb_transactions: 'darkweb transactions', phishing_activities: 'phishing activity',
      fake_kyc: 'fake KYC', blacklist_doubt: 'on a blacklist', stealing_attack: 'stealing attacks', blackmail_activities: 'blackmail activity',
      sanctioned: 'sanctioned', malicious_mining_activities: 'malicious mining', mixer: 'mixer use', honeypot_related_address: 'honeypot related', fake_token: 'fake token deployer', fake_standard_interface: 'fake standard interface', gas_abuse: 'gas abuse', reinit: 'reinit attack',
    };
    const flags = Object.entries(FLAGS).filter(([k]) => r[k] != null && String(r[k]) !== '0' && String(r[k]) !== '').map(([, v]) => v);
    return { status: 'read', flags, raw: r };
  } catch (err) {
    return { status: 'unavailable', flags: [], error: err instanceof Error ? err.message : String(err) };
  }
}

async function codeAndNonce(chain: ReturnType<typeof chainOf>, a: string) {
  const [code, nonce] = await Promise.all([rpc(chain, 'eth_getCode', [a, 'latest']), rpc(chain, 'eth_getTransactionCount', [a, 'latest'])]);
  const c = String(code.result ?? '0x');
  // EIP-7702 delegated EOAs carry 0xef0100 + address: still an account a person controls.
  const delegated = /^0xef0100/i.test(c);
  return { is_contract: c !== '0x' && c.length > 2 && !delegated, delegated, code_bytes: c === '0x' ? 0 : (c.length - 2) / 2, nonce: Number(BigInt(nonce.result ?? '0x0')), via: code.via };
}

// ---------- STABLECOIN_PEG_VERIFY_GENERAL ----------

const PEG: Record<string, { ccy: 'USD' | 'EUR'; target?: number }> = {
  USDC: { ccy: 'USD' }, USDT: { ccy: 'USD' }, DAI: { ccy: 'USD' }, USDS: { ccy: 'USD' }, PYUSD: { ccy: 'USD' }, FDUSD: { ccy: 'USD' }, TUSD: { ccy: 'USD' },
  USDE: { ccy: 'USD' }, FRAX: { ccy: 'USD' }, GUSD: { ccy: 'USD' }, USDP: { ccy: 'USD' }, LUSD: { ccy: 'USD' }, GHO: { ccy: 'USD' }, CRVUSD: { ccy: 'USD' }, RLUSD: { ccy: 'USD' }, USD1: { ccy: 'USD' }, USDG: { ccy: 'USD' },
  EURC: { ccy: 'EUR' }, EURS: { ccy: 'EUR' },
};
const PEG_ADDR: Record<string, string> = {
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'USDC', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': 'USDC', '0xdac17f958d2ee523a2206206994597c13d831ec7': 'USDT',
  '0x6b175474e89094c44da98b954eedeac495271d0f': 'DAI', '0x6c3ea9036406852006290770bedfcaba0e23a0e8': 'PYUSD', '0x4c9edd5852cd905f086c759e8383e09bff1e68b3': 'USDE',
  '0xaf88d065e77c8cc2239327c5edb3a432268e5831': 'USDC', '0x0b2c639c533813f4aa9d7837caf62653d097ff85': 'USDC', '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359': 'USDC',
};

export async function pegVerify(i: Input) {
  const raw = s(i.stablecoin ?? i.symbol ?? i.token ?? i.asset);
  if (!raw) throw new LiveInputError('stablecoin is required, e.g. USDC');
  const sym = PEG_ADDR[raw.toLowerCase()] ?? raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const peg = PEG[sym];
  if (!peg) throw new LiveInputError(`"${raw.slice(0, 40)}" is not a stablecoin this miner knows (${Object.keys(PEG).join(', ')})`);
  const p = await cryptoPrice(sym);
  let target = 1, fxNote = '';
  if (peg.ccy === 'EUR') {
    const eur = await cryptoPrice('EURC').catch(() => null);
    const fx = await getJson('https://open.er-api.com/v6/latest/EUR', { timeoutMs: 8_000 }).catch(() => null);
    const usdPerEur = Number(fx?.rates?.USD);
    if (!Number.isFinite(usdPerEur) || usdPerEur <= 0) throw new LiveUpstreamError('the EUR/USD rate could not be read');
    target = usdPerEur; fxNote = ` (peg 1 EUR = ${round(usdPerEur, 5)} USD, ExchangeRate-API)`;
    void eur;
  }
  const price = p.price_usd;
  const bps = round(((price - target) / target) * 10_000, 1);
  const abs = Math.abs(bps);
  const peg_status = abs <= 50 ? 'on_peg' : abs <= 200 ? 'minor_deviation' : 'depegged';
  const word = peg_status === 'on_peg' ? 'Yes, it is holding its peg' : peg_status === 'minor_deviation' ? 'It is off its peg, but not a depeg' : 'No, it has depegged';
  return {
    answer: `${word}: ${sym} trades at ${price} USD against a ${peg.ccy} peg of ${round(target, 5)} USD${fxNote}, a deviation of ${bps} basis points (${peg_status}: on peg within 50 bps, minor deviation to 200 bps, depegged beyond). Price: ${p.answer.replace(/^[^:]+:\s*/, '')}`,
    brief: `${sym} ${price} USD, ${bps} bps, ${peg_status}`,
    stablecoin: sym, peg_currency: peg.ccy, peg_target_usd: round(target, 6),
    price_usd: price, deviation_bps: bps, peg_status,
    summary: `${sym} is ${peg_status === 'on_peg' ? 'holding' : peg_status === 'minor_deviation' ? 'slightly off' : 'off'} its ${peg.ccy} peg at ${price} USD (${bps} bps).`,
    thresholds_bps: { on_peg: 50, minor_deviation: 200 },
    sources: p.sources, missed: p.missed, method: 'median of live US-dollar markets (robust to one outlier), compared with the peg', read_at: now(),
  };
}

// ---------- TOKEN_SECURITY_VERIFY_GENERAL ----------

const KNOWN_TOKENS: Record<string, Record<string, string>> = {
  ethereum: { USDC: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', USDT: '0xdAC17F958D2ee523a2206206994597C13D831ec7', DAI: '0x6B175474E89094C44Da98b954EedeAC495271d0F', WETH: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', PYUSD: '0x6c3ea9036406852006290770BEdFcAbA0e23A0e8', LINK: '0x514910771AF9Ca656af840dff83E8264EcF986CA', UNI: '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984', WBTC: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599' },
  base: { USDC: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', WETH: '0x4200000000000000000000000000000000000006', DAI: '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb', CBBTC: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf' },
  arbitrum: { USDC: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', USDT: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', WETH: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1' },
  optimism: { USDC: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', WETH: '0x4200000000000000000000000000000000000006' },
  polygon: { USDC: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', USDT: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F' },
};
const EIP1967_IMPL = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';

export async function tokenSecurity(i: Input) {
  const chain = chainOf(i.chain);
  const given = s(i.token ?? i.token_address ?? i.contract ?? i.address ?? i.symbol);
  if (!given) throw new LiveInputError('token is required: a contract address or a symbol such as USDC');
  const known = KNOWN_TOKENS[chain.key]?.[given.toUpperCase()];
  if (!isAddress(given, { strict: false }) && !known) throw new LiveInputError(`"${given.slice(0, 40)}" is neither a contract address nor a symbol this miner can resolve on ${chain.label}; pass the contract address`);
  const token = known ?? addr(given, 'token');
  const id = GOPLUS_CHAIN[chain.key];
  const [onchain, impl, gp] = await Promise.all([
    codeAndNonce(chain, token),
    rpc(chain, 'eth_getStorageAt', [token, EIP1967_IMPL, 'latest']).then((r) => String(r.result ?? '0x')).catch(() => null),
    id ? getListed(`https://api.gopluslabs.io/api/v1/token_security/${id}?contract_addresses=${token.toLowerCase()}`, { timeoutMs: 10_000 }).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })) : Promise.resolve(null),
  ]);
  if (!onchain.is_contract) throw new LiveNotFoundError(`${token} has no contract code on ${chain.label}, so it is not a token there`);
  const g = gp?.result?.[token.toLowerCase()];
  const yes = (k: string) => g?.[k] === '1';
  const proxy = (!!impl && /^0x[0-9a-f]+$/i.test(impl) && BigInt(impl) !== 0n) || yes('is_proxy');
  const can_mint = yes('is_mintable');
  const can_freeze = yes('is_blacklisted') || yes('transfer_pausable') || yes('is_whitelisted');
  const honeypot = yes('is_honeypot') || yes('cannot_sell_all');
  const buyTax = Number(g?.buy_tax ?? 0), sellTax = Number(g?.sell_tax ?? 0);
  const findings: string[] = [];
  if (honeypot) findings.push(yes('is_honeypot') ? 'honeypot: holders cannot sell (GoPlus simulation)' : 'holders cannot sell their whole balance');
  if (can_mint) findings.push('an owner or admin can mint new tokens');
  if (yes('is_blacklisted')) findings.push('the issuer can blacklist addresses (freeze their tokens)');
  if (yes('transfer_pausable')) findings.push('transfers can be paused');
  if (yes('is_whitelisted')) findings.push('only whitelisted addresses can trade');
  if (proxy) findings.push('upgradeable proxy: the code behind the token can be replaced');
  if (yes('hidden_owner')) findings.push('hidden owner');
  if (yes('can_take_back_ownership')) findings.push('ownership can be taken back after renouncing');
  if (yes('owner_change_balance')) findings.push('the owner can change balances');
  if (yes('selfdestruct')) findings.push('the contract can self-destruct');
  if (yes('external_call')) findings.push('makes external calls in transfers');
  if (yes('slippage_modifiable')) findings.push('the tax can be changed by the owner');
  if (buyTax > 0 || sellTax > 0) findings.push(`transfer tax: buy ${round(buyTax * 100, 2)}%, sell ${round(sellTax * 100, 2)}%`);
  if (g?.is_open_source === '0') findings.push('source code is not verified');
  const trusted = g?.trust_list === '1' || !!known;
  const critical = honeypot || yes('owner_change_balance') || yes('hidden_owner') || sellTax >= 0.5;
  const risk_level = critical ? 'CRITICAL' : (sellTax >= 0.1 || yes('slippage_modifiable') || yes('can_take_back_ownership') || g?.is_open_source === '0') ? 'HIGH'
    : (can_mint || can_freeze || proxy) ? (trusted ? 'LOW' : 'MEDIUM') : 'LOW';
  const name = g?.token_symbol ? `${g.token_symbol} (${token})` : token;
  const gStatus = g ? 'read' : 'unavailable';
  const lead = honeypot ? `No, ${name} on ${chain.label} is not safe: it is a honeypot` : risk_level === 'LOW' ? `${name} on ${chain.label} is low risk: no honeypot${can_mint || can_freeze || proxy ? ', with issuer powers typical of a regulated token' : ''}` : `${name} on ${chain.label} is ${risk_level.toLowerCase()} risk`;
  return {
    answer: `${lead}. Can mint: ${can_mint ? 'yes' : 'no'}; can freeze or blacklist: ${can_freeze ? 'yes' : 'no'}; honeypot: ${honeypot ? 'yes' : 'no'}; upgradeable proxy: ${proxy ? 'yes' : 'no'}.${findings.length ? ` Findings: ${findings.join('; ')}.` : ''}${gStatus === 'unavailable' ? ' GoPlus could not be read, so the powers above rest on the chain alone and may be incomplete.' : ''}`,
    brief: `${risk_level.toLowerCase()}${honeypot ? ', honeypot' : ''}`,
    token, chain: chain.key, symbol: g?.token_symbol ?? null, name: g?.token_name ?? null,
    can_freeze, can_mint, honeypot, upgradeable_proxy: !!proxy, buy_tax: buyTax, sell_tax: sellTax, risk_level, findings,
    summary: `${name} is ${risk_level.toLowerCase()} risk: ${honeypot ? 'a honeypot' : 'not a honeypot'}, ${can_mint ? 'mintable' : 'not mintable'}, ${can_freeze ? 'freezable' : 'not freezable'}.`,
    on_chain: { code_bytes: onchain.code_bytes, eip1967_implementation_slot: impl, via: onchain.via },
    sources: [{ name: 'GoPlus token security', status: gStatus, url: id ? `https://api.gopluslabs.io/api/v1/token_security/${id}?contract_addresses=${token.toLowerCase()}` : null }, { name: `${chain.label} RPC (code and EIP-1967 slot)`, status: 'read' }],
    read_at: now(),
  };
}

// ---------- BLOCKCHAIN_ADDRESS_RISK_GENERAL ----------

// Addresses named in US Treasury OFAC actions (Tornado Cash router and pools; Lazarus/Ronin exploiter).
const SANCTIONED = new Set([
  '0x8589427373d6d84e98730d7795d8f6f8731fda16', '0x722122df12d4e14e13ac3b6895a86e84145b6967', '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b',
  '0xdd4c48c0b24039969fc16d1cdf626eab821d3384', '0xd96f2b1c14db8458374d9aca76e26c3d18364307', '0x4736dcf1b7a3d580672cce6e7c65cd5cc9cfba9d',
  '0x910cbd523d972eb0a6f4cae4618ad62622b39dbf', '0xa160cdab225685da1d56aa342ad8841c3b53f291', '0x47ce0c6ed5b0ce3d3a51fdb1c52dc66a7c3c2936',
  '0x12d66f87a04a9e220743712ce6d9bb1b5616b8fc', '0x098b716b8aaf21512996dc57eb0615e2383e2f96',
]);

export async function addressRisk(i: Input) {
  const chain = chainOf(i.chain);
  const a = addr(i.address ?? i.wallet ?? i.contract, 'address');
  const [oc, gp] = await Promise.all([codeAndNonce(chain, a), goplusAddress(chain, a)]);
  const signals = [...gp.flags];
  if (SANCTIONED.has(a.toLowerCase())) signals.unshift('named in a US Treasury OFAC sanctions action');
  const severe = signals.some((f) => /sanction|phishing|stealing|cybercrime|laundering|blackmail|malicious|financial crime|darkweb/.test(f));
  const context: string[] = [];
  context.push(oc.is_contract ? `a contract (${oc.code_bytes} bytes of code)` : oc.delegated ? 'an account delegated to a contract (EIP-7702)' : `an account with ${oc.nonce} sent transaction${oc.nonce === 1 ? '' : 's'}`);
  if (!oc.is_contract && oc.nonce === 0) context.push('no outgoing history');
  const risk_score = severe ? 0.9 : signals.length ? 0.6 : (!oc.is_contract && oc.nonce === 0) ? 0.2 : 0.05;
  const risk_level = severe ? (signals.some((f) => /sanction/.test(f)) ? 'CRITICAL' : 'HIGH') : signals.length ? 'MEDIUM' : 'LOW';
  const clean = gp.status === 'read' ? 'no scam, phishing, mixer or sanctions link in GoPlus' : 'GoPlus could not be read, so links to scams are unchecked';
  return {
    answer: `${a} on ${chain.label} is ${risk_level.toLowerCase()} risk (score ${risk_score}): ${signals.length ? `flagged for ${signals.join(', ')}` : clean}. It is ${context.join(', ')}.`,
    brief: `${risk_level.toLowerCase()} (${risk_score})`,
    address: a, chain: chain.key, risk_level, risk_score, signals,
    summary: `${a} is ${risk_level.toLowerCase()} risk${signals.length ? `: ${signals.join(', ')}` : ''}.`,
    account: { is_contract: oc.is_contract, delegated_7702: oc.delegated, nonce: oc.nonce },
    sources: [{ name: 'GoPlus address security', status: gp.status, ...(gp.error ? { error: gp.error } : {}) }, { name: 'OFAC-named addresses (Tornado Cash, Ronin exploiter)', status: 'read' }, { name: `${chain.label} RPC`, status: 'read', via: oc.via }],
    limits: ['An address with no record is not proven safe: new scam addresses appear before any list names them.'],
    read_at: now(),
  };
}


const ROUTESCAN = (chainId: number) => `https://api.routescan.io/v2/network/mainnet/evm/${chainId}/etherscan/api`;
async function history(chain: ReturnType<typeof chainOf>, a: string, action: 'txlist' | 'tokentx', n = 100): Promise<any[]> {
  if (![1, 43114].includes(chain.chainId)) throw new LiveInputError(`transaction history is read from Routescan, which serves ethereum and avalanche keyless, not ${chain.label}; for ${chain.label} pass intended_address (poisoning) or an ethereum subject (trace)`);
  const d = await getJson(`${ROUTESCAN(chain.chainId)}?module=account&action=${action}&address=${a}&sort=desc&page=1&offset=${n}`, { timeoutMs: 15_000 });
  if (Array.isArray(d?.result)) return d.result;
  if (/no transactions/i.test(String(d?.message ?? ''))) return [];
  throw new LiveUpstreamError(`Routescan: ${String(d?.result ?? d?.message ?? 'no result').slice(0, 80)}`);
}
const LABELS: Record<string, [string, string]> = {
  '0x28c6c06298d514db089934071355e5743bf21d60': ['Binance hot wallet', 'exchange'], '0x21a31ee1afc51d94c2efccaa2092ad1028285549': ['Binance', 'exchange'], '0xdfd5293d8e347dfe59e90efd55b2956a1343963d': ['Binance', 'exchange'], '0xf977814e90da44bfa03b6295a0616a897441acec': ['Binance', 'exchange'],
  '0x71660c4005ba85c37ccec55d0c4493e66fe775d3': ['Coinbase', 'exchange'], '0x503828976d22510aad0201ac7ec88293211d23da': ['Coinbase', 'exchange'], '0xa9d1e08c7793af67e9d92fe308d5697fb81d3e43': ['Coinbase', 'exchange'], '0x3cd751e6b0078be393132286c442345e5dc49699': ['Coinbase', 'exchange'],
  '0x2910543af39aba0cd09dbb2d50200b3e800a63d2': ['Kraken', 'exchange'], '0x267be1c1d684f78cb4f6a176c4911b741e4ffdc0': ['Kraken', 'exchange'], '0x6cc5f688a315f3dc28a7781717a9a798a59fda7b': ['OKX', 'exchange'], '0xf89d7b9c864f589bbf53a82105107622b35eaa40': ['Bybit', 'exchange'],
  '0x49048044d57e1c92a77f79988d21fa8faf74e97e': ['Base Portal (L1 bridge)', 'bridge'], '0x3154cf16ccdb4c6d922629664174b904d80f2c35': ['Base L1StandardBridge', 'bridge'], '0x4200000000000000000000000000000000000007': ['L2 CrossDomainMessenger (bridge)', 'bridge'], '0x4200000000000000000000000000000000000010': ['L2StandardBridge', 'bridge'],
  '0x99c9fc46f92e8a1c0dec1b1747d010903e884be1': ['Optimism Gateway', 'bridge'], '0x8315177ab297ba92a06054ce80a67ed4dbd7ed3a': ['Arbitrum Bridge', 'bridge'], '0x5c7bcd6e7de5423a257d81b442095a1a6ced35c5': ['Across SpokePool', 'bridge'], '0x09aea4b2242abc8bb4bb78d537a67a245a7bec64': ['Across SpokePool', 'bridge'],
};
async function labelOf(chain: ReturnType<typeof chainOf>, a: string): Promise<{ label: string | null; category: string | null }> {
  const k = a.toLowerCase();
  if (SANCTIONED.has(k)) return { label: 'OFAC-named address', category: 'sanctioned' };
  if (LABELS[k]) return { label: LABELS[k]![0], category: LABELS[k]![1] };
  const g = await goplusAddress(chain, a);
  if (g.flags.some((f) => /sanction/.test(f))) return { label: g.flags.join(', '), category: 'sanctioned' };
  if (g.flags.some((f) => /mixer/.test(f))) return { label: g.flags.join(', '), category: 'mixer' };
  if (g.flags.some((f) => /stealing|phishing|cybercrime|malicious|blackmail|laundering/.test(f))) return { label: g.flags.join(', '), category: 'exploit' };
  return { label: null, category: null };
}

// ---------- ADDRESS_POISONING_DETECTION_GENERAL ----------

function sharedEnds(a: string, b: string) {
  const x = a.toLowerCase().slice(2), y = b.toLowerCase().slice(2);
  let pre = 0; while (pre < 40 && x[pre] === y[pre]) pre++;
  let suf = 0; while (suf < 40 && x[39 - suf] === y[39 - suf]) suf++;
  return { prefix: pre, suffix: suf };
}

export async function blockscoutBase(chainKey: string): Promise<string | null> {
  return ({ ethereum: 'https://eth.blockscout.com', base: 'https://base.blockscout.com', arbitrum: 'https://arbitrum.blockscout.com', optimism: 'https://optimism.blockscout.com', polygon: 'https://polygon.blockscout.com', gnosis: 'https://gnosis.blockscout.com', scroll: 'https://scroll.blockscout.com' } as Record<string, string>)[chainKey] ?? null;
}

export async function poisonCheck(i: Input) {
  const chain = chainOf(i.chain);
  const a = addr(i.address ?? i.destination, 'address');
  const intendedRaw = s(i.intended_address ?? i.intended ?? i.expected);
  const wallet = s(i.wallet ?? i.history);
  const signals: string[] = [];
  let intended: string | null = intendedRaw ? addr(intendedRaw, 'intended_address') : null;
  let lookedAt: string[] = [];
  // With only a wallet: look for a look-alike among the counterparties in its recent history.
  if (!intended && wallet) {
    const w = addr(wallet, 'wallet');
    if (w.toLowerCase() === a.toLowerCase()) throw new LiveInputError('wallet is the address being checked; pass the wallet whose history should contain the genuine address');
    const hist = (a: 'tokentx' | 'txlist') => history(chain, w, a).catch((e) => { if (e instanceof LiveInputError) throw e; return null; });
    const [d, tt] = await Promise.all([hist('tokentx'), hist('txlist')]);
    if (!d && !tt) throw new LiveUpstreamError('Routescan could not be read for the wallet history');
    const cps = new Map<string, { n: number; zero: number }>();
    for (const x of [...(d ?? []), ...(tt ?? [])]) {
      for (const p of [x.from, x.to]) {
        if (!p || p.toLowerCase() === w.toLowerCase()) continue;
        const e = cps.get(p.toLowerCase()) ?? { n: 0, zero: 0 };
        e.n++; if (String(x.value ?? '1') === '0') e.zero++;
        cps.set(p.toLowerCase(), e);
      }
    }
    lookedAt = [...cps.keys()];
    const best = lookedAt.filter((c) => c !== a.toLowerCase()).map((c) => ({ c, ...sharedEnds(a, c) })).filter((m) => m.prefix >= 3 && m.suffix >= 3).sort((p, q) => (q.prefix + q.suffix) - (p.prefix + p.suffix))[0];
    const mine = cps.get(a.toLowerCase());
    if (mine?.zero) signals.push(`${mine.zero} zero-value transfer${mine.zero === 1 ? '' : 's'} between ${a} and the wallet`);
    if (best) {
      const other = cps.get(best.c)!;
      const aReal = (mine?.n ?? 0) - (mine?.zero ?? 0), oReal = other.n - other.zero;
      if (aReal > 0 && oReal === 0) {
        // The address asked about is the one the wallet really deals with; the look-alike is the planted one.
        return {
          answer: `Not poisoned: ${a} is a genuine counterparty of the wallet (${aReal} real transfer${aReal === 1 ? '' : 's'}). Warning: ${getAddress(best.c)} in the same history shares its first ${best.prefix} and last ${best.suffix} characters with only zero-value transfers, a poisoning attempt; do not copy that one.`,
          brief: 'not poisoned (genuine; look-alike planted)', address: a, chain: chain.key, poisoned: false, matched_address: a,
          signals: [`look-alike ${getAddress(best.c)} planted in the history by ${other.zero} zero-value transfer${other.zero === 1 ? '' : 's'}`],
          summary: `${a} is genuine; ${getAddress(best.c)} is a planted look-alike.`, counterparties_checked: lookedAt.length, read_at: now(),
        };
      }
      intended = getAddress(best.c);
      if (aReal === 0 && (mine?.zero ?? 0) > 0) signals.push('the address reached the wallet only through zero-value transfers, the mark of a planted look-alike');
    }
  }
  if (!intended) {
    if (!wallet) throw new LiveInputError('pass intended_address (the address it should be) or wallet (whose history to search)');
    return {
      answer: `No look-alike found: ${a} shares its leading and trailing characters with none of the ${lookedAt.length} counterparties in the wallet's recent ${chain.label} history.`,
      brief: 'not poisoned', address: a, chain: chain.key, poisoned: false, matched_address: null, signals,
      summary: `${a} does not imitate any recent counterparty of the wallet.`, counterparties_checked: lookedAt.length, read_at: now(),
    };
  }
  const same = intended.toLowerCase() === a.toLowerCase();
  const ends = sharedEnds(a, intended);
  const lookAlike = !same && ends.prefix >= 3 && ends.suffix >= 3;
  if (same) signals.push('exactly the intended address');
  else {
    signals.push(`shares the first ${ends.prefix} and last ${ends.suffix} hex characters with ${intended} but differs in between`);
  }
  const poisoned = lookAlike;
  const verdict = same ? `Not poisoned: ${a} is exactly the intended address` : poisoned ? `Yes, ${a} is a look-alike: it matches the first ${ends.prefix} and last ${ends.suffix} characters of ${intended} but is a different address` : `${a} is a different address from ${intended}, but not a look-alike (shares ${ends.prefix} leading and ${ends.suffix} trailing characters)`;
  return {
    answer: `${verdict}${poisoned ? '. Do not send to it.' : '.'}${signals.length > 1 ? ` Also: ${signals.slice(1).join('; ')}.` : ''}`,
    brief: poisoned ? 'poisoned look-alike' : same ? 'same address' : 'different, not a look-alike',
    address: a, chain: chain.key, poisoned, matched_address: poisoned || same ? intended : null, intended_address: intended,
    shared_prefix: ends.prefix, shared_suffix: ends.suffix, signals,
    summary: poisoned ? `${a} imitates ${intended} (same ${ends.prefix}+${ends.suffix} end characters).` : same ? 'The address is the intended one.' : 'The address differs from the intended one and does not imitate it.',
    rule: 'poisoned when the two addresses differ but share at least 3 leading and 3 trailing hex characters (what wallets show)',
    read_at: now(),
  };
}

// ---------- PAYMENT_DESTINATION_VERIFY_GENERAL ----------

const ens = createPublicClient({ chain: mainnet, transport: http('https://ethereum-rpc.publicnode.com') });

export async function destinationVerify(i: Input) {
  const chain = chainOf(i.chain);
  const destRaw = s(i.address ?? i.destination);
  const recipient = s(i.recipient ?? i.owner ?? i.name);
  const asset = s(i.asset ?? i.token);
  if (!destRaw) throw new LiveInputError('address is required');
  if (!recipient) throw new LiveInputError('recipient is required: who the address should belong to (an ENS name or an address)');
  let dest: string;
  let destFromName: string | null = null;
  if (isAddress(destRaw, { strict: false })) dest = getAddress(destRaw.toLowerCase());
  else if (/\./.test(destRaw)) {
    const r = await ens.getEnsAddress({ name: normalize(destRaw) }).catch((e) => { throw new LiveUpstreamError(`ENS could not be read: ${e instanceof Error ? e.message.slice(0, 80) : e}`); });
    if (!r) throw new LiveNotFoundError(`${destRaw} does not resolve to an address in ENS`);
    dest = r; destFromName = destRaw;
  } else throw new LiveInputError(`address "${destRaw.slice(0, 40)}" is neither an EVM address nor an ENS name`);
  let resolved: string | null = null;
  let how = '';
  if (isAddress(recipient, { strict: false })) { resolved = getAddress(recipient.toLowerCase()); how = 'the recipient is given as an address'; }
  else if (/\.(eth|xyz|base\.eth|cb\.id|box|id)$/i.test(recipient) || /\./.test(recipient)) {
    resolved = await ens.getEnsAddress({ name: normalize(recipient) }).catch(() => null);
    how = resolved ? `${recipient} resolves in ENS (Ethereum mainnet) to ${resolved}` : `${recipient} does not resolve in ENS`;
  } else how = `"${recipient}" is a plain name, not an ENS name or address, so ownership cannot be checked on chain`;
  const [oc, gp] = await Promise.all([codeAndNonce(chain, dest), goplusAddress(chain, dest)]);
  const matches = resolved ? resolved.toLowerCase() === dest.toLowerCase() : false;
  const ends = resolved && !matches ? sharedEnds(dest, resolved) : null;
  const bad = gp.flags.length > 0;
  let tokenNote = '';
  let canReceive = true;
  const tokAddr = asset ? (KNOWN_TOKENS[chain.key]?.[asset.toUpperCase()] ?? (isAddress(asset, { strict: false }) ? asset : null)) : null;
  if (asset && !tokAddr && !/^(eth|pol|bnb|avax|native)$/i.test(asset)) tokenNote = ` ${asset} is not a token this miner can locate on ${chain.label}.`;
  if (tokAddr && tokAddr.toLowerCase() === dest.toLowerCase()) { canReceive = false; tokenNote = ' The destination is the token contract itself: tokens sent there are usually lost.'; }
  const verified = matches && !bad && canReceive;
  const lead = verified ? `Yes, ${dest} is the right destination` : matches ? `${dest} belongs to ${recipient}, but do not send without checking` : resolved ? `No, ${dest} is not ${recipient}'s address (${recipient} is ${resolved})` : `Not verified: ${how}`;
  return {
    answer: `${lead}: ${how}${destFromName ? `; ${destFromName} resolves to ${dest}` : ''}. On ${chain.label} it is ${oc.is_contract ? `a contract (${oc.code_bytes} bytes)` : `an account with ${oc.nonce} sent transactions`}${bad ? `, flagged by GoPlus for ${gp.flags.join(', ')}` : gp.status === 'read' ? ', with no GoPlus risk flag' : ''}.${ends && ends.prefix >= 3 && ends.suffix >= 3 ? ` Warning: it shares the first ${ends.prefix} and last ${ends.suffix} characters with the real address, the pattern of address poisoning.` : ''}${tokenNote}`,
    brief: verified ? 'verified' : 'not verified',
    address: dest, recipient, chain: chain.key, asset: asset || null,
    verified, is_contract: oc.is_contract, resolved_address: resolved,
    summary: verified ? `${dest} is ${recipient}'s address and can receive on ${chain.label}.` : `${dest} is not confirmed as ${recipient}'s address.`,
    signals: [...gp.flags, ...(ends && ends.prefix >= 3 && ends.suffix >= 3 ? ['look-alike of the real address'] : [])],
    sources: [{ name: 'ENS (Ethereum mainnet, PublicNode)', status: resolved || destFromName ? 'read' : 'not_applicable' }, { name: `${chain.label} RPC`, status: 'read', via: oc.via }, { name: 'GoPlus address security', status: gp.status }],
    read_at: now(),
  };
}

// ---------- transaction parsing (simulation and signing) ----------

const ABI = parseAbi([
  'function approve(address spender, uint256 amount)',
  'function transfer(address to, uint256 amount)',
  'function transferFrom(address from, address to, uint256 amount)',
  'function setApprovalForAll(address operator, bool approved)',
  'function increaseAllowance(address spender, uint256 addedValue)',
  'function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)',
  'function safeTransferFrom(address from, address to, uint256 tokenId)',
  'function multicall(bytes[] data)',
  'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
]);

interface Tx { from?: string | undefined; to?: string | undefined; data?: string | undefined; value?: string | undefined }

function parseJsonish(raw: string): any {
  try { return JSON.parse(raw); } catch { /* fallthrough */ }
  return null;
}

function parseTx(raw: unknown): Tx {
  if (raw && typeof raw === 'object') return raw as Tx;
  const t = s(raw);
  if (!t) throw new LiveInputError('transaction is required: JSON with from, to, data and value, or "from 0x… to 0x… data 0x… value N"');
  const j = parseJsonish(t);
  if (j && typeof j === 'object') return (j.tx ?? j.transaction ?? j.params?.[0] ?? j) as Tx;
  const grab = (k: string) => t.match(new RegExp(`${k}\\W{0,3}(0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?)`, 'i'))?.[1];
  const tx: Tx = { from: grab('from'), to: grab('to'), data: grab('(?:data|calldata|input)'), value: grab('value') };
  if (!tx.to) {
    const addrs = t.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g) ?? [];
    if (addrs.length >= 2) { tx.from = tx.from ?? addrs[0]; tx.to = addrs[1]; } else if (addrs.length === 1) tx.to = addrs[0];
    const data = t.match(/0x[0-9a-fA-F]{8,}/g)?.find((h) => h.length !== 42);
    if (data) tx.data = data;
  }
  return tx;
}

function hexValue(v: unknown): string {
  if (v == null || v === '') return '0x0';
  const t = String(v).trim();
  if (/^0x[0-9a-f]*$/i.test(t)) return t === '0x' ? '0x0' : t;
  if (/^\d+$/.test(t)) return `0x${BigInt(t).toString(16)}`;
  const eth = t.match(/^(\d+(?:\.\d+)?)\s*(eth|ether)?$/i);
  if (eth) { const [w, f = ''] = eth[1]!.split('.'); return `0x${(BigInt(w!) * 10n ** 18n + BigInt((f + '0'.repeat(18)).slice(0, 18))).toString(16)}`; }
  throw new LiveInputError(`value "${t.slice(0, 30)}" is not a number of wei`);
}

function describeCall(to: string, data: string | undefined): { fn: string | null; changes: any[]; flags: string[] } {
  const changes: any[] = [];
  const flags: string[] = [];
  if (!data || data === '0x') return { fn: null, changes, flags };
  try {
    const d = decodeFunctionData({ abi: ABI, data: data as Hex });
    const a = d.args as readonly any[];
    switch (d.functionName) {
      case 'approve': case 'increaseAllowance': {
        const unlimited = BigInt(a[1]) >= maxUint256 / 2n;
        changes.push({ type: 'approval', token: to, spender: a[0], amount: unlimited ? 'unlimited' : String(a[1]) });
        if (unlimited) flags.push(`unlimited approval of token ${to} to ${a[0]}`);
        break;
      }
      case 'setApprovalForAll':
        changes.push({ type: 'approval_for_all', collection: to, operator: a[0], approved: a[1] });
        if (a[1]) flags.push(`approval for all NFTs in ${to} to ${a[0]}`);
        break;
      case 'transfer': changes.push({ type: 'token_out', token: to, to: a[0], amount: String(a[1]) }); break;
      case 'transferFrom': case 'safeTransferFrom': changes.push({ type: 'token_move', token: to, from: a[0], to: a[1], amount_or_id: String(a[2]) }); break;
      case 'permit': {
        const unlimited = BigInt(a[2]) >= maxUint256 / 2n;
        changes.push({ type: 'permit', token: to, owner: a[0], spender: a[1], amount: unlimited ? 'unlimited' : String(a[2]) });
        if (unlimited) flags.push(`unlimited permit to ${a[1]}`);
        break;
      }
      default: break;
    }
    return { fn: d.functionName, changes, flags };
  } catch {
    return { fn: `selector ${data.slice(0, 10)}`, changes, flags };
  }
}

// ---------- TRANSACTION_SIMULATION_GENERAL ----------

function decodeRevert(err: any): string {
  const data: string | undefined = typeof err?.data === 'string' ? err.data : err?.data?.data;
  if (data && data.startsWith('0x08c379a0') && data.length >= 138) {
    try {
      const len = Number(BigInt(`0x${data.slice(74, 138)}`));
      return Buffer.from(data.slice(138, 138 + len * 2), 'hex').toString('utf8');
    } catch { /* fall through */ }
  }
  if (data && data.startsWith('0x4e487b71')) return `panic code 0x${data.slice(-2)}`;
  return String(err?.message ?? 'reverted').replace(/^execution reverted:?\s*/i, '').slice(0, 200) || 'reverted without a reason';
}

export async function simulateTx(i: Input) {
  const chain = chainOf(i.chain);
  const tx = parseTx(i.transaction ?? i.tx ?? i.call);
  const to = addr(tx.to, 'transaction target (to)');
  const from = tx.from ? addr(tx.from, 'transaction sender (from)') : '0x0000000000000000000000000000000000000001';
  const data = tx.data && /^0x[0-9a-f]*$/i.test(tx.data) ? tx.data : '0x';
  const value = hexValue(tx.value);
  const call = { from, to, data, value };
  const [res, gas, bal] = await Promise.all([
    rpc(chain, 'eth_call', [call, 'latest'], { all: true }),
    rpc(chain, 'eth_estimateGas', [call, 'latest'], { all: true }).catch(() => null),
    rpc(chain, 'eth_getBalance', [from, 'latest']).catch(() => null),
  ]);
  const success = !res.error;
  const revert_reason = res.error ? decodeRevert(res.error) : null;
  const d = describeCall(to, data);
  const asset_changes: any[] = [];
  const wei = BigInt(value);
  if (wei > 0n) asset_changes.push({ type: 'native_out', from, to, amount_wei: wei.toString(), amount: `${formatUnits(wei, 18)} ${chain.native}` });
  asset_changes.push(...d.changes);
  const gasUsed = gas?.result ? Number(BigInt(gas.result)) : null;
  const balance = bal?.result ? BigInt(bal.result) : null;
  const lead = success ? `It would succeed if sent now on ${chain.label}` : `It would revert on ${chain.label}: ${revert_reason}`;
  const changeText = asset_changes.length ? asset_changes.map((c) => c.type === 'native_out' ? `${c.amount} leaves ${from}` : c.type === 'approval' ? `${c.amount} approval of ${c.token} to ${c.spender}` : c.type === 'token_out' ? `${c.amount} base units of ${c.token} sent to ${c.to}` : c.type === 'permit' ? `permit for ${c.amount} of ${c.token} to ${c.spender}` : c.type === 'approval_for_all' ? `all NFTs of ${c.collection} approved to ${c.operator}` : `${c.type}`).join('; ') : 'no balance, token or approval change decoded from the call';
  return {
    answer: `${lead}. ${success ? `Changes: ${changeText}.` : 'Nothing would change except the gas spent.'}${gasUsed ? ` Estimated gas ${gasUsed}.` : ''}${balance != null ? ` Sender balance ${formatUnits(balance, 18)} ${chain.native}.` : ''}`,
    brief: success ? 'succeeds' : `reverts: ${revert_reason}`,
    chain: chain.key, transaction: call, function: d.fn,
    success, revert_reason, asset_changes: success ? asset_changes.map((c) => c.type === 'native_out' ? `${c.amount} out of ${c.from} to ${c.to}` : c.type === 'approval' ? `approval: ${c.amount} of ${c.token} to ${c.spender}` : c.type === 'token_out' ? `token out: ${c.amount} base units of ${c.token} to ${c.to}` : c.type === 'permit' ? `permit: ${c.amount} of ${c.token} to ${c.spender}` : c.type === 'approval_for_all' ? `approval for all: ${c.collection} to ${c.operator} (${c.approved})` : `token move: ${c.amount_or_id} of ${c.token} from ${c.from} to ${c.to}`) : [],
    asset_changes_detail: success ? asset_changes : [],
    summary: success ? `The call succeeds; ${changeText}.` : `The call reverts (${revert_reason}).`,
    gas_estimate: gasUsed, return_data: success ? String(res.result ?? '0x').slice(0, 514) : null, simulated_at_block: 'latest', via: res.via,
    limits: ['Simulated with eth_call at the latest block: token balance changes inside a contract call (swaps, routers) are reported from the decoded call only, not traced.'],
    read_at: now(),
  };
}

// ---------- TRANSACTION_SIGNING_RISK_GENERAL ----------

export async function signingRisk(i: Input) {
  const chain = chainOf(i.chain);
  const payload = i.payload ?? i.transaction ?? i.message ?? i.typed_data;
  const origin = s(i.origin ?? i.site ?? i.dapp);
  const raw = typeof payload === 'string' ? payload.trim() : JSON.stringify(payload ?? '');
  if (!raw || raw === '""') throw new LiveInputError('payload is required: the transaction, typed data or message to be signed');
  const j = typeof payload === 'object' && payload ? payload as any : parseJsonish(raw);
  const signals: string[] = [];
  let severe = false, high = false;
  const spenders: string[] = [];
  let kind = 'message';
  // EIP-712 typed data.
  const typed = j?.primaryType ? j : (j?.typedData ?? (j?.params?.[1] ? (typeof j.params[1] === 'string' ? parseJsonish(j.params[1]) : j.params[1]) : null));
  if (typed?.primaryType) {
    kind = `typed data (${typed.primaryType})`;
    const m = typed.message ?? {};
    const pt = String(typed.primaryType);
    if (/permit/i.test(pt)) {
      const details = m.details ?? m.permitted ?? m;
      const amt = details.amount ?? details.value ?? m.value;
      const spender = m.spender ?? details.spender;
      if (spender) spenders.push(String(spender));
      const unlimited = amt != null && BigInt(String(amt)) >= maxUint256 / 2n || (amt != null && BigInt(String(amt)) >= 2n ** 159n);
      signals.push(`${/single|batch|transfer/i.test(pt) ? 'Permit2' : 'token permit'} giving ${spender ?? 'a spender'} ${unlimited ? 'an unlimited' : 'an'} allowance${unlimited ? '' : ` of ${amt}`} without a transaction`);
      high = true; const deadline = Number(m.deadline ?? m.sigDeadline ?? details.expiration ?? 0);
      if (deadline && deadline > Date.now() / 1000 + 365 * 86400) signals.push('the permission lasts more than a year');
    }
    if (/order|seaport/i.test(pt) || m.offer || m.consideration) {
      kind = 'marketplace order';
      signals.push('an off-chain marketplace order: check the consideration (what you receive) is not zero'); high = true;
      const cons = Array.isArray(m.consideration) ? m.consideration : [];
      if (cons.length && cons.every((c: any) => String(c.startAmount ?? c.amount ?? '0') === '0')) { signals.push('you would receive nothing for what you list'); severe = true; }
    }
    if (typed.domain?.chainId && Number(typed.domain.chainId) !== chain.chainId) signals.push(`signed for chain ${typed.domain.chainId}, not ${chain.label}`);
  } else if (j && (j.to || j.data || j.params?.[0]?.to)) {
    const tx = (j.params?.[0] ?? j) as Tx;
    kind = 'transaction';
    const d = describeCall(String(tx.to ?? ''), tx.data);
    for (const c of d.changes) { if (c.spender) spenders.push(c.spender); if (c.operator) spenders.push(c.operator); }
    signals.push(...d.flags);
    if (d.flags.length) high = true;
    const wei = tx.value ? BigInt(hexValue(tx.value)) : 0n;
    if (wei > 0n) signals.push(`sends ${formatUnits(wei, 18)} ${chain.native}`);
    if (d.fn?.startsWith('selector')) signals.push(`calls an undecoded function (${d.fn}) on ${tx.to}`);
    if (tx.to && isAddress(String(tx.to), { strict: false })) spenders.push(String(tx.to));
  } else if (/^0x[0-9a-f]{64}$/i.test(raw.replace(/^"|"$/g, ''))) {
    kind = 'raw hash (eth_sign)';
    signals.push('a blind signature of a raw 32-byte hash: it can authorise any transaction'); severe = true;
  } else {
    const text = raw.toLowerCase();
    kind = 'plain message';
    if (/seed|private key|mnemonic|recovery phrase/.test(text)) { signals.push('the message mentions a seed phrase or private key'); severe = true; }
    if (/approve|transfer|permit|allowance/.test(text)) { signals.push('the message text mentions approvals or transfers'); high = true; }
    if (/nonce|sign in|login|issued at|siwe/.test(text) && !signals.length) signals.push('a sign-in message (SIWE-style): it grants no token access');
  }
  // Spenders and targets on GoPlus.
  const uniq = [...new Set(spenders.filter((x) => isAddress(x, { strict: false })).map((x) => x.toLowerCase()))].slice(0, 3);
  const checks = await Promise.all(uniq.map((x) => goplusAddress(chain, x).then((g) => ({ x, g }))));
  for (const { x, g } of checks) if (g.flags.length) { signals.push(`${x} is flagged by GoPlus for ${g.flags.join(', ')}`); severe = true; }
  let originNote = '';
  if (origin) {
    const host = origin.replace(/^https?:\/\//i, '').split('/')[0]!.toLowerCase();
    const p = await getJson(`https://api.gopluslabs.io/api/v1/phishing_site?url=${encodeURIComponent(host)}`, { timeoutMs: 8_000 }).catch(() => null);
    if (p?.result?.phishing_site === 1) { signals.push(`the requesting site ${host} is a known phishing site (GoPlus)`); severe = true; }
    else originNote = p ? ` The site ${host} is not on GoPlus's phishing list.` : ` The site ${host} could not be checked.`;
  }
  const risk_level = severe ? 'CRITICAL' : high ? 'HIGH' : signals.length && !/sign-in message/.test(signals[0] ?? '') ? 'MEDIUM' : 'LOW';
  const recommendation = severe ? 'reject' : high ? 'caution' : 'sign';
  const lead = recommendation === 'reject' ? 'Do not sign' : recommendation === 'caution' ? 'Review before signing' : 'Safe to sign';
  return {
    answer: `${lead}: this ${kind} is ${risk_level.toLowerCase()} risk on ${chain.label}${signals.length ? ` (${signals.join('; ')})` : ', with no approval, permit or transfer of assets'}.${originNote}`,
    brief: `${recommendation}, ${risk_level.toLowerCase()}`,
    chain: chain.key, origin: origin || null, payload_kind: kind,
    recommendation, risk_level, signals,
    summary: `${lead}: ${kind}, ${risk_level.toLowerCase()} risk.`,
    spenders_checked: uniq, read_at: now(),
  };
}

// ---------- SOURCE_OF_FUNDS_TRACE_GENERAL ----------

export async function fundsTrace(i: Input) {
  const chain = chainOf(i.chain);
  const subj = s(i.subject ?? i.address ?? i.wallet ?? i.tx_hash ?? i.transaction);
  const sourceClaim = s(i.source ?? i.origin);
  const maxHops = Math.min(Math.max(Number(i.hops ?? i.max_hops ?? 3) || 3, 1), 4);
  if (!subj) throw new LiveInputError('subject is required: a wallet address or transaction hash');
  const path: any[] = [];
  let start: string;
  if (/^0x[0-9a-f]{64}$/i.test(subj)) {
    const tx = await rpc(chain, 'eth_getTransactionByHash', [subj]);
    if (!tx.result?.from) throw new LiveNotFoundError(`transaction ${subj} was not found on ${chain.label}`);
    start = getAddress(tx.result.from);
    const l = await labelOf(chain, start);
    path.push({ hop: 1, address: start, tx: subj, value: `${formatUnits(BigInt(tx.result.value ?? '0x0'), 18)} ${chain.native}`, ...l });
  } else start = addr(subj, 'subject');
  let cur = path.length ? path[0].address as string : start;
  let category: string | null = path[0]?.category ?? null;
  const seen = new Set<string>([start.toLowerCase(), cur.toLowerCase()]);
  while (!category && path.length < maxHops) {
    const txs = await history(chain, cur, 'txlist');
    const incoming = txs.filter((t) => String(t.to ?? '').toLowerCase() === cur.toLowerCase() && BigInt(t.value ?? '0') > 0n && String(t.isError ?? '0') === '0');
    if (!incoming.length) break;
    const top = incoming.sort((a, b) => (BigInt(b.value) > BigInt(a.value) ? 1 : -1))[0];
    const from = getAddress(top.from);
    const l = await labelOf(chain, from);
    path.push({ hop: path.length + 1, address: from, tx: top.hash, value: `${formatUnits(BigInt(top.value), 18)} ${chain.native}`, timestamp: new Date(Number(top.timeStamp) * 1000).toISOString(), ...l });
    category = l.category;
    if (seen.has(from.toLowerCase())) break;
    seen.add(from.toLowerCase());
    cur = from;
  }
  const hops = path.length;
  const source_category = category ?? (hops === 0 ? 'unknown' : 'wallet');
  const origin = path[path.length - 1];
  const claimMatch = sourceClaim ? path.some((p) => new RegExp(sourceClaim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(`${p.label ?? ''} ${p.address} ${p.category ?? ''}`)) : null;
  const confirmed = sourceClaim ? !!claimMatch : !!category;
  const risky = ['mixer', 'exploit', 'sanctioned'].includes(source_category);
  return {
    answer: `${hops ? `The largest incoming ${chain.native} transfers trace ${start} back ${hops} hop${hops === 1 ? '' : 's'} to ${origin.address}${origin.label ? ` (${origin.label})` : ''}` : `${start} has no incoming ${chain.native} transfer in its recent ${chain.label} history`}: source category ${source_category}${risky ? ', a high-risk origin' : ''}.${sourceClaim ? ` The stated source "${sourceClaim}" is ${confirmed ? 'confirmed' : 'not confirmed'} by the trace.` : ''}`,
    brief: `${source_category}, ${hops} hops`,
    subject: subj, chain: chain.key, confirmed, source_category, hops,
    path: path.map((p) => `hop ${p.hop}: ${p.address}${p.label ? ` (${p.label})` : ''}${p.value ? `, ${p.value}` : ''}${p.tx ? `, tx ${p.tx}` : ''}`),
    path_detail: path,
    summary: `Funds trace ${hops} hop${hops === 1 ? '' : 's'} back to ${source_category === 'wallet' ? 'an unlabelled wallet' : source_category === 'unknown' ? 'no incoming transfer' : `a ${source_category}`}.`,
    method: 'follows the largest incoming native-coin transfer in the latest 100 transactions at each hop (Routescan), labelling each address from known exchange and bridge addresses, OFAC-named addresses and GoPlus flags; stops at the first labelled origin',
    limits: ['ERC-20 and internal transfers are not followed; an unlabelled wallet is not proven clean.'],
    read_at: now(),
  };
}
