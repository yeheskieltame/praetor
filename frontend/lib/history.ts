// Server-only price history for the chart and the 24 h change, from the same
// public sources the fallback oracle reads (Binance trades for BTC/ADA/gold via
// PAXG, Yahoo chart data for futures and indices). Cached briefly.
import "server-only";

import { PUBLIC_SYMBOLS, REALTIME_SYMBOLS } from "praetor-off-chain/node";

export type Range = "1D" | "1W" | "1M";
export type Candle = { time: number; open: number; high: number; low: number; close: number };

const BINANCE: Record<Range, { interval: string; limit: number }> = {
  "1D": { interval: "15m", limit: 96 },
  "1W": { interval: "1h", limit: 168 },
  "1M": { interval: "4h", limit: 180 },
};
const YAHOO: Record<Range, { range: string; interval: string }> = {
  "1D": { range: "1d", interval: "5m" },
  "1W": { range: "5d", interval: "30m" },
  "1M": { range: "1mo", interval: "1h" },
};

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; data: Candle[] }>();

async function binance(symbol: string, range: Range): Promise<Candle[]> {
  const { interval, limit } = BINANCE[range];
  const res = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`);
  if (!res.ok) throw new Error(`history source returned HTTP ${res.status}`);
  const rows = (await res.json()) as [number, string, string, string, string][];
  return rows.map(([t, o, h, l, c]) => ({ time: Math.floor(t / 1000), open: +o, high: +h, low: +l, close: +c }));
}

async function yahoo(symbol: string, range: Range): Promise<Candle[]> {
  const { range: r, interval } = YAHOO[range];
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${r}`;
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`history source returned HTTP ${res.status}`);
  const result = ((await res.json()) as any)?.chart?.result?.[0];
  const ts: number[] = result?.timestamp ?? [];
  const q = result?.indicators?.quote?.[0] ?? {};
  const out: Candle[] = [];
  ts.forEach((t, i) => {
    const [o, h, l, c] = [q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i]];
    if ([o, h, l, c].every((v) => typeof v === "number" && v > 0)) out.push({ time: t, open: o, high: h, low: l, close: c });
  });
  return out;
}

/** Ascending, de-duplicated candles for a Pyth Lazer feed id. */
export async function history(feedId: number, range: Range): Promise<Candle[]> {
  const key = `${feedId}:${range}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const realtime = REALTIME_SYMBOLS[feedId];
  const symbol = PUBLIC_SYMBOLS[feedId];
  let data = realtime ? await binance(realtime, range) : symbol ? await yahoo(symbol, range) : [];
  // Markets that did not trade today: show the last week instead of an empty day.
  if (!realtime && range === "1D" && data.length < 2 && symbol) data = await yahoo(symbol, "1W");
  const seen = new Set<number>();
  data = data.filter((c) => !seen.has(c.time) && seen.add(c.time)).sort((a, b) => a.time - b.time);
  cache.set(key, { at: Date.now(), data });
  return data;
}

/** Change over the 1D window, as a fraction (0.012 = +1.2%), or null. */
export async function change24h(feedId: number): Promise<number | null> {
  try {
    const c = await history(feedId, "1D");
    if (c.length < 2) return null;
    return c[c.length - 1].close / c[0].open - 1;
  } catch {
    return null;
  }
}

/** ~32 closes over the 1D window for the ticker sparkline. */
export async function sparkline(feedId: number): Promise<number[]> {
  try {
    const c = await history(feedId, "1D");
    const step = Math.max(1, Math.floor(c.length / 32));
    return c.filter((_, i) => i % step === 0 || i === c.length - 1).map((k) => k.close);
  } catch {
    return [];
  }
}
