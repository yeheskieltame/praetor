import { artOf } from "@/lib/markets";

import { type Market, money, type OpenInterest, tusd } from "../shared";
import { Donut } from "../dashboard/viz";

/**
 * What the pool is betting on right now. The pool always holds the other side of
 * the traders: traders net long cocoa means the pool is short cocoa.
 */
export function Exposure(props: { poolValue: number; reserved: number; oi: OpenInterest[]; markets: Market[] }) {
  const free = Math.max(0, props.poolValue - props.reserved);
  const share = props.poolValue > 0 ? props.reserved / props.poolValue : 0;
  const rows = props.oi
    .map((o) => {
      const m = props.markets.find((x) => x.feedId === o.feedId);
      const long = tusd(o.long), short = tusd(o.short);
      return { feedId: o.feedId, info: m?.info ?? null, long, short, net: long - short };
    })
    .filter((r) => r.long + r.short > 0)
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));

  return (
    <section className="card exposure-card" aria-label="What the pool is holding">
      <div className="exp-top">
        <Donut
          name="Pool split"
          format={(n) => `${money(n)} tUSD`}
          center={`${(share * 100).toFixed(1)}%`}
          caption="set aside"
          parts={[
            { label: "Free to back new trades", value: free, color: "var(--c-pool)" },
            { label: "Set aside for open trades", value: props.reserved, color: "var(--c-trades)", ink: "dark" },
          ]}
        />
        <div>
          <h2>What the pool is holding</h2>
          <p className="exp-lead">
            The most the pool can lose right now is <strong>{money(props.reserved)} tUSD</strong>: the max payout of every open trade, set aside the moment it opened. The other{" "}
            <strong>{money(free)} tUSD</strong> backs new trades.
          </p>
        </div>
      </div>

      <h3 className="exp-sub">The pool&apos;s side of each market</h3>
      {rows.length === 0 ? (
        <p className="muted">No open trades, so the pool isn&apos;t betting on anything yet.</p>
      ) : (
        <ul className="exp-grid">
          {rows.map((r) => {
            const name = r.info?.name ?? `Market ${r.feedId}`;
            const poolSide = r.net > 0 ? "short" : r.net < 0 ? "long" : "flat";
            const move = Math.abs(r.net) * 0.1;
            return (
              <li key={r.feedId} className={`exp-tile ${poolSide}`}>
                <span className="exp-art" style={{ backgroundImage: r.info ? `url(${artOf(r.info)})` : undefined }}>
                  {r.info && <img src={r.info.icon} alt="" width={26} height={26} />}
                </span>
                <div className="exp-body">
                  <strong>{name}</strong>
                  <span className="exp-side">
                    {poolSide === "flat" ? "Pool is balanced" : `Pool is ${poolSide} ${money(Math.abs(r.net))} tUSD`}
                  </span>
                  <span className="exp-why">
                    {poolSide === "flat"
                      ? "Longs and shorts cancel out, so the pool only collects fees."
                      : `If ${name.toLowerCase()} ${poolSide === "short" ? "rises" : "falls"} 10%, the pool pays about ${money(move)}. If it ${poolSide === "short" ? "falls" : "rises"} 10%, the pool earns about ${money(move)}.`}
                  </span>
                  <span className="exp-mix">
                    {r.long > 0 && <span className="lng" style={{ flexGrow: r.long }}>Traders long {money(r.long, 0)}</span>}
                    {r.short > 0 && <span className="sht" style={{ flexGrow: r.short }}>Traders short {money(r.short, 0)}</span>}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
