/**
 * From what an ERC-8004 agent says it does to the Telegraph intents that can
 * serve it (Ethereum use case #50). Pure and deterministic: the same
 * registration file and intent catalogue always give the same mapping.
 *
 * The rules are keyword rules over the agent's name, description, service
 * names and OASF skills/domains. Each rule names Telegraph V2 intents; an
 * intent is kept only if the live catalogue (GET /engine/v1/intents) lists it
 * as active and it is not on Truvian's do-not-ask list.
 */
import type { RegistrationFile } from './registry.js';

export interface IntentRule { words: string[]; intents: string[]; need: string }

export const CAPABILITY_RULES: IntentRule[] = [
  { words: ['price', 'pricing', 'quote', 'oracle', 'market data'], intents: ['CRYPTO_PRICE_USD'], need: 'token prices' },
  { words: ['gas', 'fee estimate', 'gwei'], intents: ['GAS_PRICE_GENERAL'], need: 'gas prices' },
  { words: ['transaction', 'tx ', 'receipt', 'onchain lookup', 'on-chain lookup', 'block explorer'], intents: ['ONCHAIN_TX_LOOKUP_GENERAL'], need: 'transaction facts' },
  { words: ['wallet', 'balance', 'portfolio', 'holdings'], intents: ['WALLET_BALANCE_CHECK_GENERAL'], need: 'wallet balances' },
  { words: ['supply', 'stablecoin', 'token data', 'tokenomics'], intents: ['TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL'], need: 'token supply' },
  { words: ['yield', 'apy', 'apr', 'lending', 'staking'], intents: ['CRYPTO_YIELD_RATE_GENERAL'], need: 'yields' },
  { words: ['tvl', 'defi', 'liquidity', 'protocol'], intents: ['TVL_LOOKUP_GENERAL'], need: 'DeFi TVL' },
  { words: ['news', 'headline', 'sentiment', 'research'], intents: ['NEWS_SEARCH_GENERAL'], need: 'news' },
  { words: ['sanction', 'compliance', 'aml', 'kyc', 'risk'], intents: ['SANCTIONS_SCREENING_MATCH_GENERAL'], need: 'sanctions screening' },
  { words: ['company', 'registry', 'business', 'due diligence', 'kyb'], intents: ['CORPORATE_REGISTRY_LOOKUP_GENERAL'], need: 'company registry' },
  { words: ['audit', 'security', 'vulnerab', 'smart contract'], intents: ['SECURITY_REVIEW_GENERAL'], need: 'security review' },
  { words: ['translat', 'multilingual', 'locali'], intents: ['LANGUAGE_TRANSLATION_GENERAL'], need: 'translation' },
  { words: ['search', 'web'], intents: ['WEB_SEARCH_GENERAL'], need: 'web search' },
  { words: ['reserve', 'attestation', 'proof of reserve', 'rwa', 'tokeniz', 'tokenis'], intents: ['ASSET_RESERVE_ATTESTATION_GENERAL'], need: 'reserve attestations' },
  { words: ['filing', 'regulat', 'sec '], intents: ['REGULATORY_FILING_MONITOR_GENERAL'], need: 'regulatory filings' },
];

export interface CatalogIntent { intent_id: string; miner_count?: number; lifecycle_state?: string }

export interface CapabilityMap {
  text: string;
  x402: boolean;
  services: string[];
  matches: Array<{ need: string; word: string; intents: string[] }>;
  intents: string[];
}

/** The text an agent describes itself with, lower-cased. */
export function agentText(f: RegistrationFile | null): string {
  if (!f) return '';
  const svc = [...(Array.isArray(f.services) ? f.services : []), ...(Array.isArray(f.endpoints) ? f.endpoints : [])];
  const parts: unknown[] = [f.name, f.description, ...svc.flatMap((s) => [s?.name, ...(Array.isArray((s as { skills?: unknown[] }).skills) ? (s as { skills: unknown[] }).skills : []), ...(Array.isArray((s as { domains?: unknown[] }).domains) ? (s as { domains: unknown[] }).domains : [])])];
  return ` ${parts.filter((p) => typeof p === 'string').join(' ').toLowerCase()} `;
}

export function mapCapabilities(f: RegistrationFile | null, catalog: CatalogIntent[], blocked: Set<string>): CapabilityMap {
  const text = agentText(f);
  const live = new Set(catalog.filter((c) => (c.lifecycle_state ?? 'active') === 'active' && !blocked.has(c.intent_id)).map((c) => c.intent_id));
  const matches: CapabilityMap['matches'] = [];
  for (const r of CAPABILITY_RULES) {
    const word = r.words.find((w) => text.includes(w));
    if (!word) continue;
    const intents = r.intents.filter((i) => live.has(i));
    if (intents.length) matches.push({ need: r.need, word: word.trim(), intents });
  }
  const svc = [...(Array.isArray(f?.services) ? f!.services! : []), ...(Array.isArray(f?.endpoints) ? f!.endpoints! : [])];
  return {
    text: text.trim().slice(0, 240),
    x402: f?.x402Support === true,
    services: svc.map((s) => String(s?.name ?? '')).filter(Boolean),
    matches,
    intents: [...new Set(matches.flatMap((m) => m.intents))].sort(),
  };
}
