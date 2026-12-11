import Link from "next/link";

import { type Market as MarketT, money, type OpenInterest, type Position, tusd } from "../shared";
import { safety } from "./Positions";
import { Meter, SplitBar } from "./viz";

/** Everyone on Praetor: the pool, long vs short per market, and a pointer to liquidations. */
export function Market(props: { poolValue: number; reserved: number; sharePrice: number; oi: OpenInterest[]; positions: Position[]; markets: MarketT[]; oracle: string; feeShareBps: number }) {
  const utilisation = props.poolValue > 0 ? props.reserved / props.poolValue : 0;
  const rows = props.oi
    .map((o) => ({ feedId: o.feedId, long: tusd(o.long), short: tusd(o.short), info: props.markets.find((m) => m.feedId === o.feedId)?.info }))
    .filter((o) => o.long + o.short > 0)
    .sort((a, b) => b.long + b.short - (a.long + a.short));
  const atRisk = props.positions.filter((p) => safety(p, props.markets).liquidatable);

  return (
    <section className="card market-card" aria-label="Market">
      <div className="section-head">
        <h2>Market</h2>
        <span className="muted small">Everyone trading on Praetor</span>
      </div>
      <dl className="market-stats">
        <div><dt>Pool value</dt><dd>{money(props.poolValue)} <span className="u">tUSD</span></dd></div>
        <div>
          <dt>Backing open trades</dt>
          <dd>{(utilisation * 100).toFixed(1)}%</dd>
          <Meter value={utilisation} tone={utilisation > 0.8 ? "risk" : utilisation > 0.6 ? "warn" : "ok"} name="Share of the pool reserved for open trades" />
        </div>
        <div><dt>PLP price</dt><dd>{money(props.sharePrice, 4)} <span className="u">tUSD</span></dd></div>
        <div><dt>Open trades</dt><dd>{props.positions.length}</dd></div>
      </dl>

      <div className="sentiment">
        <div className="sentiment-head">
          <h3>Long vs short</h3>
          <ul className="legend inline">
            <li><span className="sw" style={{ background: "var(--up)" }} />Long</li>
            <li><span className="sw" style={{ background: "var(--down)" }} />Short</li>
          </ul>
        </div>
        {rows.length === 0 ? (
          <p className="empty">No open trades yet.</p>
        ) : (
          <ul className="sentiment-list">
            {rows.map((r) => (
              <li key={r.feedId}>
                <span className="cell-market">{r.info && <img className="ico" src={r.info.icon} alt="" width={22} height={22} />}{r.info?.name ?? r.feedId}</span>
                <SplitBar
                  name={`${r.info?.name ?? r.feedId} open interest`}
                  format={(n) => `${money(n)} tUSD`}
                  parts={[
                    { label: "Long", value: r.long, color: "var(--up)" },
                    { label: "Short", value: r.short, color: "var(--down)" },
                  ]}
                />
                <span className="num">{money(r.long + r.short)} <span className="u">tUSD</span></span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="liq-queue">
        <div className="section-head liq-link">
          <h3>Liquidations</h3>
          <Link className="link" href="/app/liquidate">{atRisk.length ? `${atRisk.length} ready, earn the fee →` : "Become a liquidator →"}</Link>
        </div>
        <p className="muted small">{atRisk.length ? "Some trades have dropped below their maintenance margin." : "Nothing to liquidate right now. Every open trade still has enough margin."} Prices: {props.oracle === "pyth" ? "Pyth Lazer" : "signed fallback oracle"} · protocol fee share {(props.feeShareBps / 100).toFixed(0)}%.</p>
      </div>
    </section>
  );
}
