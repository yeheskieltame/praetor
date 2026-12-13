// Off-chain mirror of on-chain/lib/praetor/math.ak, used to preview a trade or
// settlement exactly as the validator will check it. All amounts are bigint
// base units; every division floors toward −∞ like Plutus `divideInteger`.

export type Side = "long" | "short";
export type Price = { mantissa: bigint; expo: number };

/** Floor division (toward −∞), matching Plutus. */
export function fdiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

const min = (a: bigint, b: bigint) => (a < b ? a : b);
const clamp = (x: bigint, lo: bigint, hi: bigint) => (x < lo ? lo : x > hi ? hi : x);

export function bps(x: bigint, b: number): bigint {
  return fdiv(x * BigInt(b), 10_000n);
}

function atExpo(p: Price, expo: number): bigint {
  return p.mantissa * 10n ** BigInt(p.expo - expo);
}

export function pnl(side: Side, notional: bigint, entry: Price, exit: Price): bigint {
  const expo = Math.min(entry.expo, exit.expo);
  const p0 = atExpo(entry, expo);
  const p1 = atExpo(exit, expo);
  const move = side === "long" ? p1 - p0 : p0 - p1;
  return fdiv(notional * move, p0);
}

/**
 * Price of a trade while the market's exchange is closed (mirror of
 * math.skew_price, spec §15): the pool's long/short skew moves the last close.
 * The trade moves the skew from s0 to s1 and pays the average; full skew moves
 * the price by the band (1/max leverage, at most 20%). Buys round up, sales down.
 */
export function skewPrice(close: Price, s0: bigint, s1: bigint, anchor: bigint, maxLeverage: number, maxOi: bigint, buy: boolean): Price {
  const abs = (v: bigint) => (v < 0n ? -v : v);
  if (abs(s0 - anchor) > maxOi || abs(s1 - anchor) > maxOi) {
    throw new Error("After hours the pool can't lean further this way. This trade waits for the exchange to reopen.");
  }
  const band = BigInt(skewBand(maxLeverage));
  const d = 2n * maxOi * 10_000n;
  const s = s0 + s1 - 2n * anchor;
  const num = close.mantissa * 10_000n * (d + band * s);
  return { mantissa: buy ? fdiv(num + d - 1n, d) : fdiv(num, d), expo: close.expo - 4 };
}

/** How far the skew can move a closed market's price, in bps: one max-leverage step, at most 10%. */
export const skewBand = (maxLeverage: number) => Math.min(Math.floor(10_000 / maxLeverage), 1_000);

/** Open or close fee while the exchange is closed: twice the fee, never under band^2 / 3 (math.closed_fee_bps). */
export function closedFeeBps(feeBps: number, maxLeverage: number): number {
  const band = skewBand(maxLeverage);
  return Math.max(2 * feeBps, Math.floor((band * band + 29_999) / 30_000));
}

/** Leverage cap while the exchange is closed: half the market's, at least 1x. */
export const closedLeverage = (maxLeverage: number) => Math.max(1, Math.floor(maxLeverage / 2));

/** Borrow fee for holding `notional` from `from` to `to` (POSIX ms); rounded up like the validator. */
export function borrowFee(notional: bigint, rateBpsPerDay: number, from: bigint, to: bigint): bigint {
  const elapsed = to > from ? to - from : 0n;
  const num = notional * BigInt(rateBpsPerDay) * elapsed;
  const den = 10_000n * 86_400_000n;
  return (num + den - 1n) / den;
}

/** `[toTrader, feeTaken, toPool]` */
export function settleClose(margin: bigint, reserve: bigint, pnl: bigint, fee: bigint): [bigint, bigint, bigint] {
  const locked = margin + reserve;
  const gross = clamp(margin + pnl, 0n, locked);
  const feeTaken = min(fee, gross);
  return [gross - feeTaken, feeTaken, locked - gross];
}

export function isLiquidatable(margin: bigint, pnl: bigint, notional: bigint, maintBps: number): boolean {
  return margin + pnl <= bps(notional, maintBps);
}

/** `[toTrader, toLiquidator, toPool]` */
/** The close fee comes first and stays in the pool, so self-liquidating never beats closing. */
export function settleLiquidation(margin: bigint, reserve: bigint, pnl: bigint, closeFee: bigint, liqFee: bigint): [bigint, bigint, bigint] {
  const locked = margin + reserve;
  const equity = clamp(margin + pnl, 0n, locked);
  const feeTaken = min(closeFee, equity);
  const toLiquidator = min(liqFee, equity - feeTaken);
  return [equity - feeTaken - toLiquidator, toLiquidator, locked - equity + feeTaken];
}

export function sharesForDeposit(amount: bigint, shares: bigint, nav: bigint): bigint {
  return shares === 0n ? amount : fdiv(amount * shares, nav);
}

export function payoutForShares(burn: bigint, shares: bigint, nav: bigint): bigint {
  return fdiv(burn * nav, shares);
}

/** Price at which a position's equity hits its maintenance margin. */
export function liquidationPrice(side: Side, entry: Price, margin: bigint, notional: bigint, maintBps: number): number {
  const e = Number(entry.mantissa) * 10 ** entry.expo;
  const lossFraction = Number(margin - bps(notional, maintBps)) / Number(notional);
  return side === "long" ? e * (1 - lossFraction) : e * (1 + lossFraction);
}
