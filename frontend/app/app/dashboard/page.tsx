"use client";

import "./dashboard.css";

import { useMemo } from "react";

import { useApp } from "../provider";
import { positionPnl, tusd } from "../shared";
import { Activity } from "./Activity";
import { Liquidity } from "./Liquidity";
import { Market } from "./Market";
import { Portfolio } from "./Portfolio";
import { Positions, safety } from "./Positions";
import { money } from "../shared";

// Order: your money → your trades and liquidity → the market → the log.
export default function Dashboard() {
  const { state, wallet, locked, loadError, run } = useApp();
  const markets = useMemo(() => state?.markets ?? [], [state]);

  const view = useMemo(() => {
    if (!state) return null;
    const poolValue = tusd(state.pool.stable) + tusd(state.pool.reserved);
    const shares = tusd(state.pool.shares);
    const sharePrice = shares > 0 ? poolValue / shares : 1;
    const mine = state.wallet ? state.positions.filter((p) => p.owner === state.wallet!.owner) : [];
    const rows = mine.map((p) => positionPnl(p, markets));
    const margin = rows.reduce((a, r) => a + r.margin, 0);
    const pnl = rows.reduce((a, r) => a + (r.pnl ?? 0), 0);
    const lpShares = state.wallet ? tusd(state.wallet.shares) : 0;
    // the open trade whose price is nearest its liquidation price
    const risks = mine.map((p) => ({ p, r: safety(p, markets) })).filter(({ r }) => r.away !== null);
    const near = risks.sort((a, b) => a.r.away! - b.r.away!)[0];
    const nearest = near ? { name: `${near.r.market?.info?.name ?? "Trade"} ${near.p.side}`, away: near.r.away!, liq: money(near.r.liq, near.r.market?.info?.digits ?? 2) } : null;
    return { poolValue, sharePrice, mine, margin, pnl, lpShares, lpValue: lpShares * sharePrice, nearest };
  }, [state, markets]);

  return (
    <>
      {loadError && <p className="notice error">Could not load the market: {loadError}</p>}

      <div className="dash">
        {!wallet && (
          <section className="card connect-cta">
            <h2>Your portfolio</h2>
            <p className="muted">Connect a Cardano wallet (preprod) to see your money, trades, liquidity and activity. The market is below.</p>
          </section>
        )}
        {wallet && !state?.wallet && (
          <section className="card connect-cta">
            <p className="muted">Loading your portfolio…</p>
          </section>
        )}

        {wallet && view && state?.wallet && (
          <>
            <Portfolio
              wallet={tusd(state.wallet.stable)}
              inPositions={Math.max(0, view.margin + view.pnl)}
              lp={view.lpValue}
              pnl={view.pnl}
              margin={view.margin}
              count={view.mine.length}
              nearest={view.nearest}
            />
            <Positions positions={view.mine} markets={markets} locked={locked} onClose={(ref) => run("Close", { action: "close", ref })} />
            <Liquidity shares={view.lpShares} value={view.lpValue} poolValue={view.poolValue} sharePrice={view.sharePrice} wallet={state.wallet} pool={state.pool} locked={locked} run={run} />
          </>
        )}

        {state && view && (
          <Market
            poolValue={view.poolValue}
            reserved={tusd(state.pool.reserved)}
            sharePrice={view.sharePrice}
            oi={state.pool.oi}
            positions={state.positions}
            markets={markets}
            oracle={state.oracle}
            feeShareBps={state.protocolFeeShareBps}
          />
        )}

        {wallet && <Activity address={wallet.address} />}
      </div>
    </>
  );
}
