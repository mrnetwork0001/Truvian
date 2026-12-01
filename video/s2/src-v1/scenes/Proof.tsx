import React from "react";
import { C, mono } from "../theme";
import { Count } from "../ui/Count";
import { Fill, GridBg, In, Kicker, Logo, OC, Ser, day, easeIn, evm, short, utc, useCue } from "./common";

const st = OC.truvian.stats;

/** Dark: live counters and one settled record per chain, read back from the chains. */
export const Proof: React.FC = () => {
  const { f, rel } = useCue("proof");
  const acp = evm("acp83057"), mon = evm("monad_diligence"), sol = OC.solana["solana_release"];
  const rows = [
    { at: rel("Base,"), logo: "logos/base.png", net: "Base mainnet", what: "ACP job 83057 completed, provider paid", h: short(acp.hash), t: acp.timestampISO },
    { at: rel("Monad"), logo: "logos/monad.svg", net: "Monad testnet", what: "due diligence sold for $0.10 USDC", h: short(mon.hash), t: mon.timestampISO },
    { at: rel("Solana."), logo: "logos/solana.svg", net: "Solana devnet", what: "settlement released, 1 test token, finalized", h: short(sol.signature, 10, 8), t: sol.timestampISO },
  ];
  return (
    <Fill bg={C.bg}>
      <GridBg opacity={0.6} />
      <div style={{ position: "absolute", left: 110, top: 100 }}><In at={0}><Kicker>Live from truvian.xyz/api/stats · read {day(st.readAt)} {utc(st.readAt)}</Kicker></In></div>
      <div style={{ position: "absolute", left: 110, top: 150, fontSize: 58, letterSpacing: "-0.04em" }}><In at={rel("All") - 4}>All of it is <Ser>live.</Ser></In></div>
      <div style={{ position: "absolute", left: 110, top: 280, display: "flex", gap: 90, opacity: easeIn(f, rel("Over") - 6) }}>
        <div>
          <div style={{ fontSize: 150, letterSpacing: "-0.06em", lineHeight: 1, color: C.goldSoft }}><Count to={st.telegraphRequests} at={rel("Over") - 4} dur={34} /></div>
          <div style={{ fontFamily: mono, fontSize: 17, letterSpacing: "0.12em", color: C.boneFaint, marginTop: 8 }}>PAID TELEGRAPH REQUESTS</div>
        </div>
        <div>
          <div style={{ fontSize: 150, letterSpacing: "-0.06em", lineHeight: 1 }}><Count to={st.telegraphLedger.spentUsd} at={rel("Over") + 4} dur={34} decimals={2} prefix="$" /></div>
          <div style={{ fontFamily: mono, fontSize: 17, letterSpacing: "0.12em", color: C.boneFaint, marginTop: 8 }}>PAID TO MINERS · TEST USDC · NODE LEDGER</div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 110, top: 560, width: 1700 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 26, padding: "18px 0", borderTop: `1px solid ${C.rule}`, opacity: easeIn(f, r.at - 6), transform: `translateX(${(1 - easeIn(f, r.at - 6)) * 40}px)` }}>
            <div style={{ width: 60, height: 60, borderRadius: 8, background: "#f6f2e9", display: "flex", alignItems: "center", justifyContent: "center" }}><Logo src={r.logo} h={34} /></div>
            <div style={{ width: 260, fontSize: 28, letterSpacing: "-0.02em" }}>{r.net}</div>
            <div style={{ flex: 1, fontSize: 26, color: C.boneDim }}>{r.what}</div>
            <div style={{ fontFamily: mono, fontSize: 19, color: C.goldSoft }}>{r.h}</div>
            <div style={{ fontFamily: mono, fontSize: 17, color: C.boneFaint, width: 230, textAlign: "right" }}>{day(r.t)} · {utc(r.t)}</div>
          </div>
        ))}
      </div>
    </Fill>
  );
};
