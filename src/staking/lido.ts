/**
 * Lido on Ethereum, read from its contracts: which validators an operator
 * runs, and what Lido's own accounting reports about them.
 *
 * Why this identifies P2P.org's validators: Lido's curated staking module
 * (NodeOperatorsRegistry, 0x5503…28d5) stores, for each node operator, its
 * name, reward address and the BLS public keys it submitted. Operator 2 is
 * named "P2P.org" on chain (getNodeOperator(2, true), read 2026-12-01). A key
 * the registry marks as used was deposited by Lido's DepositSecurityModule,
 * and the beacon chain then shows it with Lido's withdrawal credentials
 * (0x01 + Lido's WithdrawalVault), which `operatorValidators` checks.
 *
 * What the registry "reports": totalDepositedValidators and
 * totalExitedValidators per operator (the exited count is written by Lido's
 * AccountingOracle from beacon data, at the oracle's reference slot), and the
 * stuck count in getNodeOperatorSummary.
 */
import { createPublicClient, http, parseAbi, type Hex } from 'viem';
import { mainnet } from 'viem/chains';
import { cachedValue } from './net.js';

export const NOR = '0x55032650b14df07b85bF18A3a3eC8E0Af2e028d5' as const;
export const ACCOUNTING_ORACLE = '0x852deD011285fe67063a08005c71a85690503Cee' as const;
export const EL_REWARDS_VAULT = '0x388c818ca8b9251b393131c08a736a67ccb19297';
export const WITHDRAWAL_VAULT = '0xb9d7934878b5fb9610b3fe8a5e441e8fad7e293f';
export const LIDO_CREDENTIALS = `0x010000000000000000000000${WITHDRAWAL_VAULT.slice(2)}`;

const RPC = process.env.STAKING_EL_RPC ?? 'https://ethereum-rpc.publicnode.com';
export const elClient = createPublicClient({ chain: mainnet, transport: http(RPC, { timeout: 30_000, retryCount: 3 }) });

const abi = parseAbi([
  'function getNodeOperatorsCount() view returns (uint256)',
  'function getNodeOperator(uint256 _nodeOperatorId, bool _fullInfo) view returns (bool active, string name, address rewardAddress, uint64 totalVettedValidators, uint64 totalExitedValidators, uint64 totalAddedValidators, uint64 totalDepositedValidators)',
  'function getNodeOperatorSummary(uint256 _nodeOperatorId) view returns (uint256 targetLimitMode, uint256 targetValidatorsCount, uint256 stuckValidatorsCount, uint256 refundedValidatorsCount, uint256 stuckPenaltyEndTimestamp, uint256 totalExitedValidators, uint256 totalDepositedValidators, uint256 depositableValidatorsCount)',
  'function getSigningKeys(uint256 _nodeOperatorId, uint256 _offset, uint256 _limit) view returns (bytes pubkeys, bytes signatures, bool[] used)',
]);
const oracleAbi = parseAbi(['function getLastProcessingRefSlot() view returns (uint256)']);

export interface OperatorInfo {
  id: number;
  name: string;
  active: boolean;
  rewardAddress: string;
  vetted: number;
  exited: number;
  added: number;
  deposited: number;
  stuck: number;
  refunded: number;
  /** The execution block the registry was read at */
  readAtBlock: string;
}

export async function operator(id: number, blockNumber?: bigint): Promise<OperatorInfo> {
  const bn = blockNumber ?? (await elClient.getBlockNumber());
  const [o, s] = await Promise.all([
    elClient.readContract({ address: NOR, abi, functionName: 'getNodeOperator', args: [BigInt(id), true], blockNumber: bn }),
    elClient.readContract({ address: NOR, abi, functionName: 'getNodeOperatorSummary', args: [BigInt(id)], blockNumber: bn }),
  ]);
  return {
    id, active: o[0], name: o[1], rewardAddress: o[2], vetted: Number(o[3]), exited: Number(o[4]), added: Number(o[5]), deposited: Number(o[6]),
    stuck: Number(s[2]), refunded: Number(s[3]), readAtBlock: bn.toString(),
  };
}

/** Every operator in the curated module (id, name, deposited, exited). */
export async function allOperators(): Promise<OperatorInfo[]> {
  const bn = await elClient.getBlockNumber();
  const n = Number(await elClient.readContract({ address: NOR, abi, functionName: 'getNodeOperatorsCount', blockNumber: bn }));
  const out: OperatorInfo[] = [];
  for (let i = 0; i < n; i++) out.push(await operator(i, bn));
  return out;
}

/**
 * The first `count` deposited keys of an operator, in registry order. Used
 * keys never change, so they are cached on disk by (operator, offset, size).
 */
export async function depositedKeys(id: number, count: number): Promise<string[]> {
  const BATCH = 200;
  const out: string[] = [];
  for (let off = 0; off < count; off += BATCH) {
    const lim = Math.min(BATCH, count - off);
    const keys = await cachedValue(`lidoKeys:${id}:${off}:${lim}`, async () => {
      const [pubkeys, , used] = await elClient.readContract({ address: NOR, abi, functionName: 'getSigningKeys', args: [BigInt(id), BigInt(off), BigInt(lim)] });
      const hex = (pubkeys as Hex).slice(2);
      const ks: string[] = [];
      for (let i = 0; i < lim; i++) {
        if (!(used as boolean[])[i]) throw new Error(`key ${off + i} of operator ${id} is not marked used; deposited keys must be`);
        ks.push(`0x${hex.slice(i * 96, (i + 1) * 96)}`);
      }
      return ks;
    });
    out.push(...keys);
  }
  return out;
}

/** The reference slot of the AccountingOracle's last processed report. */
export async function lastOracleRefSlot(): Promise<number> {
  return Number(await elClient.readContract({ address: ACCOUNTING_ORACLE, abi: oracleAbi, functionName: 'getLastProcessingRefSlot' }));
}
