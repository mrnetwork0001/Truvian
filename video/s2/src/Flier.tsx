import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { mono, sans } from "./theme";
import { K, Plates } from "./ui/v2";

/**
 * Steady x Truvian flier, in the film's v3 look. Facts as recorded on 30 Nov 2026:
 * Steady's rescue on Solana mainnet (tx 2Nkmhw9H…3yhH3) confirmed by Truvian's miner (node 8453,
 * CRYPTO_TRANSFER_VERIFY) through Telegraph; Truvian buying Solana pool liquidity from Steady's
 * miner (node 7420317, LIQUIDITY_DEPTH_VERIFY), Orca SOL/USDC.
 */
const Side: React.FC<{ x: number; logo: React.ReactNode; who: string; does: string; intent: string; node: string; proof: string }> = ({ x, logo, who, does, intent, node, proof }) => (
  <div style={{ position: "absolute", left: x, top: 300, width: 760 }}>
    <div style={{ display: "flex", alignItems: "center", gap: 18 }}>{logo}<span style={{ fontFamily: mono, fontSize: 20, color: K.gray, letterSpacing: "0.04em" }}>{who}</span></div>
    <div style={{ marginTop: 26, fontSize: 46, lineHeight: 1.15, letterSpacing: "-0.03em", color: K.ink }}>{does}</div>
    <div style={{ marginTop: 26, display: "flex", gap: 12, flexWrap: "wrap" }}>
      <span style={{ fontFamily: mono, fontSize: 18, padding: "8px 16px", borderRadius: 999, background: "#1c1c1b", color: K.ink, boxShadow: "0 0 0 1px #2c2c2a" }}>{intent}</span>
      <span style={{ fontFamily: mono, fontSize: 18, padding: "8px 16px", borderRadius: 999, background: "#1c1c1b", color: K.ink, boxShadow: "0 0 0 1px #2c2c2a" }}>{node}</span>
    </div>
    <div style={{ marginTop: 22, fontSize: 24, color: K.gray, lineHeight: 1.4 }}>{proof}</div>
  </div>
);

export const SteadyFlier: React.FC = () => (
  <AbsoluteFill style={{ background: K.black, color: K.ink, fontFamily: sans, overflow: "hidden" }}>
    <div style={{ position: "absolute", left: 120, top: 100, display: "flex", alignItems: "center", gap: 28 }}>
      <Img src={staticFile("logos/steady.svg")} style={{ height: 88, borderRadius: 18 }} />
      <span style={{ fontSize: 56, color: K.gray, fontWeight: 300 }}>×</span>
      <Img src={staticFile("brand/truvian-header.png")} style={{ height: 96 }} />
    </div>
    <div style={{ position: "absolute", right: 120, top: 122, display: "flex", alignItems: "center", gap: 14 }}>
      <Img src={staticFile("logos/telegraph.png")} style={{ height: 44 }} />
      <span style={{ fontFamily: mono, fontSize: 20, color: K.gray, letterSpacing: "0.06em" }}>WIRED BOTH WAYS ON TELEGRAPH</span>
    </div>
    <Side x={120} logo={<Img src={staticFile("brand/truvian-mark.png")} style={{ height: 56 }} />} who="TRUVIAN, FOR STEADY"
      does="When Steady rescues a loan, Truvian's miner checks the money really moved."
      intent="transfer verification" node="node 8453"
      proof="Steady's first live rescue on Solana mainnet, confirmed through Telegraph on 30 Nov." />
    <div style={{ position: "absolute", left: 958, top: 300, width: 2, height: 520, background: "#262624" }} />
    <Side x={1040} logo={<Img src={staticFile("logos/steady.svg")} style={{ height: 56, borderRadius: 12 }} />} who="STEADY, FOR TRUVIAN"
      does="Before Truvian acts on a Solana pool, Steady's miner says how deep it really is."
      intent="pool liquidity" node="node 7420317"
      proof="It reads Orca, Raydium and Meteora pools. Truvian bought Orca SOL/USDC through Telegraph on 30 Nov." />
    <div style={{ position: "absolute", left: 120, top: 900, fontSize: 52, letterSpacing: "-0.035em" }}>Two teams, two miners. <span style={{ color: K.gold }}>Real work, both ways.</span></div>
    <div style={{ position: "absolute", left: 120, top: 990, fontFamily: mono, fontSize: 22, color: K.gray, letterSpacing: "0.02em" }}>steady.jdollar.site · truvian.xyz</div>
    <div style={{ opacity: 0.9 }}><Plates x={1700} y={960} w={70} mode="dark" gap={10} at={-200} /></div>
  </AbsoluteFill>
);
