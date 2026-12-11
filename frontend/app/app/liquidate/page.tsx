"use client";

import "../dashboard/dashboard.css";
import "./liquidate.css";

import { useMemo } from "react";

import { artOf } from "@/lib/markets";

import { safety } from "../dashboard/Positions";
import { Meter } from "../dashboard/viz";
import { useApp } from "../provider";
import { money } from "../shared";

const KEEPER = "just -f off-chain/Justfile keeper 30";

/** The liquidator's view: every open trade, closest to liquidation first, with the fee it pays. */
export default function Liquidate() {
  const { state, wallet, locked, notice, loadError, run, confirming } = useApp();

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
      {notice && (
        <p className={`notice ${notice.kind}`} role="status">
          {confirming && <span className="spinner" aria-hidden />}
          {notice.text}
        </p>
      )}

      <section className="card liq-hero">
        <div className="liq-hero-art" aria-hidden />
        <div className="liq-hero-body">
          <span className="eyebrow">Liquidator</span>
          <h1>Keep the pool safe, earn the liquidation fee</h1>
          <ol className="steps">
            <li><strong>Watch</strong> open trades below. Each bar shows how much margin is left before liquidation.</li>
            <li><strong>Liquidate</strong> a trade once its equity falls to its maintenance margin. Anyone can, no permission needed.</li>
            <li><strong>Earn</strong> the market&apos;s liquidation fee (a share of the trade size). The trader keeps what is left; the pool is made whole.</li>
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

      <section className="card keeper" aria-label="Keeper bot">
        <div>
          <h2>Run it as a bot</h2>
          <p className="muted">The keeper in this repo scans every trade on an interval and liquidates the ones that qualify, signing with the wallet in <code>off-chain/.env.local</code>. Prefer an AI agent? Give it the <a className="link" href="https://github.com/yeheskieltame/praetor/tree/main/mcp" target="_blank" rel="noreferrer">liquidator MCP server</a>: it watches and liquidates around the clock, signing with your own wallet.</p>
        </div>
        <pre><code>{KEEPER}</code></pre>
      </section>
    </div>
  );
}
