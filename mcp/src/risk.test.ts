import assert from "node:assert/strict";
import { test } from "node:test";

import { assess, type ApiMarket, type ApiPosition, rank } from "./risk.ts";

// Gold long: 100 tUSD margin at 3× (300 notional), maint 5% (15), liq fee 1% (3), entry 1000.
const market = (mark: number): ApiMarket => ({ feedId: 1, liqFeeBps: 100, info: { name: "Gold" }, quote: { price: { mantissa: String(mark * 100), expo: -2, timestampMs: "0" } } });
const pos = (side: "long" | "short", ref = "a#0"): ApiPosition => ({ ref, owner: "x", feedId: 1, side, entry: { mantissa: "100000", expo: -2 }, notional: "300000000", margin: "100000000", reserve: "150000000", maintMarginBps: 500, borrowBpsPerDay: 0, openedAt: "0" });

test("a healthy long is not liquidatable and its liquidation price is entry × (1 − (margin − maint)/notional)", () => {
  const a = assess(pos("long"), [market(1000)]);
  assert.equal(a.liquidatable, false);
  assert.equal(a.health, 1);
  assert.ok(Math.abs(a.liquidationPrice - 1000 * (1 - 85 / 300)) < 1e-6);
});

test("at the liquidation price the long is liquidatable and pays the full fee", () => {
  const a = assess(pos("long"), [market(1000 * (1 - 85 / 300) - 0.01)]);
  assert.equal(a.liquidatable, true);
  assert.equal(a.health, 0);
  assert.equal(a.feeTusd, 3);
});

test("the fee is capped by what is left of the margin", () => {
  const a = assess(pos("long"), [market(675)]); // pnl −97.5 → equity 2.5 < fee 3
  assert.equal(a.liquidatable, true);
  assert.equal(a.feeTusd, 2.5);
});

test("the close fee is paid before the liquidator", () => {
  const a = assess({ ...pos("long"), closeFeeBps: 10 }, [market(675)]); // equity 2.5, close fee 0.3
  assert.equal(a.feeTusd, 2.2);
});

test("a short loses when the price rises", () => {
  const a = assess(pos("short"), [market(1300)]);
  assert.equal(a.liquidatable, true);
  assert.equal(a.pnlTusd, -90);
});

test("the borrow fee counts against equity and can make a flat trade liquidatable", () => {
  const now = 10 * 86_400_000;
  const borrowing = { ...pos("long"), borrowBpsPerDay: 100, openedAt: String(now - 30 * 86_400_000) }; // 1%/day × 30 days on 300 = 90
  const a = assess(borrowing, [market(1000)], now);
  assert.equal(a.borrowTusd, 90);
  assert.equal(a.pnlTusd, -90);
  assert.equal(a.liquidatable, true);
  assert.equal(assess({ ...borrowing, openedAt: String(now - 86_400_000) }, [market(1000)], now).liquidatable, false);
});

test("rank puts the riskiest first", () => {
  const ranked = rank([pos("short", "s#0"), pos("long", "l#0")], [market(1200)]);
  assert.deepEqual(ranked.map((r) => r.ref), ["s#0", "l#0"]);
});

test("a market with a stale price is closed, so its trade waits even when it is liquidatable", () => {
  const stale = { ...market(600), maxAgeMs: 120_000 };
  const a = assess(pos("long"), [stale], 10 * 60_000);
  assert.equal(a.liquidatable, true);
  assert.equal(a.marketOpen, false);
  assert.equal(assess(pos("long"), [stale], 60_000).marketOpen, true);
});
