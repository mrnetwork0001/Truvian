/**
 * TOKEN_TOTAL_SUPPLY_VERIFY across chains: the supply of one token on every
 * chain where its contract is in a verified table, each read on its own
 * chain at that chain's finalized block (an EVM chain) or finalized slot
 * (Solana), as a chain -> supply breakdown.
 *
 * Asked for by Takar (another Season II team), whose desks compare a token's
 * supply with each of its contracts, not only Ethereum's. Only verified
 * contracts are read: src/config/tokens.ts for the EVM chains and
 * SOLANA_TOKENS for Solana. A token is never looked up in a public list for
 * a chain it was not asked on, since that would be a guess at which contract
 * the question meant. A contract address names one contract on one chain, so
 * a breakdown asks for the symbol.
 *
 * The figure in total_supply is the sum of the contracts read, and the answer
 * says what that sum is: each contract's own supply added up. A bridged or
 * pegged copy (Binance-Peg USDC on BNB Chain is backed by USDC held on
 * Ethereum) is counted again, so the per-chain figures are the ones to
 * compare. If any chain fails to answer, the whole request fails with that
 * chain named, so the same question never returns a breakdown missing a
 * chain depending on which endpoint replied.
 */
import { formatUnits } from 'viem';
import { SUPPORTED_CHAINS, chainMeta, type SupportedChain } from '../config/chains.js';
import { KNOWN_TOKENS } from '../config/tokens.js';
import { IntentError } from '../types/index.js';
import { handleSupply, parseTokenRef, validateSupplyInput } from './holdings.js';
import { SOLANA_TOKENS, handleSolanaSupply } from './solana.js';
import { symbolKey } from './tokenList.js';

/** "across all chains", "on every network", "all-chain", "multichain", "cross-chain", "per chain", "by chain", "on each chain" */
export const ACROSS_CHAINS = /\b(?:across|on|over|for|in) (?:all|every|each) (?:the )?(?:chains?|networks?)\b|\ball[- ]chains?\b|\bmulti-?chain\b|\bcross-?chain\b|\bper[- ]chain\b|\bby chain\b|\bchain[- ]by[- ]chain\b/i;
const SUPPLY_QUESTION = /^what is the current total supply of (.+?),? in whole tokens\??$/i;

export interface SupplyByChainInput { token: string; symbol: string }

/**
 * A request for a breakdown, or null for a one-chain question. An explicit
 * `chain` (or `network`) parameter names one chain, so it is never a
 * breakdown; neither is a token named " on <chain>" without an across-chains
 * phrase. `breakdown=true` asks for one with any wording.
 */
export function supplyByChainRequest(raw: Record<string, unknown>): SupplyByChainInput | null {
  const token = String(raw.token ?? raw.query ?? '').replace(/\s+/g, ' ').trim();
  if (!token) return null;
  const chainGiven = [raw.chain, raw.network].some((v) => v !== undefined && String(v).trim() !== '');
  const flagged = /^(1|true|yes)$/i.test(String(raw.breakdown ?? raw.by_chain ?? ''));
  const asked = token.match(SUPPLY_QUESTION)?.[1] ?? token;
  if (chainGiven || !(flagged || ACROSS_CHAINS.test(asked))) return null;
  const words = asked
    .replace(ACROSS_CHAINS, ' ')
    .replace(/\b(?:the|current|total|circulating|supply|of|tokens?|breakdown|summed|sum|in whole tokens)\b/gi, ' ')
    .replace(/[?,.:]/g, ' ').replace(/\s+/g, ' ').trim();
  const ref = parseTokenRef(words);
  if (ref.address) {
    throw new IntentError('INVALID_INPUT', `"${token}" asks for a supply on every chain, but ${ref.address} is one contract on one chain; give the token's symbol, as in "USDC across all chains", or ask for that contract with its chain`);
  }
  if (!ref.symbol) {
    throw new IntentError('INVALID_INPUT', `"${token}" asks for a supply on every chain but gives no token symbol; give it, as in "USDC across all chains"`);
  }
  return { token, symbol: symbolKey(ref.symbol) };
}

/** The chains whose verified table holds the symbol, in a fixed order: the EVM chains as SUPPORTED_CHAINS lists them, then Solana. */
export function chainsWith(symbol: string): Array<SupportedChain | 'solana'> {
  const evm = SUPPORTED_CHAINS.filter((c) => KNOWN_TOKENS[c]?.[symbol]);
  return SOLANA_TOKENS.solana[symbol] ? [...evm, 'solana'] : evm;
}

const LABEL = (c: SupportedChain | 'solana') => (c === 'solana' ? 'Solana' : chainMeta(c).label);

/** A whole-token amount as an exact decimal string, at the given number of decimals. */
function scaled(raw: bigint, from: number, to: number): bigint {
  return raw * 10n ** BigInt(to - from);
}

export async function handleSupplyByChain(input: SupplyByChainInput) {
  const chains = chainsWith(input.symbol);
  if (chains.length === 0) {
    throw new IntentError('INVALID_INPUT', `${input.symbol} is in no verified token table, so there is no contract to read on any chain; ask for one contract with its chain, as in "Name (SYMBOL) on Ethereum" or the contract address and its chain`);
  }
  const reads = await Promise.allSettled(chains.map((c) => (c === 'solana'
    ? handleSolanaSupply({ cluster: 'solana', token: `${input.symbol} on Solana`, ref: input.symbol })
    : handleSupply(validateSupplyInput({ token: `${input.symbol} on ${chainMeta(c).label}`, chain: c })))));
  const failed = reads.findIndex((r) => r.status === 'rejected');
  if (failed >= 0) {
    const err = (reads[failed] as PromiseRejectedResult).reason;
    const code = err instanceof IntentError ? err.code : 'UPSTREAM_RPC_ERROR';
    throw new IntentError(code, `the ${input.symbol} supply on ${LABEL(chains[failed]!)} could not be read, so no breakdown is given (every chain or none): ${err instanceof Error ? err.message : String(err)}`);
  }
  const rows = reads.map((r, i) => {
    const v = (r as PromiseFulfilledResult<Awaited<ReturnType<typeof handleSupply>> | Awaited<ReturnType<typeof handleSolanaSupply>>>).value;
    return {
      chain: chains[i]!, label: LABEL(chains[i]!), chainId: v.chainId, token: v.token, token_address: v.token_address,
      decimals: v.decimals, total_supply_raw: v.total_supply_raw, total_supply_exact: v.total_supply_exact,
      blockNumber: v.blockNumber, as_of: v.as_of, at: chains[i] === 'solana' ? `slot ${v.blockNumber}` : `block ${v.blockNumber}`,
    };
  });
  const top = Math.max(...rows.map((r) => r.decimals));
  const sumRaw = rows.reduce((s, r) => s + scaled(BigInt(r.total_supply_raw), r.decimals, top), 0n);
  const sumExact = formatUnits(sumRaw, top);
  const listed = rows.map((r) => `${r.label} ${r.total_supply_exact} (${r.token_address}, ${r.at})`).join('; ');
  const answer = `The total supply of ${input.symbol} by chain, each contract read on its own chain when finalized: ${listed}.`
    + ` Sum of these ${rows.length} contract${rows.length === 1 ? '' : 's'}: ${sumExact} tokens.`
    + ' The sum adds each contract\'s own supply, so a bridged or pegged copy on another chain is counted again; compare chain by chain.'
    + ` Chains read are those where ${input.symbol}'s contract is in the verified token table.`;
  return {
    answer,
    signal: answer,
    source: rows.map((r) => `${r.label}: ${r.chain === 'solana' ? 'getAccountInfo of the mint' : 'eth_call totalSupply'} at ${r.at}`).join('; '),
    confidence: 0.99,
    total_supply: Number(sumExact),
    total_supply_exact: sumExact,
    total_supply_is: 'sum of the contracts in by_chain; bridged or pegged copies are counted again',
    token: input.symbol,
    by_chain: Object.fromEntries(rows.map((r) => [r.chain, r.total_supply_exact])),
    breakdown: rows.map(({ label: _l, at: _a, ...r }) => r),
    chains: rows.map((r) => r.chain),
  };
}
