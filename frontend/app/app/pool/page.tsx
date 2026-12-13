"use client";

import "../dashboard/dashboard.css";
import "./pool.css";

import { useMemo } from "react";

import { Liquidity } from "../dashboard/Liquidity";
import { useApp } from "../provider";
import { tusd } from "../shared";
import { Exposure } from "./Exposure";
import { FlowStory } from "./FlowStory";

/** The pool: how the money moves between the roles, what it holds now, and your stake in it. */
export default function PoolPage() {
  const { state, locked, loadError, run } = useApp();
  const view = useMemo(() => {
    if (!state) return null;
    const poolValue = tusd(state.pool.stable) + tusd(state.pool.reserved);
    const shares = tusd(state.pool.shares);
    const sharePrice = shares > 0 ? poolValue / shares : 1;
    const lpShares = state.wallet ? tusd(state.wallet.shares) : 0;
    return { poolValue, sharePrice, lpShares, lpValue: lpShares * sharePrice, reserved: tusd(state.pool.reserved) };
  }, [state]);

  return (
    <div className="dash pool-page">
      {loadError && <p className="notice error">Could not load the pool: {loadError}</p>}
      <FlowStory />
      {view && state && (
        <>
          <Exposure poolValue={view.poolValue} reserved={view.reserved} oi={state.pool.oi} markets={state.markets} />
          <Liquidity shares={view.lpShares} value={view.lpValue} poolValue={view.poolValue} sharePrice={view.sharePrice} wallet={state.wallet} pool={state.pool} locked={locked} run={run} />
        </>
      )}
    </div>
  );
}
