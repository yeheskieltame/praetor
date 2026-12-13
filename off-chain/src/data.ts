// Plutus data encoders/decoders for the Praetor on-chain types
// (on-chain/lib/praetor/types.ak, praetor/oracle.ak, praetor/pool.ak).
// Aiken encodes every record/variant as a constructor with positional fields;
// Bool is False=0 / True=1; Option is Some=0 / None=1.
import { type Data, mConStr, mConStr0, mConStr1, stringToHex } from "@meshsdk/core";
import { addressToData } from "@contracts-library/meshjs";

import type { Price, Side } from "./math.js";
import type { SignedPrice } from "./oracle.js";

export type Market = {
  feedId: number;
  maxLeverage: number;
  maintMarginBps: number;
  openFeeBps: number;
  closeFeeBps: number;
  liqFeeBps: number;
  maxGainBps: number;
  maxOi: bigint;
  maxStalenessMs: number;
  /** Borrow fee per day, bps of notional, paid to the pool. */
  borrowBpsPerDay: number;
  enabled: boolean;
};

export type PraetorConfig = {
  /** bech32 */
  treasury: string;
  protocolFeeShareBps: number;
  minMargin: bigint;
  markets: Market[];
};

/** `anchor`: the skew after the last live trade; closed markets price from it (spec §15). */
export type OpenInterest = { feedId: number; long: bigint; short: bigint; anchor: bigint };
export type PoolDatum = { shares: bigint; reserved: bigint; oi: OpenInterest[] };
export type PositionDatum = {
  /** key hash, hex */
  owner: string;
  feedId: number;
  side: Side;
  entry: Price;
  notional: bigint;
  margin: bigint;
  reserve: bigint;
  maintMarginBps: number;
  closeFeeBps: number;
  liqFeeBps: number;
  maxStalenessMs: number;
  borrowBpsPerDay: number;
  /** POSIX ms: the open transaction's validity lower bound. */
  openedAt: bigint;
};

export type OracleSource = { kind: "pyth"; policy: string } | { kind: "signed"; vk: string };
export type OutRef = { txHash: string; outputIndex: number };

export type PoolAction =
  | { kind: "deposit"; amount: bigint }
  | { kind: "withdraw"; shares: bigint }
  | { kind: "open"; feedId: number; side: Side; margin: bigint; leverage: number; owner: string }
  | { kind: "close" }
  | { kind: "liquidate" };

const bool = (b: boolean): Data => (b ? mConStr1([]) : mConStr0([]));
const option = <T>(v: T | null | undefined, f: (x: T) => Data): Data => (v == null ? mConStr1([]) : mConStr0([f(v)]));
const side = (s: Side): Data => (s === "long" ? mConStr0([]) : mConStr1([]));
const price = (p: Price): Data => mConStr0([p.mantissa, p.expo]);

export const outRefToData = (r: OutRef): Data => mConStr0([r.txHash, r.outputIndex]);

export const marketToData = (m: Market): Data =>
  mConStr0([
    m.feedId,
    m.maxLeverage,
    m.maintMarginBps,
    m.openFeeBps,
    m.closeFeeBps,
    m.liqFeeBps,
    m.maxGainBps,
    m.maxOi,
    m.maxStalenessMs,
    m.borrowBpsPerDay,
    bool(m.enabled),
  ]);

export const configToData = (c: PraetorConfig): Data =>
  mConStr0([
    addressToData(c.treasury),
    c.protocolFeeShareBps,
    c.minMargin,
    c.markets.map(marketToData),
  ]);

export const poolDatumToData = (pd: PoolDatum): Data =>
  mConStr0([
    mConStr0([pd.shares, pd.reserved, pd.oi.map((o) => mConStr0([o.feedId, o.long, o.short, o.anchor]))]),
  ]);

export const positionDatumToData = (ps: PositionDatum): Data =>
  mConStr1([
    mConStr0([
      ps.owner,
      ps.feedId,
      side(ps.side),
      price(ps.entry),
      ps.notional,
      ps.margin,
      ps.reserve,
      ps.maintMarginBps,
      ps.closeFeeBps,
      ps.liqFeeBps,
      ps.maxStalenessMs,
      ps.borrowBpsPerDay,
      ps.openedAt,
    ]),
  ]);

export const oracleToData = (o: OracleSource): Data =>
  o.kind === "pyth" ? mConStr0([o.policy]) : mConStr1([o.vk]);

const signedPriceToData = (p: SignedPrice): Data =>
  mConStr0([p.feedId, p.mantissa, p.expo, p.timestampMs, p.validUntilMs, bool(p.closed), p.signature]);

const actionToData = (a: PoolAction): Data => {
  switch (a.kind) {
    case "deposit":
      return mConStr(0, [a.amount]);
    case "withdraw":
      return mConStr(1, [a.shares]);
    case "open":
      return mConStr(2, [a.feedId, side(a.side), a.margin, a.leverage, a.owner]);
    case "close":
      return mConStr(3, []);
    case "liquidate":
      return mConStr(4, []);
  }
};

export const poolSpendRedeemer = (a: PoolAction, p?: SignedPrice | null): Data =>
  mConStr0([actionToData(a), option(p, signedPriceToData)]);
export const positionSpendRedeemer = (): Data => mConStr1([]);
export const launchPoolRedeemer = (): Data => mConStr0([]);
export const poolOpRedeemer = (): Data => mConStr1([]);

// ------------------------------------------------------------ decoding

type Json = any; // the JSON shape returned by Mesh `deserializeDatum`

const int = (j: Json): bigint => BigInt(j.int);
const num = (j: Json): number => Number(j.int);
const fields = (j: Json, ctor: number): Json[] => {
  if (Number(j.constructor) !== ctor) throw new Error(`expected constructor ${ctor}, got ${j.constructor}`);
  return j.fields;
};

const oiFromJson = (j: Json): OpenInterest => {
  const [f, l, s, a] = fields(j, 0);
  return { feedId: num(f), long: int(l), short: int(s), anchor: int(a) };
};

export function poolDatumFromJson(j: Json): PoolDatum {
  const [inner] = fields(j, 0);
  const [shares, reserved, oi] = fields(inner, 0);
  return { shares: int(shares), reserved: int(reserved), oi: oi.list.map(oiFromJson) };
}

export function positionDatumFromJson(j: Json): PositionDatum {
  const [inner] = fields(j, 1);
  const [owner, feedId, s, entry, notional, margin, reserve, maint, closeFee, liqFee, staleness, borrow, openedAt] = fields(inner, 0);
  const [m, e] = fields(entry, 0);
  return {
    owner: owner.bytes,
    feedId: num(feedId),
    side: Number(s.constructor) === 0 ? "long" : "short",
    entry: { mantissa: int(m), expo: num(e) },
    notional: int(notional),
    margin: int(margin),
    reserve: int(reserve),
    maintMarginBps: num(maint),
    closeFeeBps: num(closeFee),
    liqFeeBps: num(liqFee),
    maxStalenessMs: num(staleness),
    borrowBpsPerDay: num(borrow),
    openedAt: int(openedAt),
  };
}

/** Which Praetor datum a script UTxO holds. */
export function datumKind(j: Json): "pool" | "position" | "unknown" {
  const c = Number(j?.constructor);
  return c === 0 ? "pool" : c === 1 ? "position" : "unknown";
}

// ------------------------------------------------------------ CIP-68 metadata

export type Cip68FungibleMetadata = {
  name: string;
  description: string;
  ticker?: string;
  decimals?: number;
  /** https / ipfs / data URI of a png, jpeg or svg */
  logo?: string;
  url?: string;
};

/**
 * Datum of a CIP-68 reference NFT (label 100) describing a fungible token
 * (label 333): `Constr0[metadata, version, extra]` with `extra = Unit`.
 * Text fields are UTF-8 bytes; `decimals` is an integer.
 */
export function cip68Datum(meta: Cip68FungibleMetadata): Data {
  const utf8 = stringToHex; // UTF-8 bytes as hex, browser-safe
  const map = new Map<Data, Data>();
  for (const [k, v] of Object.entries(meta)) {
    if (v === undefined) continue;
    map.set(utf8(k), typeof v === "number" ? v : utf8(v));
  }
  return mConStr0([map, 1, mConStr0([])]);
}
