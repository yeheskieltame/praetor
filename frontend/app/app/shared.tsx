// Types, formatting helpers and components shared by the Trade and Dashboard pages.
import type { MarketInfo } from "@/lib/markets";

// API shapes (bigints arrive as strings)
export type Quote = { at: number; price: { mantissa: string; expo: number; timestampMs: string; source: "pyth" | "public" } | null; error?: string };
export type Market = {
  feedId: number;
  maxLeverage: number;
  maintMarginBps: number;
  openFeeBps: number;
  closeFeeBps: number;
  liqFeeBps: number;
  maxGainBps: number;
  borrowBpsPerDay: number;
  enabled: boolean;
  /** Quoted from ~10 min delayed public data until Pyth Lazer (testnet only). */
  delayed: boolean;
  /** Oldest source price the signer accepts for this market. */
  maxAgeMs: number;
  info: MarketInfo | null;
  quote: Quote;
  change24h: number | null;
  spark: number[];
};
export type Position = {
  ref: string;
  owner: string;
  feedId: number;
  side: "long" | "short";
  entry: { mantissa: string; expo: number };
  notional: string;
  margin: string;
  reserve: string;
  maintMarginBps: number;
  closeFeeBps: number;
  borrowBpsPerDay: number;
  /** POSIX ms */
  openedAt: string;
};
export type OpenInterest = { feedId: number; long: string; short: string };
export type State = {
  poolAddress: string;
  oracle: "signed" | "pyth";
  minMargin: string;
  protocolFeeShareBps: number;
  pool: { stable: string; shares: string; reserved: string; oi: OpenInterest[] };
  positions: Position[];
  markets: Market[];
  wallet: { address: string; lovelace: string; stable: string; shares: string; owner: string } | null;
};

export const TUSD = 1_000_000;
export const tusd = (s: string | number) => Number(s) / TUSD;
export const money = (n: number, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const priceOf = (p: { mantissa: string; expo: number }) => Number(p.mantissa) * 10 ** p.expo;
export const pct = (x: number | null) => (x === null ? "n/a" : `${x >= 0 ? "↑" : "↓"} ${Math.abs(x * 100).toFixed(2)}%`);
/** A market is open while its latest source price is young enough for the signer. */
export function isOpen(m: Pick<Market, "quote" | "maxAgeMs">) {
  return !!m.quote.price && Date.now() - Number(m.quote.price.timestampMs) < (m.maxAgeMs ?? 120_000);
}

/** Borrow fee accrued so far (tUSD), rounded up like the validator. */
export function borrowSoFar(p: Position, now = Date.now()) {
  const days = Math.max(0, now - Number(p.openedAt)) / 86_400_000;
  return (tusd(p.notional) * p.borrowBpsPerDay * days) / 10_000;
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Mark-to-market PnL net of the borrow fee so far, like the validator: price PnL capped at the reserve, then the fee. */
export function positionPnl(p: Position, markets: Market[]) {
  const m = markets.find((x) => x.feedId === p.feedId);
  const entry = priceOf(p.entry);
  const now = m?.quote.price ? priceOf(m.quote.price) : null;
  const notional = tusd(p.notional);
  const margin = tusd(p.margin);
  const borrow = borrowSoFar(p);
  if (now === null) return { market: m, entry, now, notional, margin, borrow, pnl: null as number | null, liquidatable: false };
  const raw = Math.min(((p.side === "long" ? now - entry : entry - now) / entry) * notional, tusd(p.reserve)) - borrow;
  const pnl = Math.max(-margin, raw);
  return { market: m, entry, now, notional, margin, borrow, pnl, liquidatable: margin + raw <= (notional * p.maintMarginBps) / 10_000 };
}

export const WalletIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15v4" />
    <path d="M3 5v14a2 2 0 0 0 2 2h15v-5" />
    <path d="M18 12a2 2 0 0 0 0 4h4v-4z" />
  </svg>
);

export function PositionsTable(props: { positions: Position[]; markets: Market[]; locked: boolean; mode: "own" | "others"; onAction: (ref: string) => void }) {
  if (!props.positions.length) {
    return <p className="empty">{props.mode === "own" ? "No open trades yet. Pick a market and open one." : "No other open positions."}</p>;
  }
  return (
    <div className="scroll">
      <table className="table">
        <thead>
          <tr><th>Market</th><th>Side</th><th className="num">Size</th><th className="num">Entry</th><th className="num">Mark</th><th className="num">PnL</th><th /></tr>
        </thead>
        <tbody>
          {props.positions.map((p) => {
            const { market: m, entry, now, notional, margin, pnl, liquidatable } = positionPnl(p, props.markets);
            const d = m?.info?.digits ?? 2;
            return (
              <tr key={p.ref}>
                <td>
                  <span className="cell-market">
                    {m?.info && <img className="ico" src={m.info.icon} alt="" width={22} height={22} />}
                    <strong>{m?.info?.name ?? p.feedId}</strong>
                  </span>
                </td>
                <td><span className={`badge ${p.side}`}>{p.side === "long" ? "Long" : "Short"}</span></td>
                <td className="num">{money(notional)}</td>
                <td className="num">{money(entry, d)}</td>
                <td className="num">{now === null ? "n/a" : money(now, d)}</td>
                <td className={`num ${pnl !== null && pnl >= 0 ? "up" : "down"}`}>
                  {pnl === null ? "n/a" : `${pnl >= 0 ? "+" : ""}${money(pnl)}`}
                  {pnl !== null && <span className="muted small"> {((pnl / margin) * 100).toFixed(0)}%</span>}
                </td>
                <td className="num">
                  {props.mode === "own" ? (
                    <button className="btn ghost sm" disabled={props.locked} onClick={() => props.onAction(p.ref)}>Close</button>
                  ) : liquidatable ? (
                    <button className="btn ghost sm" disabled={props.locked} onClick={() => props.onAction(p.ref)}>Liquidate</button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
