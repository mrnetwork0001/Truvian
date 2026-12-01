/**
 * No-network tests for the agent intelligence marketplace (Ethereum use case
 * #50): capability mapping, the x402 quote decoder and spending policy, and
 * the prepared (unsent) registration.
 *
 *   npx tsx src/scripts/test-agent-market.ts
 */
import { strict as assert } from 'node:assert';
import { decodeFunctionData } from 'viem';
import { mapCapabilities } from '../agentMarket/capabilities.js';
import { checkQuote, decodePaymentRequired, type Quote } from '../agentMarket/client.js';
import { ERC8004_REGISTRIES, IDENTITY_ABI, loadRegistrationFile } from '../agentMarket/registry.js';
import { dataUri, prepareRegisterTx, truvianRegistrationFile } from '../agentMarket/registration.js';

let passed = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); passed++; console.log(`ok  ${name}`); };
const catalog = ['CRYPTO_PRICE_USD', 'GAS_PRICE_GENERAL', 'NEWS_SEARCH_GENERAL', 'SANCTIONS_SCREENING_MATCH_GENERAL', 'WEB_SEARCH_GENERAL', 'SLA_COMPLIANCE_GENERAL'].map((intent_id) => ({ intent_id, lifecycle_state: 'active' }));

await t('capabilities: words map to live intents; blocked and retired intents are dropped', () => {
  const m = mapCapabilities({ name: 'Trader', description: 'Gas-aware trading agent with price feeds and compliance checks', services: [{ name: 'MCP', endpoint: 'x' }], x402Support: true }, catalog, new Set(['SLA_COMPLIANCE_GENERAL']));
  assert.deepEqual(m.intents, ['CRYPTO_PRICE_USD', 'GAS_PRICE_GENERAL', 'SANCTIONS_SCREENING_MATCH_GENERAL']);
  assert.equal(m.x402, true);
  assert.deepEqual(m.services, ['MCP']);
  assert.deepEqual(mapCapabilities({ description: 'tvl of protocols' }, catalog, new Set()).intents, []); // TVL_LOOKUP not in this catalogue
  assert.deepEqual(mapCapabilities(null, catalog, new Set()).intents, []);
});

const header = Buffer.from(JSON.stringify({ x402Version: 2, resource: { url: 'https://truvian.xyz/monad/v1/ask', description: 'One Telegraph answer to GAS_PRICE_GENERAL' }, accepts: [{ scheme: 'exact', network: 'eip155:10143', amount: '20000', asset: '0x534b2f3A21130d7a60830c2Df862319e593943A3', payTo: '0x04b10904205acE6A944065E972E8D6f5f8F4091A', maxTimeoutSeconds: 300, extra: { name: 'USDC', version: '2' } }] })).toString('base64');
const policy = { maxUsd: 0.05, network: 'eip155:10143', asset: '0x534b2f3A21130d7a60830c2Df862319e593943A3', payTo: '0x04b10904205acE6A944065E972E8D6f5f8F4091A', payer: null, chainId: 10143 };

await t('x402: the PAYMENT-REQUIRED header decodes; the policy pays $0.02 and refuses above the cap or to another payee', () => {
  const d = decodePaymentRequired(header)!;
  const q: Quote = { status: 402, raw: header, ...d };
  const ok = checkQuote(q, policy);
  assert.equal(ok.pay, true);
  assert.equal(ok.priceUsd, 0.02);
  assert.equal(ok.wouldSign!.domain.name, 'USDC');
  assert.equal(checkQuote(q, { ...policy, maxUsd: 0.01 }).pay, false);
  assert.equal(checkQuote(q, { ...policy, payTo: '0x0000000000000000000000000000000000000001' }).pay, false);
  assert.equal(checkQuote({ ...q, status: 200 }, policy).pay, false);
  assert.equal(decodePaymentRequired('not base64 json'), null);
});

await t('registration: a spec-shaped file in a data: URI, and register(string) calldata that decodes back', async () => {
  const file = truvianRegistrationFile(['GAS_PRICE_GENERAL']);
  assert.equal(file.type, 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1');
  const uri = dataUri(file);
  assert.deepEqual((await loadRegistrationFile(uri)).file, file);
  const tx = prepareRegisterTx(ERC8004_REGISTRIES.sepolia.identity, 11155111, uri);
  assert.match(tx.status, /NOT SENT/);
  const d = decodeFunctionData({ abi: IDENTITY_ABI, data: tx.data });
  assert.equal(d.functionName, 'register');
  assert.equal(d.args[0], uri);
});

await t('registries: one mainnet and one testnet vanity address, as the ERC-8004 README lists', () => {
  assert.equal(ERC8004_REGISTRIES.ethereum.identity, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432');
  assert.equal(ERC8004_REGISTRIES.sepolia.identity, '0x8004A818BFB912233c491871b3d84c89A494BD9e');
});

console.log(`\n${passed} passed`);
