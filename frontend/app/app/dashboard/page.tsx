"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useApp } from "../provider";
import { api, money, positionPnl, PositionsTable, tusd } from "../shared";

type Activity = { txHash: string; time: number; praetor: boolean; stable: number; ada: number };

const signed = (n: number, d = 2) => `${n >= 0 ? "+" : "−"}${money(Math.abs(n), d)}`;

export default function Dashboard() {
  const { state, wallet, locked, notice, loadError, run, confirming } = useApp();
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const [lpAmount, setLpAmount] = useState("");
  const [lpMode, setLpMode] = useState<"deposit" | "withdraw">("deposit");
  const markets = state?.markets ?? [];
  const address = wallet?.address;

  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    const load = () =>
      api<{ items: Activity[] }>(`/api/activity?address=${address}`)
        .then((r) => !cancelled && setActivity(r.items))
        .catch(() => !cancelled && setActivity([]));
    load();
    const t = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [address]);

  const view = useMemo(() => {
    if (!state) return null;
    const nav = tusd(state.pool.stable) + tusd(state.pool.reserved);
    const shares = tusd(state.pool.shares);
    const sharePrice = shares > 0 ? nav / shares : 1;
    const mine = state.wallet ? state.positions.filter((p) => p.owner === state.wallet!.owner) : [];
    const rows = mine.map((p) => ({ p, ...positionPnl(p, markets) }));
    const margin = rows.reduce((a, r) => a + r.margin, 0);
    const pnl = rows.reduce((a, r) => a + (r.pnl ?? 0), 0);
    const walletStable = state.wallet ? tusd(state.wallet.stable) : 0;
    const lpShares = state.wallet ? tusd(state.wallet.shares) : 0;
    const lpValue = lpShares * sharePrice;
    const total = walletStable + margin + pnl + lpValue;
    // Net exposure per market (long − short notional) across the user's positions.
    const exposure = new Map<number, { long: number; short: number }>();
    for (const r of rows) {
      const e = exposure.get(r.p.feedId) ?? { long: 0, short: 0 };
      e[r.p.side] += r.notional;
      exposure.set(r.p.feedId, e);
    }
    const oi = state.pool.oi
      .map((o) => ({ ...o, long: tusd(o.long), short: tusd(o.short), info: markets.find((m) => m.feedId === o.feedId)?.info }))
      .filter((o) => o.long + o.short > 0);
    return { nav, sharePrice, shares, mine, margin, pnl, walletStable, lpShares, lpValue, total, exposure, oi, utilisation: nav > 0 ? tusd(state.pool.reserved) / nav : 0 };
  }, [state, markets]);

  const parts = view
    ? [
        { label: "Wallet tUSD", value: view.walletStable, color: "#4da3ff" },
        { label: "In positions", value: Math.max(0, view.margin + view.pnl), color: "#12a37c" },
        { label: "Liquidity (PLP)", value: view.lpValue, color: "#14284b" },
      ]
    : [];
  const sum = parts.reduce((a, p) => a + p.value, 0);
  const maxExposure = view ? Math.max(1, ...[...view.exposure.values()].map((e) => Math.max(e.long, e.short))) : 1;
  const maxOi = view ? Math.max(1, ...view.oi.map((o) => Math.max(o.long, o.short))) : 1;

  return (
    <>
      {loadError && <p className="notice error">Could not load the market: {loadError}</p>}
      {notice && (
        <p className={`notice ${notice.kind}`} role="status">
          {confirming && <span className="spinner" aria-hidden />}
          {notice.text}
        </p>
      )}

      {!wallet && (
        <section className="card connect-cta">
          <h2>Your portfolio</h2>
          <p className="muted">Connect a Cardano wallet (preprod) to see your balances, positions, liquidity and activity. Protocol stats are below.</p>
        </section>
      )}

      {wallet && !state?.wallet && (
        <section className="card connect-cta">
          <p className="muted">Loading your portfolio…</p>
        </section>
      )}

      {wallet && view && state?.wallet && (
        <div className="dash">
          <section className="card dash-total" aria-label="Portfolio value">
            <span className="label-lg">Portfolio value</span>
            <div className="dash-big">
              {money(view.total)} <span className="unit">tUSD</span>
            </div>
            <div className={`dash-sub ${view.pnl >= 0 ? "up" : "down"}`}>{signed(view.pnl)} tUSD unrealised PnL</div>
            <div className="alloc" aria-hidden>
              {parts.map((p) => (
                <span key={p.label} style={{ width: `${sum > 0 ? (p.value / sum) * 100 : 0}%`, background: p.color }} />
              ))}
            </div>
            <ul className="legend">
              {parts.map((p) => (
                <li key={p.label}>
                  <span className="sw" style={{ background: p.color }} />
                  {p.label}
                  <strong>{money(p.value)}</strong>
                </li>
              ))}
            </ul>
          </section>

          <section className="card kpi"><span className="label-lg">Open positions</span><span className="kpi-v">{view.mine.length}</span><span className="muted small">{money(view.margin)} tUSD margin</span></section>
          <section className="card kpi"><span className="label-lg">Unrealised PnL</span><span className={`kpi-v ${view.pnl >= 0 ? "up" : "down"}`}>{signed(view.pnl)}</span><span className="muted small">{view.margin > 0 ? `${((view.pnl / view.margin) * 100).toFixed(1)}% on margin` : "no open positions"}</span></section>
          <section className="card kpi"><span className="label-lg">Wallet</span><span className="kpi-v">{money(tusd(state!.wallet?.lovelace ?? 0), 1)}</span><span className="muted small">tADA for fees</span></section>

          <section className="card dash-positions" aria-label="Your positions">
            <div className="card-head">
              <h2>Your positions</h2>
              <Link className="link" href="/app">Trade →</Link>
            </div>
            <PositionsTable positions={view.mine} markets={markets} locked={locked} mode="own" onAction={(ref) => run("Close", { action: "close", ref })} />
          </section>

          <section className="card dash-exposure" aria-label="Exposure">
            <h2>Exposure by market</h2>
            {view.exposure.size === 0 ? (
              <p className="empty">No exposure yet.</p>
            ) : (
              <ul className="bars">
                {[...view.exposure.entries()].map(([feed, e]) => {
                  const info = markets.find((m) => m.feedId === feed)?.info;
                  return (
                    <li key={feed}>
                      <span className="cell-market">{info && <img className="ico" src={info.icon} alt="" width={22} height={22} />}{info?.name ?? feed}</span>
                      <span className="bar"><span className="long" style={{ width: `${(e.long / maxExposure) * 100}%` }} /></span>
                      <span className="num up">{e.long ? money(e.long) : "—"}</span>
                      <span className="bar"><span className="short" style={{ width: `${(e.short / maxExposure) * 100}%` }} /></span>
                      <span className="num down">{e.short ? money(e.short) : "—"}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="muted small">Long / short notional in tUSD.</p>
          </section>

          <section className="card dash-lp" aria-label="Liquidity">
            <h2><img className="ico" src="/praetor-mark.png" alt="" width={22} height={22} />Liquidity</h2>
            <div className="pool-stats">
              <div><span className="stat">{money(view.lpShares)}</span><span className="label">PLP held</span></div>
              <div><span className="stat">{money(view.lpValue)}</span><span className="label">Value · tUSD</span></div>
              <div><span className="stat">{view.shares > 0 ? ((view.lpShares / view.shares) * 100).toFixed(2) : "0.00"}%</span><span className="label">Share of pool</span></div>
              <div><span className={`stat ${view.sharePrice >= 1 ? "up" : "down"}`}>{signed((view.sharePrice - 1) * 100)}%</span><span className="label">PLP since launch</span></div>
            </div>
            <div className="seg wide" role="group" aria-label="Pool action">
              <button aria-pressed={lpMode === "deposit"} onClick={() => setLpMode("deposit")}>Deposit</button>
              <button aria-pressed={lpMode === "withdraw"} onClick={() => setLpMode("withdraw")}>Withdraw</button>
            </div>
            <div className="field">
              <input inputMode="decimal" placeholder="0.00" value={lpAmount} onChange={(e) => setLpAmount(e.target.value)} aria-label={lpMode === "deposit" ? "tUSD to deposit" : "PLP to withdraw"} />
              <span className="unit">{lpMode === "deposit" ? "tUSD" : "PLP"}</span>
            </div>
            <button
              className="btn primary block"
              disabled={locked}
              onClick={() => (lpMode === "deposit" ? run("Deposit", { action: "deposit", amount: lpAmount }) : run("Withdrawal", { action: "withdraw", shares: lpAmount }))}
            >
              {lpMode === "deposit" ? "Deposit tUSD" : "Withdraw PLP"}
            </button>
            <p className="muted small">LPs are the counterparty to every trade: they earn fees and traders&apos; losses, and pay traders&apos; gains.</p>
          </section>

          <section className="card dash-activity" aria-label="Activity">
            <h2>Recent activity</h2>
            {activity === null ? (
              <p className="empty">Loading…</p>
            ) : activity.length === 0 ? (
              <p className="empty">No transactions yet.</p>
            ) : (
              <ul className="activity">
                {activity.map((a) => {
                  const shown = a.stable ? a.stable : a.ada;
                  const label = a.praetor ? "Praetor" : shown >= 0 ? "Received" : "Sent";
                  return (
                  <li key={a.txHash}>
                    <span className={`act-dot ${a.praetor ? "p" : ""}`} />
                    <span>
                      <strong>{label}</strong>
                      <span className="muted small"> · {new Date(a.time * 1000).toLocaleString()}</span>
                    </span>
                    <span className={`num ${shown >= 0 ? "up" : "down"}`}>{a.stable ? `${signed(a.stable)} tUSD` : `${signed(a.ada)} ADA`}</span>
                    <a className="link" href={`https://preprod.cardanoscan.io/transaction/${a.txHash}`} target="_blank" rel="noreferrer">View</a>
                  </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {view && (
        <section className="card protocol" aria-label="Protocol">
          <h2>Protocol</h2>
          <div className="pool-stats">
            <div><span className="stat">{money(view.nav)}</span><span className="label">Pool value · tUSD</span></div>
            <div><span className="stat">{(view.utilisation * 100).toFixed(1)}%</span><span className="label">Reserved for positions</span></div>
            <div><span className="stat">{money(view.sharePrice, 4)}</span><span className="label">tUSD per PLP</span></div>
            <div><span className="stat">{state!.positions.length}</span><span className="label">Open positions</span></div>
          </div>
          {view.oi.length > 0 && (
            <ul className="bars oi">
              {view.oi.map((o) => (
                <li key={o.feedId}>
                  <span className="cell-market">{o.info && <img className="ico" src={o.info.icon} alt="" width={22} height={22} />}{o.info?.name ?? o.feedId}</span>
                  <span className="bar"><span className="long" style={{ width: `${(o.long / maxOi) * 100}%` }} /></span>
                  <span className="num up">{money(o.long)}</span>
                  <span className="bar"><span className="short" style={{ width: `${(o.short / maxOi) * 100}%` }} /></span>
                  <span className="num down">{money(o.short)}</span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="sub">Open market</h3>
          <PositionsTable
            positions={state!.positions.filter((p) => p.owner !== state!.wallet?.owner)}
            markets={markets}
            locked={locked}
            mode="others"
            onAction={(ref) => run("Liquidation", { action: "liquidate", ref })}
          />
          <p className="muted small">Anyone can liquidate a position whose equity falls below its maintenance margin and keep the liquidation fee.</p>
          <p className="muted small">Open interest (long / short notional, tUSD). Oracle: {state!.oracle === "pyth" ? "Pyth Lazer" : "signed fallback"} · protocol fee share {(state!.protocolFeeShareBps / 100).toFixed(0)}%.</p>
        </section>
      )}
    </>
  );
}
