// Copies the figures the "extension" scene shows from the repo's signed run files into
// data/extension.json (no number typed by hand): P2P.org assurance (staking/runs), the nine
// tokenised-fund memos (tokenised/runs) and Truvian's ERC-8004 registration (read on chain).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./env-lite.mjs";
const REPO = join(ROOT, "../..");
const a = JSON.parse(readFileSync(join(REPO, "staking/runs/assure-2026-12-01T20-34-32-480Z.json"), "utf8")).record;
const t = JSON.parse(readFileSync(join(REPO, "tokenised/runs/2026-12-01T20-22-39-357Z/report.json"), "utf8")).report;
const rpc = async (method, params) => (await (await fetch("https://ethereum-sepolia-rpc.publicnode.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;
const TX = "0x988c89cefd0d1a6bc01a2f9bb813e1b606f57c81951d90e37f1a3c6cc2cf795c";
const rc = await rpc("eth_getTransactionReceipt", [TX]);
const blk = await rpc("eth_getBlockByNumber", [rc.blockNumber, false]);
const out = {
  readAt: new Date().toISOString(),
  p2p: { validators: a.attestations.set.validators, duties: a.attestations.set.duties, missed: a.attestations.set.missed, effectiveness: a.attestations.set.effectiveness, baselineEffectiveness: a.attestations.baseline.effectiveness, reconciled: a.balances.reconciled, window: a.window },
  tokenised: { block: t.pin.number, blockTime: t.pin.timestamp, memos: t.memos.map((m) => ({ symbol: m.symbol, decision: m.decision, markUsd: m.markUsd ?? null })) },
  erc8004: { agentId: 11510, registry: "0x8004A818BFB912233c491871b3d84c89A494BD9e", network: "Ethereum Sepolia", tx: TX, block: parseInt(rc.blockNumber, 16), status: rc.status === "0x1" ? "success" : "reverted", timestampISO: new Date(parseInt(blk.timestamp, 16) * 1000).toISOString(), from: rc.from },
  missions: ["Exchange", "Stablecoin", "Institutional Markets", "Legal", "Conflict Intelligence", "Resources & Agriculture", "Consumer Platform", "Commodities", "Personal Agent", "Model Economy", "Autonomous Systems", "Mining & Power", "Asset Management", "Web3 & DeFi", "Consumer Automation"],
};
writeFileSync(join(ROOT, "data/extension.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ p2p: out.p2p.effectiveness, memos: out.tokenised.memos.length, erc: out.erc8004.status, block: out.erc8004.block }));
