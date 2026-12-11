"use client";

import "../dashboard/dashboard.css";
import "./liquidate.css";

import { useEffect, useMemo, useState } from "react";

import { artOf } from "@/lib/markets";

import { safety } from "../dashboard/Positions";
import { Meter } from "../dashboard/viz";
import { useApp } from "../provider";
import { money } from "../shared";

const KEEPER = "just -f off-chain/Justfile keeper 30";

/** The liquidator's view: every open trade, closest to liquidation first, with the fee it pays. */
export default function Liquidate() {
  const { state, wallet, locked, loadError, run } = useApp();
  const [origin, setOrigin] = useState("https://praetor-fi.vercel.app");
  const [copied, setCopied] = useState(false);
  useEffect(() => setOrigin(location.origin), []);
  const mcpUrl = `${origin}/mcp?payout=${state?.wallet?.address ?? "addr_test1..."}`;
  const copy = () => {
    navigator.clipboard?.writeText(mcpUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const rows = useMemo(() => {
    if (!state) return [];
    return state.positions
      .map((p) => {
        const s = safety(p, state.markets);
        const fee = (s.notional * (s.market?.liqFeeBps ?? 0)) / 10_000;
        const equity = Math.max(0, s.margin + (s.pnl ?? 0));
        return { p, s, reward: Math.min(fee, equity), mine: p.owner === state.wallet?.owner };
      })
      .sort((a, b) => a.s.health - b.s.health);
  }, [state]);
  const ready = rows.filter((r) => r.s.liquidatable);

  return (
    <div className="dash">
      {loadError && <p className="notice error">Could not load the market: {loadError}</p>}

      <section className="card liq-hero">
        <div className="liq-hero-art" aria-hidden />
        <div className="liq-hero-body">
          <h1>Keep the pool safe and get paid for it</h1>
          <ol className="steps">
            <li><strong>Watch</strong> the trades below. Each bar shows how much margin a trade has left.</li>
            <li><strong>Liquidate</strong> a trade once its equity drops to its maintenance margin. Anyone can do it.</li>
            <li><strong>Earn</strong> the liquidation fee, a small share of the trade size. The trader gets back whatever is left and the pool is made whole.</li>
          </ol>
          <dl className="liq-stats">
            <div><dt>Open trades</dt><dd>{rows.length}</dd></div>
            <div><dt>Ready now</dt><dd>{ready.length}</dd></div>
            <div><dt>Fees on offer</dt><dd>{money(ready.reduce((a, r) => a + r.reward, 0))} <span className="u">tUSD</span></dd></div>
          </dl>
        </div>
      </section>

      <section className="card" aria-label="Open trades">
        <div className="section-head">
          <h2>Open trades, closest to liquidation first</h2>
          {!wallet && <span className="muted small">Connect a wallet to liquidate</span>}
        </div>
        {rows.length === 0 ? (
          <p className="empty">No open trades right now.</p>
        ) : (
          <ul className="pos-list liq-list">
            {rows.map(({ p, s, reward, mine }) => {
              const info = s.market?.info;
              const d = info?.digits ?? 2;
              return (
                <li key={p.ref} className={s.liquidatable ? "ready" : undefined}>
                  <div className="pos-id">
                    <span className="pos-thumb" style={{ backgroundImage: info ? `url(${artOf(info)})` : undefined }}>
                      {info && <img src={info.icon} alt="" width={22} height={22} />}
                    </span>
                    <div>
                      <strong>{info?.name ?? p.feedId}{mine && <span className="mine"> · yours</span>}</strong>
                      <span className="pos-meta">
                        <span className={`badge ${p.side}`}>{p.side === "long" ? "Long" : "Short"}</span>
                        {money(s.notional)} tUSD
                      </span>
                    </div>
                  </div>
                  <div className="pos-safety">
                    <span className="k">
                      <span className={`tone-dot ${s.liquidatable ? "risk" : s.tone}`} aria-hidden />
                      {s.liquidatable ? "Ready to liquidate" : `${(s.health * 100).toFixed(0)}% margin left`}
                      <span className="muted"> · liquidates at {money(s.liq, d)}{s.away !== null && !s.liquidatable && ` (${(s.away * 100).toFixed(0)}% away)`}</span>
                    </span>
                    <Meter value={s.health} tone={s.liquidatable ? "risk" : s.tone} name={`${info?.name ?? "Trade"} margin left before liquidation`} />
                  </div>
                  <div className="pos-pnl">
                    <span className="k">{s.liquidatable ? "Your fee" : "Fee if liquidated"}</span>
                    <strong>{money(reward)} tUSD</strong>
                  </div>
                  <button className="btn primary sm" disabled={locked || !wallet || !s.liquidatable} onClick={() => run("Liquidation", { action: "liquidate", ref: p.ref })}>
                    Liquidate
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card keeper" aria-label="Liquidate with an AI agent">
        <div>
          <h2>Let an AI agent do it</h2>
          <p className="muted">
            Add this server to Claude, Cursor or any MCP agent and ask it to run as a Praetor liquidator. It learns how Praetor works, watches every trade around the clock and liquidates what qualifies. Praetor pays the network fee; the fee you earn lands in {state?.wallet ? "your connected wallet" : "the address after payout= (connect a wallet to fill it in)"}.
          </p>
          <p className="muted small">Rather run a plain bot? <code>{KEEPER}</code></p>
        </div>
        <div className="mcp-url">
          <code>{mcpUrl}</code>
          <button className="btn primary sm" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        </div>
      </section>
    </div>
  );
}
