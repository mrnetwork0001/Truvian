/**
 * Direct chain reads for the Ethereum desks, over the truth API's public
 * endpoints (src/truth/endpoints.ts, read only). A read is tried on each
 * endpoint in turn until one answers: public endpoints rate-limit (eth.drpc.org
 * answered 429 on 30 Nov after a few calls), and an unreadable endpoint is not
 * a fact about the chain.
 */
import type { PublicClient } from 'viem';
import { receiptArchives, stateEndpoints, type CurrentChain } from '../truth/endpoints.js';

export type EvmChain = Extract<CurrentChain, 'ethereum' | 'base' | 'optimism' | 'arbitrum'>;

export interface Read<T> {
  value: T;
  /** The endpoint that answered */
  source: string;
}

export async function readAny<T>(chain: EvmChain, fn: (c: PublicClient) => Promise<T>, archives = false): Promise<Read<T>> {
  const endpoints = archives ? receiptArchives(chain) : stateEndpoints(chain);
  const errors: string[] = [];
  for (const e of endpoints) {
    try {
      return { value: await fn(e.client), source: e.url };
    } catch (err) {
      errors.push(`${new URL(e.url).host}: ${(err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 100)}`);
    }
  }
  throw new Error(`no ${chain} endpoint answered (${errors.join('; ')})`);
}

/** The read's value, or null with the error kept, for facts a report can do without. */
export async function tryRead<T>(chain: EvmChain, fn: (c: PublicClient) => Promise<T>, archives = false): Promise<{ value: T | null; source: string | null; error: string | null }> {
  try {
    const r = await readAny(chain, fn, archives);
    return { value: r.value, source: r.source, error: null };
  } catch (err) {
    return { value: null, source: null, error: err instanceof Error ? err.message.slice(0, 400) : String(err) };
  }
}

export const EXPLORER: Record<EvmChain, string> = {
  ethereum: 'https://etherscan.io',
  base: 'https://basescan.org',
  optimism: 'https://optimistic.etherscan.io',
  arbitrum: 'https://arbiscan.io',
};

export const txUrl = (chain: EvmChain, hash: string) => `${EXPLORER[chain]}/tx/${hash}`;
export const addressUrl = (chain: EvmChain, a: string) => `${EXPLORER[chain]}/address/${a}`;
