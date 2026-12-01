// Reads every transaction the film quotes back from the chains (read-only RPC) into
// data/onchain.json: hash, block, UTC time, from, to, status and decoded ERC-20 transfers.
// Also snapshots the Telegraph escrow ledger and Truvian's live counters, with the time read.
//   node scripts/onchain.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./env-lite.mjs";

const NETS = {
  sepolia: { rpc: ["https://ethereum-sepolia-rpc.publicnode.com", "https://1rpc.io/sepolia", "https://sepolia.gateway.tenderly.co"], explorer: "https://sepolia.etherscan.io/tx/", name: "Ethereum Sepolia" },
  base: { rpc: "https://mainnet.base.org", explorer: "https://basescan.org/tx/", name: "Base mainnet" },
  "base-sepolia": { rpc: "https://sepolia.base.org", explorer: "https://sepolia.basescan.org/tx/", name: "Base Sepolia" },
  "monad-testnet": { rpc: "https://testnet-rpc.monad.xyz", explorer: "https://testnet.monadscan.com/tx/", name: "Monad testnet" },
};

const EVM = [
  ["reg6194", "sepolia", "0xa49244818b8d2dbd8a495909af93bf6f5af985cfd58571f581b6298e984d01f8", "Miner 6194 registered (six on-chain intents)"],
  ["reg6234", "sepolia", "0x034db79cc61748b55c51eeceeec2be520924eec443759130d806836aef973f02", "Miner 6234 registered (translation on NVIDIA)"],
  ["reg6266", "sepolia", "0x513438ee43084509967c93004c81e16ae41d4f2ba5cf5080a847baf75d2a0469", "Miner 6266 registered (translation on Tencent Hunyuan)"],
  ["reg6267", "sepolia", "0x7e02f5d10cca12755f828b83e78c311b46e7b2027447876395e0ec49d02ca4b9", "Miner 6267 registered (translation on ByteDance Seed)"],
  ["eval312", "sepolia", "0x170b92476d422970ee1d42f1407ccfa177dc68251d7ee9b7e3be05c2a1f5a775", "Evaluator 312 registered (SMART_CONTRACT_AUDIT)"],
  ["eval316", "sepolia", "0x4ab6e435c3ba7258b3f62edae3b2b33339169f794368b8aae26c6c9dbb71ef9d", "Evaluator 316 registered (CORPORATE_REGISTRY_LOOKUP)"],
  ["acceptor10", "base-sepolia", "0x686539051f101d6b60b729a57a7561961df8324d2b453096c4a2063e57ba5455", "Acceptor job 10 completed: Truvian paid as seller"],
  ["acp83057", "base", "0x24e351854814fc1d0b9c9a7d078b07e31af8d8d14874fa3bdab4660bc1e16d69", "ACP job 83057: Truvian as evaluator accepts, provider paid"],
  ["acp83058", "base", "0x2d34a514f27055d7af18805d8f3d5f138929eb1c2f5553e84eb14272a7b45435", "ACP job 83058: Truvian as evaluator rejects a false delivery, buyer refunded"],
  ["acp83059", "base", "0x9da99bf242ac5b0d4b3479569ab163f95bdeaf4e2c79d908c23ea887d4137773", "ACP job 83059: incomplete delivery rejected, buyer refunded"],
  ["monad_diligence", "monad-testnet", "0x71c4aa2720db853570fcef5250b085780a7917a7d4bd56e255e1f4a081a2542e", "Due diligence sold on Monad: $0.10 USDC"],
];
const SOL = [["solana_release", "382vFshku8AJtsnPWiPHVbsmDu3DRqKqM9LMzVyGSuQXDsBTRHQ38PCgwfHixRhLw5o2H6Tj6fLipWcFwyF3Ukkg", "Settlement desk RELEASE: 1 test token paid on Solana devnet (memo sEDw0qBk)"]];

const rpc = async (urls, method, params) => {
  const list = Array.isArray(urls) ? urls : [urls];
  for (let i = 0; i < 6; i++) {
    const url = list[i % list.length];
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      const j = await r.json();
      if (j.result !== undefined && j.result !== null) return j.result;
    } catch {}
    await new Promise((res) => setTimeout(res, 700 * (i + 1)));
  }
  throw new Error(`${method} failed on ${list.join(", ")}`);
};
const hexToStr = (h) => { const b = Buffer.from(h.slice(2), "hex"); const len = parseInt(b.subarray(32, 64).toString("hex"), 16); return b.subarray(64, 64 + len).toString("utf8"); };
const tokenMeta = {};
async function meta(net, addr) {
  const k = net + addr;
  if (tokenMeta[k]) return tokenMeta[k];
  let symbol = null, decimals = null;
  try { symbol = hexToStr(await rpc(NETS[net].rpc, "eth_call", [{ to: addr, data: "0x95d89b41" }, "latest"])); } catch {}
  try { decimals = parseInt(await rpc(NETS[net].rpc, "eth_call", [{ to: addr, data: "0x313ce567" }, "latest"]), 16); } catch {}
  return (tokenMeta[k] = { symbol, decimals });
}
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const fmt = (raw, d) => { if (d == null) return raw.toString(); const s = raw.toString().padStart(d + 1, "0"); const i = s.slice(0, -d) || "0", f = s.slice(-d).replace(/0+$/, ""); return f ? `${i}.${f}` : i; };

const out = { readAt: new Date().toISOString(), evm: {}, solana: {}, telegraph: {}, truvian: {} };
for (const [key, net, hash, what] of EVM) {
  const N = NETS[net];
  const rc = await rpc(N.rpc, "eth_getTransactionReceipt", [hash]);
  const blk = await rpc(N.rpc, "eth_getBlockByNumber", [rc.blockNumber, false]);
  const transfers = [];
  for (const l of rc.logs) {
    if (l.topics[0] !== TRANSFER || l.topics.length !== 3) continue;
    const m = await meta(net, l.address);
    const raw = BigInt(l.data);
    transfers.push({ token: l.address, symbol: m.symbol, from: "0x" + l.topics[1].slice(26), to: "0x" + l.topics[2].slice(26), amount: fmt(raw, m.decimals) });
  }
  out.evm[key] = {
    what, network: N.name, hash, blockNumber: parseInt(rc.blockNumber, 16), timestampISO: new Date(parseInt(blk.timestamp, 16) * 1000).toISOString(),
    from: rc.from, to: rc.to, status: rc.status === "0x1" ? "success" : "reverted", logs: rc.logs.length, transfers, explorer: N.explorer + hash,
  };
  console.log(key, out.evm[key].timestampISO, out.evm[key].status, transfers.map((t) => `${t.amount} ${t.symbol}`).join(", "));
}
for (const [key, sig, what] of SOL) {
  const tx = await rpc("https://api.devnet.solana.com", "getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "finalized" }]);
  const pre = tx.meta.preTokenBalances || [], post = tx.meta.postTokenBalances || [];
  const deltas = post.map((p) => { const q = pre.find((x) => x.accountIndex === p.accountIndex); return { owner: p.owner, mint: p.mint, delta: (Number(p.uiTokenAmount.uiAmountString) - Number(q?.uiTokenAmount.uiAmountString ?? 0)).toString() }; });
  out.solana[key] = { what, network: "Solana devnet", signature: sig, slot: tx.slot, timestampISO: new Date(tx.blockTime * 1000).toISOString(), status: tx.meta.err ? "failed" : "success", tokenDeltas: deltas, explorer: `https://explorer.solana.com/tx/${sig}?cluster=devnet` };
  console.log(key, out.solana[key].timestampISO, out.solana[key].status, JSON.stringify(deltas));
}
const ledger = await (await fetch("https://devnode.telegraphprotocol.com/v1/ledger/account/0x29476125898638c8634a97fdca8994530e8c9055")).json();
out.telegraph.escrowLedger = { account: "0x29476125898638c8634a97fdca8994530e8c9055", raw: ledger, readAt: new Date().toISOString() };
const stats = await (await fetch("https://truvian.xyz/api/stats")).json();
out.truvian.stats = { preflightsRun: stats.preflightsRun, telegraphRequests: stats.telegraphRequests, telegraphLedger: stats.telegraphLedger, readAt: new Date().toISOString() };
const miners = {};
for (const id of [6194, 6234, 6266, 6267]) {
  const m = (await (await fetch(`https://devnode.telegraphprotocol.com/api/miners/${id}`)).json()).miner;
  miners[id] = { slug: m.slug, status: m.activation_status, intents: m.supported_intents, registeredAt: m.registered_at };
}
out.telegraph.miners = miners;
const evals = {};
for (const id of [312, 316]) {
  const w = (await (await fetch(`https://devnode.telegraphprotocol.com/api/wasm/${id}`)).json()).wasm;
  evals[id] = { intent: w.intent_id, champion: w.is_champion, score: w.eval_score, stage: w.stage, reason: w.eval?.reason };
}
out.telegraph.evaluators = evals;
const cat = await (await fetch("https://devnode.telegraphprotocol.com/api/miners?intent=LANGUAGE_TRANSLATION_GENERAL")).json();
out.telegraph.translationRanks = (Array.isArray(cat) ? cat : cat.miners).filter((m) => m.slug.startsWith("truvian-")).map((m) => ({ id: m.id, slug: m.slug, score: m.scores?.find((s) => s.intent_id === "LANGUAGE_TRANSLATION_GENERAL") }));
mkdirSync(join(ROOT, "data"), { recursive: true });
writeFileSync(join(ROOT, "data/onchain.json"), JSON.stringify(out, null, 1));
console.log("wrote data/onchain.json");
