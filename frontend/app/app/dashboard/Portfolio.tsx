import { money } from "../shared";
import { Donut, type Part } from "./viz";

export const signed = (n: number, d = 2) => `${n >= 0 ? "+" : "−"}${money(Math.abs(n), d)}`;

/** The headline: total value, how it splits, and the three numbers that move it. */
export function Portfolio(props: { wallet: number; inPositions: number; lp: number; pnl: number; margin: number; count: number; nearest: { name: string; away: number; liq: string } | null }) {
  const total = props.wallet + props.inPositions + props.lp;
  const parts: Part[] = [
    { label: "In wallet", value: props.wallet, color: "var(--c-wallet)" },
    { label: "In trades", value: props.inPositions, color: "var(--c-trades)", ink: "dark" },
    { label: "In the pool", value: props.lp, color: "var(--c-pool)" },
  ];
  return (
    <section className="card portfolio" aria-label="Portfolio">
      <div className="portfolio-main">
        <span className="eyebrow">Portfolio value</span>
        <div className="hero-figure">
          {money(total)}
          <span className="u">tUSD</span>
        </div>
        <div className="alloc">
          <Donut parts={parts} name="Where your tUSD is" format={(n) => `${money(n)} tUSD`} center={total > 0 ? `${Math.round((props.wallet / total) * 100)}%` : "n/a"} caption="in your wallet" />
          <ul className="alloc-legend">
            {parts.map((p) => (
              <li key={p.label}>
                <span className="sw" style={{ background: p.color }} />
                <span className="alloc-name">{p.label}</span>
                <strong>{money(p.value)}</strong>
                <span className="alloc-pct">{total > 0 ? `${Math.round((p.value / total) * 100)}%` : "0%"}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <dl className="portfolio-stats">
        <div>
          <dt>Unrealised PnL</dt>
          <dd className={props.pnl >= 0 ? "up" : "down"}>{signed(props.pnl)}</dd>
          <dd className="sub">{props.margin > 0 ? `${signed((props.pnl / props.margin) * 100, 1)}% on ${money(props.margin)} margin` : "No open trades"}</dd>
        </div>
        <div>
          <dt>Open trades</dt>
          <dd>{props.count}</dd>
          <dd className="sub">{props.count ? `${money(props.margin)} tUSD at work` : "Nothing at risk"}</dd>
        </div>
        <div>
          <dt>Closest to liquidation</dt>
          <dd>{props.nearest ? `${Math.round(props.nearest.away * 100)}% away` : "n/a"}</dd>
          <dd className="sub">{props.nearest ? `${props.nearest.name} liquidates at ${props.nearest.liq}` : "No open trades"}</dd>
        </div>
      </dl>
    </section>
  );
}
