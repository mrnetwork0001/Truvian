import React from "react";
import { Img, interpolate, staticFile } from "remotion";
import { C, mono, sans } from "../theme";
import { clamp, expo } from "../ui/motion";
import memos from "../../data/memos.json";
import { Fill, In, Kicker, Logo, Ser, easeIn, useCue } from "./common";

const buy = (memos as any)["4SpzhW8i"].memo.purchases[0];
// Ranked miners that answered Truvian's asks, as named in its memos (B4k2AxbY, 4SpzhW8i, Py5ehwTL).
const MINERS = ["LiveCert", "TxLens", "NVD Keyword Review", "VerifyWire", "OpenSanctions US OFAC", "Praman Desk"];

/** Dark: Telegraph's network. A question fans out to ranked specialist miners; the top one answers with a receipt. */
export const Telegraph: React.FC = () => {
  const { f, rel } = useCue("telegraph");
  const tName = rel("Telegraph"), tNet = rel("network"), tAsk = rel("Ask"), tTop = rel("top"), tCent = rel("cent,"), tRcpt = rel("receipt."), tEval = rel("Evaluators"), tRanks = rel("ranks");
  const Q = { x: 330, y: 640 };
  const nodes = MINERS.map((m, i) => ({ m, x: 1010, y: 400 + i * 86 }));
  return (
    <Fill bg={C.bg}>
      <Img src={staticFile("logos/telegraph-card.jpg")} style={{ position: "absolute", right: -120, top: 0, height: 1080, opacity: 0.22 * easeIn(f, 0, 40), filter: "grayscale(1) contrast(1.1)" }} />
      <div style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg, #0d0c0a 35%, rgba(13,12,10,0.6) 70%, rgba(13,12,10,0.85))" }} />
      <div style={{ position: "absolute", left: 120, top: 96, display: "flex", alignItems: "center", gap: 22, opacity: easeIn(f, tName - 6) }}>
        <Img src={staticFile("logos/telegraph.png")} style={{ height: 70 }} />
        <div style={{ fontSize: 66, letterSpacing: "-0.04em" }}>Telegraph <Ser>fixes the source.</Ser></div>
      </div>
      <div style={{ position: "absolute", left: 124, top: 196 }}><In at={tNet - 6}><Kicker>An open network of specialist miners · Ethereum Sepolia today</Kicker></In></div>
      <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0 }}>
        {nodes.map((n, i) => {
          const p = interpolate(f, [tAsk + i * 3, tAsk + 20 + i * 3], [0, 1], { ...clamp, easing: expo });
          const win = i === 0;
          const hl = win ? easeIn(f, tTop - 2, 14) : 0;
          const d = `M ${Q.x + 200} ${Q.y} C ${Q.x + 420} ${Q.y}, ${n.x - 260} ${n.y}, ${n.x - 20} ${n.y}`;
          return (
            <g key={i}>
              <path d={d} stroke={win ? C.gold : "rgba(236,229,214,0.22)"} strokeWidth={win ? 2 + 2 * hl : 1.5} fill="none" strokeDasharray="1200" strokeDashoffset={1200 * (1 - p)} />
            </g>
          );
        })}
      </svg>
      <div style={{ position: "absolute", left: Q.x - 210, top: Q.y - 54, width: 410, padding: "20px 24px", borderRadius: 6, background: C.ink3, boxShadow: "0 0 0 1px rgba(236,229,214,0.14)", opacity: easeIn(f, tAsk - 6), transform: `translateX(${(1 - easeIn(f, tAsk - 6)) * -30}px)` }}>
        <div style={{ fontFamily: mono, fontSize: 14, letterSpacing: "0.12em", color: C.boneFaint }}>ASK · TOKEN_TOTAL_SUPPLY_VERIFY</div>
        <div style={{ marginTop: 8, fontSize: 24, letterSpacing: "-0.01em" }}>USDC total supply on Ethereum?</div>
      </div>
      {nodes.map((n, i) => {
        const p = easeIn(f, tNet + i * 4, 18);
        const win = i === 0;
        const hl = win ? easeIn(f, tTop - 2, 14) : 0;
        return (
          <div key={i} style={{ position: "absolute", left: n.x, top: n.y - 30, width: 360, height: 60, display: "flex", alignItems: "center", gap: 14, padding: "0 18px", borderRadius: 6, opacity: p * (win ? 1 : 1 - 0.45 * easeIn(f, tTop, 14)), transform: `translateX(${(1 - p) * 40}px) scale(${1 + 0.04 * hl})`, background: win ? `rgba(202,165,61,${0.08 + 0.14 * hl})` : C.ink2, boxShadow: `0 0 0 ${win ? 1 + hl : 1}px ${win ? C.gold : "rgba(236,229,214,0.12)"}` }}>
            <span style={{ fontFamily: mono, fontSize: 15, color: win ? C.goldSoft : C.boneFaint, width: 30 }}>#{i + 1}</span>
            <span style={{ fontSize: 22, color: C.bone }}>{n.m}</span>
          </div>
        );
      })}
      {/* the answer, with its price and receipt */}
      <div style={{ position: "absolute", left: 1420, top: 360, width: 420, padding: "22px 24px", borderRadius: 6, background: "#f6f1e5", color: C.paperInk, opacity: easeIn(f, tCent - 8), transform: `translateY(${(1 - easeIn(f, tCent - 8)) * 30}px)`, boxShadow: "0 30px 70px rgba(0,0,0,0.5)" }}>
        <div style={{ fontFamily: mono, fontSize: 13, letterSpacing: "0.12em", color: C.paperDim }}>ANSWER · {buy.minerName.split(" —")[0].toUpperCase()} · RANK {buy.servedRank}</div>
        <div style={{ marginTop: 8, fontSize: 34, letterSpacing: "-0.03em" }}>{Number(buy.fields.total_supply).toLocaleString("en-US", { maximumFractionDigits: 0 })}</div>
        <div style={{ marginTop: 12, borderTop: "1px dashed rgba(28,26,22,0.25)", paddingTop: 12, fontFamily: mono, fontSize: 15, lineHeight: 1.7, color: C.paperDim }}>
          <div style={{ opacity: easeIn(f, tCent) }}>price <b style={{ color: C.paperInk }}>${buy.costUsd.toFixed(2)}</b> · paid from escrow</div>
          <div style={{ opacity: easeIn(f, tRcpt - 4) }}>receipt <b style={{ color: C.paperInk }}>{buy.receipt.hash.slice(0, 12)}…{buy.receipt.hash.slice(-6)}</b></div>
          <div style={{ opacity: easeIn(f, tRcpt + 4) }}>signal {buy.signalHash.slice(0, 12)}…{buy.signalHash.slice(-6)}</div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 1420, top: 700, width: 420, opacity: easeIn(f, tEval - 6), transform: `translateY(${(1 - easeIn(f, tEval - 6)) * 24}px)` }}>
        <div style={{ fontFamily: mono, fontSize: 14, letterSpacing: "0.12em", color: C.goldSoft }}>EVALUATORS JUDGE EVERY ANSWER</div>
        <div style={{ marginTop: 10, fontSize: 30, letterSpacing: "-0.03em", lineHeight: 1.15 }}>Better answers rank higher. <Ser>Ranks are earned.</Ser></div>
        <div style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 12, opacity: easeIn(f, tRanks) }}>
          <Logo src="logos/anjoman-mark.svg" h={36} />
          <span style={{ fontFamily: mono, fontSize: 15, color: C.boneFaint }}>scores and receipts public on Anjoman</span>
        </div>
      </div>
    </Fill>
  );
};
