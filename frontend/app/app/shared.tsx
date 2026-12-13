// Types, formatting helpers and components shared by the Trade and Dashboard pages.
import type { ReactNode } from "react";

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
  /** Open interest cap per side, base units. */
  maxOi: string;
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
export type OpenInterest = { feedId: number; long: string; short: string; anchor: string };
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

const TUSD = 1_000_000;
export const tusd = (s: string | number) => Number(s) / TUSD;
export const money = (n: number, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const priceOf = (p: { mantissa: string; expo: number }) => Number(p.mantissa) * 10 ** p.expo;
export const pct = (x: number | null) => (x === null ? "n/a" : `${x >= 0 ? "↑" : "↓"} ${Math.abs(x * 100).toFixed(2)}%`);
/** A market is open while its latest source price is young enough for the signer. */
/**
 * live: a fresh price. closed: the exchange is shut (after hours, weekends): still tradable, priced on chain
 * from the pool's long/short skew around the last close (spec §15). down: a 24/7 source stalled, not tradable.
 */
export function session(m: Pick<Market, "quote" | "maxAgeMs" | "info">): "live" | "closed" | "down" {
  if (!m.quote.price) return "down";
  if (Date.now() - Number(m.quote.price.timestampMs) < (m.maxAgeMs ?? 120_000)) return "live";
  return m.info?.hours === "Exchange hours" ? "closed" : "down";
}
/** A live price: what liquidations need. */
export const isOpen = (m: Pick<Market, "quote" | "maxAgeMs" | "info">) => session(m) === "live";
/** Open or after hours: a trade can open or close now. */
export const isTradable = (m: Pick<Market, "quote" | "maxAgeMs" | "info">) => session(m) !== "down";

const skewBand = (maxLeverage: number) => Math.min(1 / maxLeverage, 0.1);

/** Fee while the exchange is closed: twice the market's, never under band^2 / 3 (math.closed_fee_bps). */
export const closedFeeBps = (feeBps: number, maxLeverage: number) =>
  Math.max(2 * feeBps, Math.ceil((skewBand(maxLeverage) * 10_000) ** 2 / 30_000));

/** Leverage cap while the exchange is closed: half, at least 1x (as the validator checks). */
export const closedLeverage = (maxLeverage: number) => Math.max(1, Math.floor(maxLeverage / 2));

/**
 * Price a trade gets while the exchange is closed: the last close moved by the pool's skew, averaged over the
 * skew before and after this trade (preview of math.skew_price; the builder computes the exact figure).
 */
export function afterHoursPrice(m: Pick<Market, "feedId" | "maxLeverage" | "maxOi">, oi: OpenInterest[], close: number, side: "long" | "short", notional: number) {
  const e = oi.find((x) => x.feedId === m.feedId);
  const s0 = e ? tusd(e.long) - tusd(e.short) : 0;
  const s1 = s0 + (side === "long" ? notional : -notional);
  const anchor = e ? tusd(e.anchor) : 0;
  const maxOi = tusd(m.maxOi);
  const band = skewBand(m.maxLeverage);
  const s = s0 + s1 - 2 * anchor;
  // the validator refuses a trade that takes the skew more than max_oi from the anchor
  const tooFar = Math.abs(s1 - anchor) > maxOi;
  return { price: close * (1 + (band * s) / (2 * maxOi)), premium: (band * s) / (2 * maxOi), tooFar };
}

/** Borrow fee accrued so far (tUSD), rounded up like the validator. */
function borrowSoFar(p: Position, now = Date.now()) {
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
  // after hours nobody is liquidated (the validator refuses), so only a live price can make a trade liquidatable
  const live = !!m && session(m) === "live";
  return { market: m, entry, now, notional, margin, borrow, pnl, liquidatable: live && margin + raw <= (notional * p.maintMarginBps) / 10_000 };
}

export const WalletIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15v4" />
    <path d="M3 5v14a2 2 0 0 0 2 2h15v-5" />
    <path d="M18 12a2 2 0 0 0 0 4h4v-4z" />
  </svg>
);


export const WAIT_WHY = "Wait for your last transaction to confirm first.";

/**
 * Wraps a button that can be off. When `why` is set the button is disabled and the reason shows on
 * hover, keyboard focus or tap, so nobody is left wondering why it won't click.
 */
export function Why(props: { why: string | null | undefined; children: ReactNode; block?: boolean; start?: boolean }) {
  const off = !!props.why;
  return (
    <span className={`btn-tip${props.block ? " block" : ""}${props.start ? " start" : ""}${off ? " off" : ""}`} data-tip={props.why ?? undefined} tabIndex={off ? 0 : undefined}>
      {props.children}
    </span>
  );
}
