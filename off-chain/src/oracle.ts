// Server-side oracle helpers (Node only: uses node:crypto).
//
// - `signPrice`: the fallback signer. Signs the exact bytes the on-chain
//   `praetor/oracle.price_message` rebuilds and verifies.
// - `fetchPrice`: a real market price for a Pyth Lazer feed id. Uses Pyth Lazer
//   when PYTH_LAZER_TOKEN is set, otherwise a public market-data source, and
//   says which one it used so the UI can label it.
import { createPrivateKey, createPublicKey, sign } from "node:crypto";

export type SignedPrice = {
  feedId: number;
  mantissa: bigint;
  expo: number;
  timestampMs: bigint;
  /** Last moment (POSIX ms) a transaction may use this quote: its upper bound must not pass it. */
  validUntilMs: bigint;
  /** The market's exchange is closed: `mantissa` is its last close, and the validator prices the trade from the pool's skew. */
  closed: boolean;
  /** Ed25519 signature, hex */
  signature: string;
};

export type UnsignedPrice = Omit<SignedPrice, "signature" | "validUntilMs">;

/**
 * How long a signed quote stays usable. Without it a trader could keep a quote for the
 * whole staleness window (5 or 30 min) and use it only after the market moved their way.
 * 2 min covers a wallet popup plus a ~20 s Cardano block.
 */
export const QUOTE_TTL_MS = 120_000;

/** The pool input a price is signed for: makes every signature single-use. */
export type Nonce = { txHash: string; outputIndex: number };

/**
 * "PRAETOR4" ‖ u32(feed_id) ‖ u64(mantissa + 2^63) ‖ u8(expo + 128) ‖ u64(timestamp_ms)
 *   ‖ u64(valid_until_ms) ‖ u8(closed) ‖ nonce tx id (32 bytes) ‖ u16(nonce output index)
 */
export function priceMessage(feedId: number, mantissa: bigint, expo: number, timestampMs: bigint, validUntilMs: bigint, closed: boolean, nonce: Nonce): Uint8Array {
  const buf = Buffer.alloc(72);
  buf.write("PRAETOR4", 0, "ascii");
  buf.writeUInt32BE(feedId, 8);
  buf.writeBigUInt64BE(mantissa + (1n << 63n), 12);
  buf.writeUInt8(expo + 128, 20);
  buf.writeBigUInt64BE(timestampMs, 21);
  buf.writeBigUInt64BE(validUntilMs, 29);
  buf.writeUInt8(closed ? 1 : 0, 37);
  Buffer.from(nonce.txHash, "hex").copy(buf, 38);
  buf.writeUInt16BE(nonce.outputIndex, 70);
  return buf;
}

const PKCS8_ED25519_PREFIX = "302e020100300506032b657004220420";

function privateKey(seedHex: string) {
  if (!/^[0-9a-f]{64}$/i.test(seedHex)) throw new Error("oracle signer seed must be 32 bytes hex");
  return createPrivateKey({ key: Buffer.from(PKCS8_ED25519_PREFIX + seedHex, "hex"), format: "der", type: "pkcs8" });
}

export function verificationKeyFromSeed(seedHex: string): string {
  const der = createPublicKey(privateKey(seedHex)).export({ format: "der", type: "spki" });
  return Buffer.from(der.subarray(-32)).toString("hex");
}

export function signPrice(seedHex: string, p: UnsignedPrice, nonce: Nonce, validUntilMs = BigInt(Date.now() + QUOTE_TTL_MS)): SignedPrice {
  const msg = priceMessage(p.feedId, p.mantissa, p.expo, p.timestampMs, validUntilMs, p.closed, nonce);
  return { ...p, validUntilMs, signature: sign(null, msg, privateKey(seedHex)).toString("hex") };
}

// ------------------------------------------------------------ market data

/** Public symbol per Pyth Lazer feed id, for when no Pyth token is configured. */
export const PUBLIC_SYMBOLS: Record<number, string> = {
  1: "BTC-USD", // bitcoin (24/7)
  16: "ADA-USD", // cardano (24/7)
  3153: "GC=F", // gold
  346: "GC=F",
  3063: "CL=F", // oil
  3290: "^GSPC", // S&P 500
  3291: "^NDX", // Nasdaq 100
  3967: "KC=F", // coffee (US cents/lb)
  3977: "CC=F", // cocoa
  3979: "ZW=F", // wheat (US cents/bu)
  3978: "ZC=F", // corn
  3981: "LE=F", // live cattle
};

export type MarketPrice = UnsignedPrice & { source: "pyth" | "public" };

/**
 * Real-time public trades (Binance market-data mirror, no key). Gold is quoted
 * through PAXG, a token redeemable for one troy ounce of London Good Delivery gold.
 */
export const REALTIME_SYMBOLS: Record<number, string> = {
  1: "BTCUSDT",
  16: "ADAUSDT",
  3153: "PAXGUSDT",
};

async function fetchRealtime(feedId: number, symbol: string): Promise<MarketPrice> {
  const res = await fetch(`https://data-api.binance.vision/api/v3/aggTrades?symbol=${symbol}&limit=1`);
  if (!res.ok) throw new Error(`real-time price source returned HTTP ${res.status} for ${symbol}`);
  const [trade] = (await res.json()) as { p: string; T: number }[];
  const value = Number(trade?.p);
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(trade?.T)) throw new Error(`no price for ${symbol}`);
  return toPrice(feedId, value, trade.T, "public");
}

/** Express a decimal price as mantissa × 10^-4. */
function toPrice(feedId: number, value: number, tsMs: number, source: MarketPrice["source"]): MarketPrice {
  return { feedId, mantissa: BigInt(Math.round(value * 10_000)), expo: -4, timestampMs: BigInt(tsMs), closed: false, source };
}

async function fetchPublic(feedId: number): Promise<MarketPrice> {
  const symbol = PUBLIC_SYMBOLS[feedId];
  if (!symbol) throw new Error(`no public source for feed ${feedId}`);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1m&range=1d`;
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`public price source returned HTTP ${res.status} for ${symbol}`);
  const meta = ((await res.json()) as any)?.chart?.result?.[0]?.meta;
  const value = Number(meta?.regularMarketPrice);
  const tsSec = Number(meta?.regularMarketTime);
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(tsSec)) throw new Error(`no price for ${symbol}`);
  return toPrice(feedId, value, tsSec * 1000, "public");
}

async function fetchPyth(feedId: number, token: string): Promise<MarketPrice> {
  const res = await fetch("https://pyth-lazer.dourolabs.app/v1/latest_price", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      priceFeedIds: [feedId],
      properties: ["price", "exponent"],
      formats: [],
      channel: "fixed_rate@200ms",
      parsed: true,
      jsonBinaryEncoding: "hex",
    }),
  });
  if (!res.ok) throw new Error(`Pyth Lazer returned HTTP ${res.status}`);
  const body = (await res.json()) as any;
  const feed = body?.parsed?.priceFeeds?.find((f: { priceFeedId: number }) => f.priceFeedId === feedId);
  if (!feed?.price) throw new Error(`Pyth Lazer has no price for feed ${feedId}`);
  return {
    feedId,
    mantissa: BigInt(feed.price),
    expo: Number(feed.exponent),
    timestampMs: BigInt(Math.floor(Number(body.parsed.timestampUs) / 1000)),
    closed: false,
    source: "pyth",
  };
}

/**
 * Oldest source price the fallback signer will sign. The validator then also
 * requires it to be fresh at the transaction's upper bound (the market's
 * staleness limit). Real-time feeds: 2 min. The futures feeds below only exist
 * as delayed public data (CME ~10 min, ICE ~20 min), so on testnet they are
 * signed up to 25 min old (their markets allow 30 min) and labelled delayed;
 * Pyth Lazer replaces this.
 */
export const MAX_SOURCE_AGE_MS = 120_000;
export const DELAYED_FEEDS: ReadonlySet<number> = new Set([3063, 3967, 3979, 3977, 3981]);
export const DELAYED_SOURCE_AGE_MS = 1_500_000;
export const maxSourceAgeMs = (feedId: number) => (DELAYED_FEEDS.has(feedId) ? DELAYED_SOURCE_AGE_MS : MAX_SOURCE_AGE_MS);

/**
 * The fallback signer signs the source's own timestamp, never the signing
 * time: re-stamping delayed data would hand traders with live data a free option.
 * A price older than maxSourceAgeMs means the exchange is closed: it is signed
 * as the last close with `closed`, and the validator prices trades from the
 * pool's skew around it (spec §15). Real-time 24/7 sources never close, so a
 * stale one is an outage and is refused.
 */
export function attestPrice(p: MarketPrice, now = Date.now()): UnsignedPrice {
  const age = now - Number(p.timestampMs);
  const closed = age > maxSourceAgeMs(p.feedId);
  if (closed && REALTIME_SYMBOLS[p.feedId]) {
    throw new Error(`price source down: the latest price for feed ${p.feedId} is ${Math.round(age / 60_000)} min old`);
  }
  return { feedId: p.feedId, mantissa: p.mantissa, expo: p.expo, timestampMs: p.timestampMs, closed };
}

export async function fetchPrice(feedId: number, pythToken = process.env.PYTH_LAZER_TOKEN ?? ""): Promise<MarketPrice> {
  if (pythToken.trim()) return fetchPyth(feedId, pythToken.trim());
  const realtime = REALTIME_SYMBOLS[feedId];
  return realtime ? fetchRealtime(feedId, realtime) : fetchPublic(feedId);
}
