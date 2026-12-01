import React from "react";
import { Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import memos from "../../data/memos.json";
import { clamp } from "../ui/motion";
import { K, Line, Meta, Pill, Shot, ease, springAt } from "../ui/v2";
import { useCue } from "./common";

const buy = (memos as any)["4SpzhW8i"].memo.purchases[0];
const MINERS = ["LiveCert", "TxLens", "NVD Keyword Review", "VerifyWire", "OpenSanctions US OFAC", "Praman Desk"];

/** Telegraph: an open network of ranked specialist miners; the top one answers, with a price and a receipt. */
export const Telegraph: React.FC = () => {
  const { rel } = useCue("telegraph");
  const f = useCurrentFrame();
  const s2 = rel("Ask") - 8, s3 = rel("Evaluators") - 8;
  const tTop = rel("top");
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <Img src={staticFile("logos/telegraph.png")} style={{ position: "absolute", left: 960 - 60, top: 300, width: 120, opacity: ease(f, 4, 16), transform: `scale(${0.8 + 0.2 * springAt(f, 4)})` }} />
        <Line text="Telegraph fixes the source." at={rel("Telegraph")} every={6} mode="dark" y={470} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 600, display: "flex", justifyContent: "center", gap: 14, flexWrap: "wrap", width: 1300, marginLeft: 310 }}>
          {MINERS.map((m, i) => {
            const p = springAt(f, rel("network") + i * 4, 15, 150);
            return <div key={m} style={{ opacity: Math.min(1, p * 1.4), transform: `translateY(${(1 - p) * 16}px)` }}><Pill mode="dark">{m}</Pill></div>;
          })}
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 690, textAlign: "center", opacity: ease(f, rel("specialist")) }}><Meta mode="dark">specialist miners that answered Truvian's asks</Meta></div>
      </Shot>
      <Shot from={s2} to={s3} mode="light">
        <div style={{ position: "absolute", left: 200, top: 466, opacity: ease(f, s2 + 2) }}><Pill mode="light" style={{ fontSize: 22, padding: "12px 20px" }}>USDC supply on Ethereum?</Pill></div>
        <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0 }}>
          {MINERS.slice(0, 5).map((_, i) => {
            const y = 310 + i * 92, win = i === 0;
            const p = interpolate(f, [s2 + 8 + i * 3, s2 + 26 + i * 3], [0, 1], { ...clamp });
            return <path key={i} d={`M 640 492 C 760 492, 760 ${y + 30}, 860 ${y + 30}`} stroke={win && f >= tTop ? K.inkDark : "#d4d1c9"} strokeWidth={win && f >= tTop ? 2.5 : 1.5} fill="none" strokeDasharray="600" strokeDashoffset={600 * (1 - p)} />;
          })}
        </svg>
        {MINERS.slice(0, 5).map((m, i) => {
          const win = i === 0;
          const on = win && f >= tTop;
          const p = springAt(f, s2 + 10 + i * 3, 16, 160);
          return (
            <div key={m} style={{ position: "absolute", left: 870, top: 310 + i * 92, width: 420, height: 60, borderRadius: 14, display: "flex", alignItems: "center", gap: 16, padding: "0 20px", background: on ? K.inkDark : "#ffffff", color: on ? K.ink : K.inkDark, boxShadow: "0 0 0 1px #e3e0d8", opacity: Math.min(1, p * 1.4) * (win || f < tTop ? 1 : 0.45), transform: `translateX(${(1 - p) * 30}px)` }}>
              <span style={{ fontFamily: "monospace", fontSize: 16, opacity: 0.6 }}>#{i + 1}</span><span style={{ fontSize: 22 }}>{m}</span>
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 1350, top: 300, width: 400, borderRadius: 18, background: "#ffffff", boxShadow: "0 0 0 1px #e3e0d8, 0 30px 60px rgba(0,0,0,0.06)", padding: "22px 24px", opacity: ease(f, rel("answers,") - 4), transform: `translateY(${(1 - ease(f, rel("answers,") - 4)) * 20}px)` }}>
          <Meta mode="light">answer · rank {buy.servedRank}</Meta>
          <div style={{ fontSize: 34, letterSpacing: "-0.02em", marginTop: 6 }}>{Math.round(buy.fields.total_supply).toLocaleString("en-US")}</div>
          <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
            <span style={{ opacity: ease(f, rel("cent,") - 4) }}><Pill mode="light" gold>${buy.costUsd.toFixed(2)}</Pill></span>
            <span style={{ opacity: ease(f, rel("receipt.") - 4) }}><Pill mode="light">receipt {buy.receipt.hash.slice(0, 8)}…{buy.receipt.hash.slice(-4)}</Pill></span>
          </div>
        </div>
        <Line text="The top ranked miner answers." at={rel("top") - 6} every={4} mode="light" y={150} size={46} />
      </Shot>
      <Shot from={s3} mode="dark">
        <Line text="Evaluators judge every answer." at={rel("Evaluators")} every={5} mode="dark" y={230} />
        {[["Answer A", "44,817,776,470", true], ["Answer B", "no figure", false]].map(([k, v, good], i) => {
          const p = springAt(f, s3 + 10 + i * 6, 16, 150);
          const judged = f >= rel("answers,", 1);
          return (
            <div key={k as string} style={{ position: "absolute", left: 560 + i * 420, top: 420, width: 380, borderRadius: 18, background: K.panel, boxShadow: `0 0 0 ${judged && good ? 2 : 1}px ${judged && good ? K.ink : K.panelLine}`, padding: "22px 24px", opacity: Math.min(1, p * 1.4) * (judged && !good ? 0.4 : 1), transform: `translateY(${(1 - p) * 20}px)` }}>
              <Meta mode="dark">{k}</Meta>
              <div style={{ fontSize: 30, marginTop: 8 }}>{v}</div>
              {judged && good ? <div style={{ position: "absolute", right: 20, top: 20 }}><Pill mode="dark" gold>better</Pill></div> : null}
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 0, right: 0, top: 600, textAlign: "center", opacity: ease(f, s3 + 20) }}><Meta mode="dark">how a pair is judged · illustration</Meta></div>
        <Line text="So the ranks are earned." at={rel("so")} every={5} mode="dark" y={660} size={46} />
      </Shot>
    </>
  );
};
