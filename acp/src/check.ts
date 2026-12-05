/**
 * Read-only connection check for one ACP role: no signing, no transaction.
 *
 *   npx tsx src/check.ts [TRUVIAN|BUYER|DEMO_PROVIDER]           the role's own agent and offerings
 *   npx tsx src/check.ts BUYER 0x<wallet>                        any agent's registry entry, offerings with
 *                                                                 their requirement schemas and subscription packages
 */
import { createAgent } from './agent.js';
import { network, wallet, type Role } from './config.js';

const role = (process.argv[2] ?? 'TRUVIAN') as Role;
const other = process.argv[3];
const agent = await createAgent(role);
if (other) {
  const d = await agent.getAgentByWalletAddress(other);
  console.log(JSON.stringify(d ? {
    name: d.name, walletAddress: d.walletAddress, role: d.role, cluster: d.cluster, tag: d.tag, lastActiveAt: d.lastActiveAt, chains: d.chains, rating: d.rating, isNew: d.isNew, subscriptions: d.subscriptions,
    offerings: d.offerings.map((o) => ({ name: o.name, priceUsd: o.priceValue, priceType: o.priceType, slaMinutes: o.slaMinutes, requiredFunds: o.requiredFunds, requirements: o.requirements, subscriptions: o.subscriptions ?? [] })),
  } : { found: false }, null, 1));
  process.exit(0);
}
const address = await agent.getAddress();
const me = await agent.getMe();
const offerings = (me as any).jobOfferings ?? (me as any).offerings ?? [];
console.log(JSON.stringify({
  role, network: network(),
  addressMatchesEnv: address.toLowerCase() === wallet(role).walletAddress.toLowerCase(),
  name: (me as any).name, id: (me as any).id,
  offerings: offerings.map((o: any) => ({ name: o.name, price: o.price ?? o.priceUsd ?? o.priceV2 })),
  fields: Object.keys(me as any),
}, null, 1));
process.exit(0);
