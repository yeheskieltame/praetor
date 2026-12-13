import { describe, expect, it } from "vitest";
import { deserializeDatum, serializeData } from "@meshsdk/core";

import {
  borrowFee,
  bps,
  closedFeeBps,
  closedLeverage,
  isLiquidatable,
  payoutForShares,
  pnl,
  settleClose,
  settleLiquidation,
  sharesForDeposit,
  skewPrice,
} from "./math.js";
import { QUOTE_TTL_MS, attestPrice, priceMessage, signPrice, verificationKeyFromSeed } from "./oracle.js";
import {
  poolDatumFromJson,
  poolDatumToData,
  positionDatumFromJson,
  positionDatumToData,
  type PoolDatum,
  type PositionDatum,
  cip68Datum,
} from "./data.js";
import { LP_REF, LP_TOKEN, Praetor, STABLE_NAME, STABLE_REF, validityBounds } from "./praetor.js";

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
    expect(settleLiquidation(100n, 250n, -80n, 1n, 5n)).toEqual([14n, 5n, 331n]);
    expect(settleLiquidation(100n, 250n, -200n, 1n, 5n)).toEqual([0n, 0n, 350n]);
    expect(settleLiquidation(100n, 250n, -97n, 2n, 5n)).toEqual([0n, 1n, 349n]);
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
    expect(Buffer.from(priceMessage(3153, 412345n, -2, 1_765_400_000_000n, 1_765_400_120_000n, false, nonce)).toString("hex")).toBe(
      "50524145544f523400000c518000000000064ab97e0000019b0a0a36000000019b0a0c0ac00033333333333333333333333333333333333333333333333333333333333333330000",
    );
  });

  it("produces the signature the Aiken tests verify, bound to the pool input", () => {
    expect(verificationKeyFromSeed(seed)).toBe(
      "8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c",
    );
    const signed = signPrice(seed, { feedId: 3153, mantissa: 400000n, expo: -2, timestampMs: 1_765_400_000_000n, closed: false }, nonce, 1_765_400_120_000n);
    expect(signed.signature).toBe(
      "596e30aa77b4a01730323e090eaf3b41b348902e1bd1bb2b67cd19268a72634413424a990adc5d524e7a887a4198eab7d50d1a33c928b4621a873d197333800e",
    );
  });
});

describe("fallback signer attestation", () => {
  const base = { feedId: 3153, mantissa: 37489000n, expo: -4, closed: false, source: "public" as const };
  const now = 1_765_400_000_000;

  it("keeps the source timestamp of a fresh price (never re-stamps it)", () => {
    const p = attestPrice({ ...base, timestampMs: BigInt(now - 20_000) }, now);
    expect(p.timestampMs).toBe(BigInt(now - 20_000));
    expect(p.mantissa).toBe(37489000n);
  });

  it("refuses a stale 24/7 source: that is an outage, not a closed exchange", () => {
    expect(() => attestPrice({ ...base, timestampMs: BigInt(now - 10 * 60_000) }, now)).toThrow(/price source down/);
  });

  it("signs delayed futures data (10 to 20 min) as live for the delayed testnet markets, up to 25 min", () => {
    const coffee = { ...base, feedId: 3967 };
    const p = attestPrice({ ...coffee, timestampMs: BigInt(now - 20 * 60_000) }, now);
    expect(p.timestampMs).toBe(BigInt(now - 20 * 60_000));
    expect(p.closed).toBe(false);
  });

  it("signs an older price as the last close of a closed exchange, keeping its timestamp", () => {
    const coffee = { ...base, feedId: 3967 };
    const p = attestPrice({ ...coffee, timestampMs: BigInt(now - 2 * 86_400_000) }, now);
    expect(p.closed).toBe(true);
    expect(p.timestampMs).toBe(BigInt(now - 2 * 86_400_000));
  });
});

// The same numbers as the Aiken tests skew_price_* in on-chain/lib/praetor/math.ak.
describe("closed-exchange pricing mirrors the validator", () => {
  const close = { mantissa: 400000n, expo: -2 };
  it("prices a flat pool at the close", () => {
    expect(skewPrice(close, 0n, 0n, 0n, 10, 1_000n, true)).toEqual({ mantissa: 4_000_000_000n, expo: -6 });
  });
  it("charges longs a premium and gives shorts a discount from the skew", () => {
    expect(skewPrice(close, 0n, 500n, 0n, 10, 1_000n, true)).toEqual({ mantissa: 4_100_000_000n, expo: -6 });
    expect(skewPrice(close, 0n, -500n, 0n, 10, 1_000n, false)).toEqual({ mantissa: 3_900_000_000n, expo: -6 });
  });
  it("leaves no edge in an open-then-close round trip", () => {
    expect(skewPrice(close, 0n, 500n, 0n, 10, 1_000n, true)).toEqual(skewPrice(close, 500n, 0n, 0n, 10, 1_000n, false));
  });
  it("rounds against the trader and caps the band at 20%", () => {
    const up = skewPrice({ mantissa: 3n, expo: 0 }, 0n, 1n, 0n, 10, 7n, true);
    const down = skewPrice({ mantissa: 3n, expo: 0 }, 0n, 1n, 0n, 10, 7n, false);
    expect(up.mantissa).toBe(down.mantissa + 1n);
    expect(skewPrice({ mantissa: 100n, expo: 0 }, 0n, 1_000n, 0n, 2, 1_000n, true)).toEqual({ mantissa: 1_050_000n, expo: -4 });
  });
  it("halves leverage while closed, never below 1x", () => {
    // a long opened live left the anchor at 500: closing it after hours sells below the close
    expect(skewPrice(close, 500n, 0n, 500n, 10, 1_000n, false)).toEqual({ mantissa: 3_900_000_000n, expo: -6 });
    expect(closedFeeBps(10, 10)).toBe(34);
    expect(closedFeeBps(15, 5)).toBe(34);
    expect(closedFeeBps(10, 20)).toBe(20);
    expect(() => skewPrice(close, 0n, 1_001n, 0n, 10, 1_000n, true)).toThrow(/waits for the exchange to reopen/);
    expect(closedLeverage(10)).toBe(5);
    expect(closedLeverage(5)).toBe(2);
    expect(closedLeverage(1)).toBe(1);
  });
});

describe("validity bounds", () => {
  it("sit on whole seconds and accept a price stamped in the current second", () => {
    for (const now of [1_765_400_000_000, 1_765_400_000_999, 1_765_400_000_500]) {
      for (const pub of [true, false]) {
        const b = validityBounds(now, pub);
        expect(b.from % 1000).toBe(0);
        expect(b.until % 1000).toBe(0);
        expect(b.from + 60_000).toBeGreaterThan(now); // validator: price ts ≤ lower + 60 s
        expect(b.until - b.from).toBeLessThanOrEqual(300_000); // within the shortest staleness limit
        expect(b.until - now).toBeLessThan(QUOTE_TTL_MS); // a quote signed just before stays valid to the upper bound
      }
    }
  });
});

describe("borrow fee mirrors the validator", () => {
  // same vectors as on-chain/lib/praetor/math.ak and pool_test.ak
  it("charges exactly one day at the daily rate", () => {
    expect(borrowFee(500_000_000n, 100, 0n, 86_400_000n)).toBe(5_000_000n);
  });
  it("rounds up and charges nothing for no time", () => {
    expect(borrowFee(1n, 1, 0n, 1n)).toBe(1n);
    expect(borrowFee(500_000_000n, 100, 10n, 10n)).toBe(0n);
    expect(borrowFee(500_000_000n, 100, 10n, 5n)).toBe(0n);
  });
  it("matches the close and liquidation vectors", () => {
    const t0 = 1_765_400_000_000n;
    const t1 = 1_765_403_600_000n;
    expect(borrowFee(500_000_000n, 100, t0, t1 + 30_000n)).toBe(210_070n);
    expect(borrowFee(500_000_000n, 100, t1 - 6n * 86_400_000n, t1 + 30_000n)).toBe(30_001_737n);
  });
});

describe("datums round-trip through CBOR", () => {
  it("pool datum", () => {
    const pd: PoolDatum = { shares: 1_000n, reserved: 250n, oi: [{ feedId: 3153, long: 500n, short: 0n, anchor: 500n }] };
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
      borrowBpsPerDay: 5,
      openedAt: 1_765_400_000_000n,
    };
    const json = deserializeDatum(serializeData(positionDatumToData(ps), "Mesh"));
    expect(positionDatumFromJson(json)).toEqual(ps);
  });
});

describe("CIP-68 token metadata", () => {
  it("encodes a 333 reference datum: Constr0[metadata map, version 1, unit]", () => {
    const json = deserializeDatum(
      serializeData(cip68Datum({ name: "tUSD", description: "Praetor test dollar", ticker: "tUSD", decimals: 6, logo: "https://x/y.png" }), "Mesh"),
    );
    expect(Number(json.constructor)).toBe(0);
    const [meta, version, extra] = json.fields;
    expect(Number(version.int)).toBe(1);
    expect(Number(extra.constructor)).toBe(0);
    const entries = Object.fromEntries(
      meta.map.map((kv: { k: { bytes: string }; v: { bytes?: string; int?: number } }) => [
        Buffer.from(kv.k.bytes, "hex").toString(),
        kv.v.bytes !== undefined ? Buffer.from(kv.v.bytes, "hex").toString() : Number(kv.v.int),
      ]),
    );
    expect(entries).toEqual({ name: "tUSD", description: "Praetor test dollar", ticker: "tUSD", decimals: 6, logo: "https://x/y.png" });
  });

  it("names tokens with CIP-67 labels", () => {
    expect(STABLE_NAME).toBe("0014df10" + Buffer.from("tUSD").toString("hex"));
    expect(STABLE_REF).toBe("000643b0" + Buffer.from("tUSD").toString("hex"));
    expect(LP_TOKEN).toBe("0014df10504c50");
    expect(LP_REF).toBe("000643b0504c50");
  });
});

describe("pending-input awareness (chained transactions)", () => {
  const policy = "aa".repeat(28);
  const stable = { policyId: "cc".repeat(28), assetName: STABLE_NAME, keyHash: "dd".repeat(28) };
  const deployment = {
    networkId: 0 as const,
    stable,
    settings: { policyId: "bb".repeat(28), address: "addr_test1wsettings" },
    pool: { seed: { txHash: "11".repeat(32), outputIndex: 0 }, policyId: policy, address: "addr_test1wpool", refScript: { txHash: "22".repeat(32), outputIndex: 0 } },
    oracle: { kind: "signed" as const, vk: "33".repeat(32) },
    config: { treasury: "addr_test1treasury", protocolFeeShareBps: 2000, minMargin: 10_000_000n, markets: [] },
  };
  const poolUtxo = (txHash: string) => ({
    input: { txHash, outputIndex: 0 },
    output: {
      address: "addr_test1wpool",
      amount: [
        { unit: "lovelace", quantity: "5000000" },
        { unit: stable.policyId + stable.assetName, quantity: "1000" },
        { unit: policy + "504f4f4c", quantity: "1" },
      ],
      plutusData: serializeData(poolDatumToData({ shares: 1000n, reserved: 0n, oi: [] }), "Mesh"),
    },
  });

  it("waits for the pool output that replaces one a pending transaction spends", async () => {
    let calls = 0;
    const provider = { fetchAddressUTxOs: async () => [poolUtxo(++calls < 3 ? "aa".repeat(32) : "ff".repeat(32))] };
    const praetor = new Praetor({
      provider: provider as never,
      network: "preprod",
      wallet: {} as never,
      deployment,
      isPending: (ref) => ref === `${"aa".repeat(32)}#0`,
      pollMs: 1,
    });
    const pool = await praetor.livePool();
    expect(pool.utxo.input.txHash).toBe("ff".repeat(32));
    expect(calls).toBe(3);
  });

  it("gives a clear error when the pool stays pending", async () => {
    const provider = { fetchAddressUTxOs: async () => [poolUtxo("aa".repeat(32))] };
    const praetor = new Praetor({
      provider: provider as never,
      network: "preprod",
      wallet: {} as never,
      deployment,
      isPending: () => true,
      pollMs: 1,
      pendingTimeoutMs: 20,
    });
    await expect(praetor.livePool()).rejects.toThrow(/still settling/);
  });

  it("skips junk sent to the script address instead of failing every read", async () => {
    const junk = (txHash: string, amount: { unit: string; quantity: string }[], plutusData: string) => ({
      input: { txHash, outputIndex: 0 },
      output: { address: "addr_test1wpool", amount: [{ unit: "lovelace", quantity: "1200000" }, ...amount], plutusData },
    });
    const malformed = serializeData({ alternative: 1, fields: [] }, "Mesh");
    const provider = {
      fetchAddressUTxOs: async () => [
        poolUtxo("aa".repeat(32)),
        junk("bb".repeat(32), [], malformed), // no NFT
        junk("cc".repeat(32), [{ unit: policy + "dd".repeat(32), quantity: "1" }], malformed), // NFT, bad datum
      ],
    };
    const praetor = new Praetor({ provider: provider as never, network: "preprod", wallet: {} as never, deployment });
    expect(await praetor.positions()).toEqual([]);
  });
});
