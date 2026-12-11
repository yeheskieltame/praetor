import { money } from "../shared";
import { type Part, SplitBar } from "./viz";

export const signed = (n: number, d = 2) => `${n >= 0 ? "+" : "−"}${money(Math.abs(n), d)}`;

/** The headline: total value, how it splits, and the three numbers that move it. */
export function Portfolio(props: { wallet: number; inPositions: number; lp: number; pnl: number; margin: number; count: number; ada: number }) {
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
        <SplitBar parts={parts} name="Where your tUSD is" format={(n) => `${money(n)} tUSD`} />
        <ul className="legend">
          {parts.map((p) => (
            <li key={p.label}>
              <span className="sw" style={{ background: p.color }} />
              <span>{p.label}</span>
              <strong>{money(p.value)}</strong>
            </li>
          ))}
        </ul>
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
          <dt>Network fees</dt>
          <dd>{money(props.ada, 1)} <span className="u">tADA</span></dd>
          <dd className="sub">Pays Cardano transaction fees</dd>
        </div>
      </dl>
    </section>
  );
}
