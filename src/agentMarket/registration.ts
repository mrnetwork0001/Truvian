/**
 * Truvian's ERC-8004 registration, PREPARED AND NOT SENT (Ethereum use case
 * #50). Registering mints an agent NFT from the caller's wallet: that is a
 * transaction, and it needs the user's approval. This module only builds the
 * registration file and the unsigned calldata, and dry-runs it with eth_call
 * (a read: nothing is signed or broadcast).
 */
import { encodeFunctionData } from 'viem';
import { IDENTITY_ABI } from './registry.js';

/** The registration file (ERC8004SPEC.md "registration-v1"), advertising Truvian's x402 offer and the intents it resells. */
export function truvianRegistrationFile(intents: string[]) {
  return {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name: 'Truvian',
    description: `Telegraph intelligence for agents, paid per answer over x402 (USDC, Monad testnet, $0.02 an answer): any Telegraph V2 intent answered by the node's top-ranked miner, returned with the escrow receipt and the node's signal. Intents mapped for Ethereum agents: ${intents.join(', ')}. Also signed due diligence reports ($0.10).`,
    image: 'https://truvian.xyz/brand/truvian-header.png',
    services: [
      { name: 'web', endpoint: 'https://truvian.xyz/' },
      { name: 'x402', endpoint: 'https://truvian.xyz/monad/v1', version: '2' },
    ],
    x402Support: true,
    active: true,
    registrations: [] as Array<{ agentId: number; agentRegistry: string }>,
    supportedTrust: ['reputation'],
  };
}

/** A data: URI holding the whole file on chain, as the spec allows. */
export function dataUri(file: unknown): string {
  return `data:application/json;base64,${Buffer.from(JSON.stringify(file)).toString('base64')}`;
}

export function prepareRegisterTx(registry: `0x${string}`, chainId: number, agentURI: string) {
  return {
    status: 'PREPARED, NOT SENT: needs the user\'s approval and a wallet of the user\'s choosing',
    chainId,
    to: registry,
    value: '0',
    function: 'register(string agentURI)',
    data: encodeFunctionData({ abi: IDENTITY_ABI, functionName: 'register', args: [agentURI] }),
    after: 'once mined, read agentId from the Registered event, add {agentId, agentRegistry: "eip155:<chainId>:<registry>"} to registrations[] and call setAgentURI (also a transaction, also for the user to approve)',
  };
}
