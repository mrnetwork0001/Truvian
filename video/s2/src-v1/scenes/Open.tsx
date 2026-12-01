import React from "react";
import { interpolate } from "remotion";
import { C, mono, sans } from "../theme";
import { clamp, expo } from "../ui/motion";
import { Count } from "../ui/Count";
import memos from "../../data/memos.json";
import { Fill, GridBg, In, Kicker, Stamp, Ser, easeIn, useCue } from "./common";

const W = (memos as any)["4SpzhW8i"].memo;
const CLAIM = Number(W.checks[0].claim.totalSupply); // 33,246,830,704 (the model's figure)
const CHAIN = Number(W.chainReads[0].whole); // 44,817,776,470.35 (Ethereum totalSupply())
const BLOCK = W.chainReads[0].at.replace("block ", "");
const MINER = W.purchases[0];

/** Cold open: a frontier model's research against the chain, from memo 4SpzhW8i (Nov 26, 11:19 UTC). */
export const Open: React.FC = () => {
  const { f, rel } = useCue("open");
  const tUsdc = rel("USDC's"), tThirty = rel("thirty-three"), tChain = rel("chain"), tForty = rel("forty-four"), tEleven = rel("Eleven"), tShort = rel("short.");
  const maxW = 1100;
  const wClaim = (CLAIM / CHAIN) * maxW * easeIn(f, tThirty - 4, 30);
  const wChain = maxW * easeIn(f, tForty - 4, 30);
  const gap = easeIn(f, tEleven - 4, 22);
  return (
    <Fill bg={C.bg}>
      <GridBg opacity={0.7} />
      <div style={{ position: "absolute", left: 140, top: 110 }}>
        <In at={rel("November") - 6}><Kicker>Nov 26, 2026 · 11:19 UTC · agent work verification</Kicker></In>
      </div>
      <div style={{ position: "absolute", left: 140, top: 168, fontSize: 64, letterSpacing: "-0.04em", lineHeight: 1.08, width: 1300 }}>
        <In at={rel("An") - 4}>An AI agent hands in <Ser>research.</Ser></In>
      </div>
      {/* the model's answer */}
      <div style={{ position: "absolute", left: 140, top: 360, opacity: easeIn(f, tUsdc - 6) }}>
        <div style={{ fontFamily: mono, fontSize: 18, letterSpacing: "0.12em", color: C.boneFaint, textTransform: "uppercase" }}>Deliverable · gemini-3.1-pro-preview · USDC total supply on Ethereum</div>
        <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 30 }}>
          <div style={{ height: 54, width: wClaim, background: "linear-gradient(90deg, rgba(236,229,214,0.22), rgba(236,229,214,0.4))", borderRadius: 3 }} />
          <div style={{ fontFamily: sans, fontSize: 52, letterSpacing: "-0.03em", color: C.bone, opacity: easeIn(f, tThirty) }}>
            <Count to={CLAIM / 1e9} at={tThirty} dur={30} decimals={1} suffix="B" />
          </div>
        </div>
      </div>
      {/* the chain read */}
      <div style={{ position: "absolute", left: 140, top: 540, opacity: easeIn(f, tChain - 6) }}>
        <div style={{ fontFamily: mono, fontSize: 18, letterSpacing: "0.12em", color: C.goldSoft, textTransform: "uppercase" }}>The chain · totalSupply() at block {BLOCK}</div>
        <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 30 }}>
          <div style={{ position: "relative", height: 54, width: wChain, background: `linear-gradient(90deg, ${C.gold}, ${C.goldSoft})`, borderRadius: 3, boxShadow: "0 0 40px rgba(202,165,61,0.25)" }}>
            {/* the missing part */}
            <div style={{ position: "absolute", left: (CLAIM / CHAIN) * maxW, top: -14, height: 82, width: ((CHAIN - CLAIM) / CHAIN) * maxW, border: `2px dashed ${C.reject}`, borderRadius: 4, opacity: gap, background: "rgba(208,100,90,0.10)" }} />
          </div>
          <div style={{ fontFamily: sans, fontSize: 52, letterSpacing: "-0.03em", color: C.goldSoft, opacity: easeIn(f, tForty) }}>
            <Count to={CHAIN / 1e9} at={tForty} dur={30} decimals={1} suffix="B" />
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 140 + (CLAIM / CHAIN) * maxW, top: 700, width: ((CHAIN - CLAIM) / CHAIN) * maxW, textAlign: "center", opacity: gap, transform: `translateY(${(1 - gap) * 20}px)` }}>
        <div style={{ fontFamily: sans, fontSize: 64, letterSpacing: "-0.04em", color: C.reject }}>−<Count to={(CHAIN - CLAIM) / 1e9} at={tEleven} dur={26} decimals={1} suffix="B" /></div>
      </div>
      <div style={{ position: "absolute", left: 140, top: 830, width: 1100, fontFamily: sans, fontSize: 21, color: C.boneDim, lineHeight: 1.45, opacity: easeIn(f, tEleven + 10) }}>
        The Telegraph miner Truvian bought agreed with the chain: {MINER.minerName.split(" —")[0]}, rank {MINER.servedRank}, $0.01, signal {MINER.signalHash.slice(0, 10)}…
      </div>
      <div style={{ position: "absolute", left: 1330, top: 700 }}>
        <Stamp at={tShort} text="CONTRADICTED" color={C.reject} size={38} rot={-8} />
      </div>
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(60% 60% at 50% 50%, transparent 55%, rgba(0,0,0,0.55))", opacity: interpolate(f, [0, 30], [1, 0.8], clamp) }} />
    </Fill>
  );
};
