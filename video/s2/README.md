# Truvian demo film (Telegraph Season II)

A 2:55 film made with [Remotion](https://www.remotion.dev) for the Telegraph Season II judges. It opens on a real failure (a frontier model's USDC research, 11.6 billion short of the chain), shows why Telegraph fixes the source, then Truvian: how a decision is made, the desks, the businesses and agents that use it, all three tracks, the sponsor use cases, the live record on Base, Monad and Solana, what makes it different, and the mainnet plan.

Deliverables (after the final render): `out/truvian-demo-4k.mp4`, `out/truvian-thumbnail.png` and `.jpg`. YouTube title, description, explorer links and chapters: `youtube.txt`.

## What is real

- **The cold open and the problem (scenes 01, 02):** memo [`4SpzhW8i`](https://truvian.xyz/api/work/4SpzhW8i) (Nov 26, 11:19 UTC): gemini-3.1-pro-preview's answer put USDC's supply at 33,246,830,704; Ethereum `totalSupply()` read 44,817,776,470.35 at block 26,499,032; the Telegraph miner LiveCert (rank 1, $0.01, signal `0x84973139…`) agreed with the chain. The SQUID case is memo [`FKLfi2qT`](https://truvian.xyz/preflight?m=FKLfi2qT) (Nov 20, REVIEW); the Garantex payment is memo [`Py5ehwTL`](https://truvian.xyz/preflight?m=Py5ehwTL) (Nov 25, 11:14 UTC, REJECT). All read from the live API into `data/memos.json` at 2026-12-01 05:14 UTC.
- **Telegraph (scene 03):** the miner names are those that answered Truvian's asks in its memos; the answer card is the real purchase in `4SpzhW8i` (price $0.01, escrow receipt `0x33fbdd70…862a`, signal `0x84973139…a2cc`). The fan-out from one question to six miners is a diagram of how the node routes, not a recording of one ask.
- **The desks (scene 06):** recorded from the live site. The desk switcher on https://truvian.xyz and the Garantex memo at `/preflight?m=Py5ehwTL`, its two blocking findings (US OFAC SDN match; registry not active, Estonia) and its signature check ("Verify signature", a read-only POST).
- **Businesses and agents (scene 07):** the Hunyuan investigation is memo [`cez-LgYY`](https://truvian.xyz/api/work/cez-LgYY) (Nov 30, REVIEW, "Do not sign yet.", model `tencent/hy4` served by Tencent through OpenRouter). The Monad sale is `0x71c4aa27…a2542e` (Monad testnet, block 83,963,347, 2026-11-30 01:28:19 UTC). ACP job 83058's rejection and refund is `0x2d34a514…b45435` (Base mainnet, block 62,588,239, 2026-11-26 15:47:03 UTC), shown on Basescan; the buyer and provider in that job were Truvian's own demo agents.
- **The three tracks (scene 08):** miners 6194, 6234, 6266 and 6267 as listed on the devnode; evaluators 312 (79.31%, 29 pairs) and 316 (76.67%, 30 pairs), both champion from 29 Nov until 2 Dec (registrations 668 and 665 from another team took the seats that day; the film says so), read from `/api/wasm/<id>` and recorded on Anjoman's explorer.
- **The use cases (scene 09):** figures from the repo's write-ups: `integrations/nemo/` (ETH guessed at about $3,500 without Telegraph, $1,659 with it), `cases/` (9 of 12 example cases right with Telegraph, 4 without), `statseeker/` (91.7% of root causes against 83.3% for rules; **the network is simulated**, as the card says), `campaigns/` (Seed and Seedream, one image refused). The section footage is the live landing page.
- **The record (scene 10):** 669 paid Telegraph requests and $23.52 paid to miners (test USDC, node ledger), from `/api/stats` at 2026-12-03 09:17 UTC; most requests are Truvian's own test runs. ACP job 83057 `0x24e35185…e16d69` (Base mainnet, block 62,587,998, 2026-11-26 15:46:15 UTC); Monad as above; Solana devnet `382vFshku8…F3Ukkg` (slot 526,131,604, 2026-11-25 11:16:45 UTC).
- **Every hash, block and time** is read back over public RPC into `data/onchain.json` (`npm run onchain`, read 2026-12-01 05:20 UTC): Ethereum Sepolia (registrations `0x513438ee…2a0469` (Ethereum Sepolia, block 12,246,640, 2026-11-30 23:44:36 UTC) and `0x7e02f5d1…2ca4b9` (Ethereum Sepolia, block 12,246,642, 2026-11-30 23:45:24 UTC), among others), Base mainnet, Base Sepolia (Acceptor job 10, `0x68653905…ba5455` (Base Sepolia, block 65,565,391, 2026-11-30 10:35:47 UTC)), Monad testnet and Solana devnet.
- **Footage:** headless Chrome at 1600×900, device scale 2 (`scripts/capture.mjs`), recorded Dec 1, 2026 around 06:30 UTC: truvian.xyz (hero, desks, evidence, tracks, use cases, roadmap), the Garantex memo, Basescan, Sepolia Basescan, Sepolia Etherscan, Solana Explorer and Anjoman. No writes: no run was started and nothing was bought or sent. Monadscan refused headless browsers, so the Monad sale is a card with its hash.
- **Logos:** Truvian's own lockup (`src/shield/public/brand/truvian-header.png`, the mark cropped from it). Partner logos from the repo (`brand/partners/`: NVIDIA, Tencent Hunyuan, ByteDance, Ethereum, Solana, Monad, x402) and from the partners' own sites, unaltered: Telegraph's mark and social card (telegraphprotocol.com), Anjoman (anjoman.ai), Virtuals (virtuals.io), P2P.org (p2p.org), Statseeker (statseeker.com) and Base (base.org).
- **The extension scene (scene 10):** figures copied by `scripts/extension-data.mjs` from the repo's signed run files, not typed: P2P.org's 686 Lido validators over 225 epochs (`staking/runs/assure-2026-12-01T20-34-32-480Z.json`: 0 missed of 154,350 attestations, 99.847% of ideal against 98.234% for a network sample, 685 balances reconciled to the gwei); the three agent platforms published on 2 Dec, with their real logos (Coze's and Animoca Minds' icons and Tencent Cloud ADP's wordmark, from the platforms' own sites) and the results of their first runs as recorded in `integrations/platforms/*/README.md` (Coze: seven tools passing live paid asks; ADP: Siemens PROCEED, Rosoboronexport DECLINE; Minds: SAND CLEAR, supply claim TRUE, $0.03); Truvian's ERC-8004 registration as agent 11510, read back from Ethereum Sepolia (tx `0x988c89ce…795c`, block 12,252,540, 20:45:48 UTC on 1 Dec). The 15 mission names are Telegraph's. The count of 44 sponsor use cases is the numbered rows on truvian.xyz on 1 Dec.
- **The campaign images (scene 09):** `campaigns/2026-11-30T13-57-49-938Z/ad-2.jpg` (accepted) and `ad-1.jpg` (refused: the image shows "200", which is not a researched fact), exactly as Seedream rendered them; the verdicts are from that run's `report.json`.
- **The motif:** Truvian's mark is three plates; in the film they are the chain, Telegraph's evidence (gold) and the decision. They light up one by one and lock into the logo.
- **Design:** v3 follows the rules in `lessons.md` (black and off-white cut on the word, one sentence per shot, tactile objects, gold only where a decision lands). Earlier cuts are kept as `out/draft-v1.mp4` and `out/draft-v2.mp4`, with v1's source in `src-v1/`.
- **Narration, music and sound:** ElevenLabs. The narrator is Daniel; the score is ElevenLabs Music; the effects are ElevenLabs sound generation.

## Build it

The ElevenLabs key is read at runtime from `~/.config/elevenlabs/.env` and never stored here.

```
npm install
npm run onchain && node scripts/memos.mjs                      # chain and memo data (read-only)
npm run vo && npm run music && npm run sfx && npm run timing   # audio and timing
npm run capture && npm run encode                              # live footage (no writes)
npm run studio                                                 # preview
npm run draft                                                  # half-scale check render
npm run render4k && npm run finish && npm run poster           # 4K master at -14 LUFS, thumbnail
```

`script.json` holds every spoken line (`say` spells a word the way it is pronounced, such as "Troovian"); `src/timing.json` places each word on the frame it is spoken, and the scenes animate on those words.
