import React from "react";
import { useCurrentFrame } from "remotion";
import { Flap, K, Line, Meta, Shot, Tile, ease } from "../ui/v2";
import { OC, day, evm, short, utc, useCue } from "./common";

const st = OC.truvian.stats;

/** Live counters and one settled record per chain, read back from the chains. */
export const Proof: React.FC = () => {
  const { rel } = useCue("proof");
  const f = useCurrentFrame();
  const s2 = rel("and", 1) - 6;
  const acp = evm("acp83057"), mon = evm("monad_diligence"), sol = OC.solana["solana_release"];
  const rows = [
    { at: rel("Base,"), logo: "logos/base.png", net: "Base mainnet", what: "ACP job 83057, provider paid", h: short(acp.hash), t: acp.timestampISO },
    { at: rel("Monad"), logo: "logos/monad.svg", net: "Monad testnet", what: "due diligence sold, $0.10", h: short(mon.hash), t: mon.timestampISO },
    { at: rel("Solana."), logo: "logos/solana.svg", net: "Solana devnet", what: "settlement released, finalized", h: short(sol.signature, 10, 8), t: sol.timestampISO },
  ];
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <Line text="All of it is live." at={rel("All")} every={5} mode="dark" y={230} size={52} />
        <Flap value={String(st.telegraphRequests)} at={rel("Over") - 4} mode="dark" size={150} x="center" y={380} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 600, textAlign: "center", opacity: ease(f, rel("requests,") - 6) }}>
          <div style={{ fontSize: 40, letterSpacing: "-0.02em" }}>paid Telegraph requests</div>
          <div style={{ marginTop: 10 }}><Meta mode="dark">${st.telegraphLedger.spentUsd.toFixed(2)} test USDC to miners · node ledger · read {day(st.readAt)} {utc(st.readAt)}</Meta></div>
        </div>
      </Shot>
      <Shot from={s2} mode="light">
        <Line text="Settled on Base, Monad and Solana." at={rel("jobs") - 4} every={4} mode="light" y={180} size={52} />
        <div style={{ position: "absolute", left: 260, top: 340, width: 1400 }}>
          {rows.map((r, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 28, padding: "26px 0", borderTop: "1px solid #e3e0d8", opacity: ease(f, r.at - 8), transform: `translateY(${(1 - ease(f, r.at - 8)) * 14}px)` }}>
              <Tile src={r.logo} size={72} mode="light" />
              <div style={{ width: 280, fontSize: 32, letterSpacing: "-0.02em" }}>{r.net}</div>
              <div style={{ flex: 1, fontSize: 24, color: K.grayDark }}>{r.what}</div>
              <div style={{ fontFamily: "monospace", fontSize: 20 }}>{r.h}</div>
              <Meta mode="light" style={{ width: 220, textAlign: "right" }}>{day(r.t)} · {utc(r.t)}</Meta>
            </div>
          ))}
        </div>
      </Shot>
    </>
  );
};
