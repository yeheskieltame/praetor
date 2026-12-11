import { describe, expect, it } from "vitest";
import { deserializeDatum, serializeData } from "@meshsdk/core";

import {
  bps,
  isLiquidatable,
  payoutForShares,
  pnl,
  settleClose,
  settleLiquidation,
  sharesForDeposit,
} from "./math.js";
import { attestPrice, priceMessage, signPrice, verificationKeyFromSeed } from "./oracle.js";
import {
  poolDatumFromJson,
  poolDatumToData,
  positionDatumFromJson,
  positionDatumToData,
  type PoolDatum,
  type PositionDatum,
} from "./data.js";

// The same numbers as the Aiken tests in on-chain/lib/praetor/math.ak, so the
// off-chain preview of a settlement can never drift from what the ledger checks.
describe("settlement math mirrors the validator", () => {
  it("computes pnl with expo rescaling and flooring against the trader", () => {
    expect(pnl("long", 500_000_000n, { mantissa: 500n, expo: -2 }, { mantissa: 550n, expo: -2 })).toBe(50_000_000n);
    expect(pnl("short", 500_000_000n, { mantissa: 500n, expo: -2 }, { mantissa: 550n, expo: -2 })).toBe(-50_000_000n);
    expect(pnl("long", 500_000_000n, { mantissa: 50000n, expo: -4 }, { mantissa: 550n, expo: -2 })).toBe(50_000_000n);
    expect(pnl("long", 100n, { mantissa: 300n, expo: 0 }, { mantissa: 200n, expo: 0 })).toBe(-34n);
  });

  it("splits a close and a liquidation like the validator", () => {
    expect(settleClose(100n, 250n, 1000n, 1n)).toEqual([349n, 1n, 0n]);
    expect(settleClose(100n, 250n, -500n, 1n)).toEqual([0n, 0n, 350n]);
    expect(settleClose(100n, 250n, 50n, 2n)).toEqual([148n, 2n, 200n]);
    expect(settleLiquidation(100n, 250n, -80n, 5n)).toEqual([15n, 5n, 330n]);
    expect(settleLiquidation(100n, 250n, -200n, 5n)).toEqual([0n, 0n, 350n]);
    expect(isLiquidatable(100n, -75n, 500n, 500)).toBe(true);
    expect(isLiquidatable(100n, -74n, 500n, 500)).toBe(false);
  });

  it("prices LP shares pro rata", () => {
    expect(sharesForDeposit(1_000n, 0n, 0n)).toBe(1_000n);
    expect(sharesForDeposit(50n, 100n, 200n)).toBe(25n);
    expect(payoutForShares(25n, 100n, 200n)).toBe(50n);
    expect(bps(999n, 10)).toBe(0n);
  });
});

describe("oracle signing matches the on-chain verifier", () => {
  const seed = "01".repeat(32);
  const nonce = { txHash: "33".repeat(32), outputIndex: 0 };

  it("lays out the message exactly like praetor/oracle.price_message", () => {
    expect(Buffer.from(priceMessage(3153, 412345n, -2, 1_765_400_000_000n, nonce)).toString("hex")).toBe(
      "50524145544f523200000c518000000000064ab97e0000019b0a0a360033333333333333333333333333333333333333333333333333333333333333330000",
    );
  });

  it("produces the signature the Aiken tests verify, bound to the pool input", () => {
    expect(verificationKeyFromSeed(seed)).toBe(
      "8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c",
    );
    const signed = signPrice(seed, { feedId: 3153, mantissa: 400000n, expo: -2, timestampMs: 1_765_400_000_000n }, nonce);
    expect(signed.signature).toBe(
      "69633e7871d76c702d2b375ba3a06b39e440bd1799f2ab0049797f11b0f8453c1e4c91876afcddb2d323d241c7d9ab16946d8833194e70e0d5dd820873002d04",
    );
  });
});

describe("fallback signer attestation", () => {
  const base = { feedId: 3153, mantissa: 37489000n, expo: -4, source: "public" as const };

  it("re-timestamps a delayed but recent source price at signing time", () => {
    const now = 1_765_400_000_000;
    const p = attestPrice({ ...base, timestampMs: BigInt(now - 10 * 60_000) }, now);
    expect(p.timestampMs).toBe(BigInt(now));
    expect(p.mantissa).toBe(37489000n);
  });

  it("refuses a source price older than 30 minutes (market closed)", () => {
    const now = 1_765_400_000_000;
    expect(() => attestPrice({ ...base, timestampMs: BigInt(now - 31 * 60_000) }, now)).toThrow(/market closed/);
  });
});

describe("datums round-trip through CBOR", () => {
  it("pool datum", () => {
    const pd: PoolDatum = { shares: 1_000n, reserved: 250n, oi: [{ feedId: 3153, long: 500n, short: 0n }] };
    const json = deserializeDatum(serializeData(poolDatumToData(pd), "Mesh"));
    expect(poolDatumFromJson(json)).toEqual(pd);
  });

  it("position datum", () => {
    const ps: PositionDatum = {
      owner: "dd".repeat(28),
      feedId: 3153,
      side: "short",
      entry: { mantissa: 400000n, expo: -2 },
      notional: 500_000_000n,
      margin: 100_000_000n,
      reserve: 250_000_000n,
      maintMarginBps: 500,
      closeFeeBps: 10,
      liqFeeBps: 100,
      maxStalenessMs: 60_000,
    };
    const json = deserializeDatum(serializeData(positionDatumToData(ps), "Mesh"));
    expect(positionDatumFromJson(json)).toEqual(ps);
  });
});
