import Link from "next/link";

import { artOf } from "@/lib/markets";

import { type Market, money, type Position, positionPnl, session, WAIT_WHY, Why } from "../shared";
import { signed } from "./Portfolio";
import { Meter, type Tone } from "./viz";

/** Where a position gets liquidated, and how much of its cushion is left (0..1). */
export function safety(p: Position, markets: Market[]) {
  const r = positionPnl(p, markets);
  const maint = (r.notional * p.maintMarginBps) / 10_000;
  // price move, as a fraction of entry, that eats what is left of the margin after the borrow fee so far
  const room = (r.margin - r.borrow - maint) / r.notional;
  const liq = p.side === "long" ? r.entry * (1 - room) : r.entry * (1 + room);
  const health = r.pnl === null ? 1 : (r.margin + r.pnl - maint) / (r.margin - maint);
  const away = r.now === null ? null : Math.abs(liq - r.now) / r.now;
  const tone: Tone = health > 0.5 ? "ok" : health > 0.25 ? "warn" : "risk";
  return { ...r, liq, health: Math.max(0, Math.min(1, health)), away, tone };
}

const TONE_LABEL: Record<Tone, string> = { ok: "Healthy", warn: "Watch", risk: "At risk" };

export function Positions(props: { positions: Position[]; markets: Market[]; locked: boolean; onClose: (ref: string) => void }) {
  return (
    <section className="card positions-card" aria-label="Your positions">
      <div className="section-head">
        <h2>Your trades {props.positions.length > 0 && <span className="count">{props.positions.length}</span>}</h2>
        <Link className="link" href="/app">Open a trade →</Link>
      </div>
      {props.positions.length === 0 ? (
        <div className="empty-art">
          <span className="empty-thumb" style={{ backgroundImage: "url(/art/wheat.webp)" }} />
          <div>
            <strong>No open trades</strong>
            <p className="muted">Go long or short on coffee, wheat, gold and more from the Trade page.</p>
          </div>
        </div>
      ) : (
        <ul className="pos-list">
          {props.positions.map((p) => {
            const s = safety(p, props.markets);
            const info = s.market?.info;
            const d = info?.digits ?? 2;
            return (
              <li key={p.ref}>
                <div className="pos-id">
                  <span className="pos-thumb" style={{ backgroundImage: info ? `url(${artOf(info)})` : undefined }}>
                    {info && <img src={info.icon} alt="" width={22} height={22} />}
                  </span>
                  <div>
                    <strong>{info?.name ?? p.feedId}</strong>
                    <span className="pos-meta">
                      <span className={`badge ${p.side}`}>{p.side === "long" ? "Long" : "Short"}</span>
                      {(s.notional / s.margin).toFixed(0)}× · {money(s.notional)} tUSD
                    </span>
                  </div>
                </div>
                <div className="pos-price">
                  <span className="k" title={s.market && session(s.market) === "closed" ? "The exchange is closed. Closing now settles at the last close moved by the pool's skew, with the higher after-hours fee." : undefined}>
                    {s.market && session(s.market) === "closed" ? "Entry → last close" : "Entry → now"}
                  </span>
                  <span>{money(s.entry, d)} → <strong>{s.now === null ? "n/a" : money(s.now, d)}</strong></span>
                </div>
                <div className="pos-pnl">
                  <span className="k">Profit / loss</span>
                  <strong className={s.pnl !== null && s.pnl >= 0 ? "up" : "down"}>{s.pnl === null ? "n/a" : `${signed(s.pnl)} tUSD`}</strong>
                  <span className="muted small">incl. {money(s.borrow, 4)} borrow fee</span>
                </div>
                <div className="pos-safety">
                  <span className="k">
                    <span className={`tone-dot ${s.tone}`} aria-hidden />
                    {TONE_LABEL[s.tone]}
                    <span className="muted"> · liquidates at {money(s.liq, d)}{s.away !== null && ` (${(s.away * 100).toFixed(0)}% away)`}</span>
                  </span>
                  <Meter value={s.health} tone={s.tone} name={`${info?.name ?? "Position"} margin left before liquidation`} />
                </div>
                <Why why={props.locked ? WAIT_WHY : null}>
                  <button className="btn ghost sm" disabled={props.locked} onClick={() => props.onClose(p.ref)}>Close</button>
                </Why>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
