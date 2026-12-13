import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { resolveNetwork } from "./node.js";
import { signPrice, verificationKeyFromSeed } from "./oracle.js";
import { borrowFee, skewPrice } from "./math.js";
import { DEFAULT_MARKETS, Praetor } from "./praetor.js";

// End-to-end lifecycle against a local Yaci devnet: deploy the whole protocol
// (test stablecoin, ContractsLibrary Settings, reference script, pool), then
// trade: open long → close in profit, open short → liquidate. Runs only when a
// devnet is up (INDEXER_URL) and the blueprint is bundled, like the scaffold's
// original round-trip test.
for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}
const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();

const ORACLE_SEED = "02".repeat(32);
const GOLD = 3153;
const tusd = (n: number) => BigInt(n) * 1_000_000n;

async function poll<T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 90): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    try {
      last = await fn();
      if (ok(last)) return last;
    } catch {
      // not indexed yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("timed out waiting for the devnet");
}

(canRun ? describe : describe.skip)("Praetor lifecycle on a Yaci devnet", () => {
  it("deploys, trades, settles and liquidates", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const brewed = MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    await provider.addressTopup(address, "10");
    await provider.addressTopup(address, "10000");
    await poll(() => provider.fetchAddressUTxOs(address), (u) => u.length >= 2);

    const network = await resolveNetwork(
      { network: "preview", networkId: 0, provider: { kind: "yaci", url: indexerUrl, adminUrl }, mnemonic: words },
      provider,
    );
    const confirm = (hash: string) => poll(() => provider.fetchUTxOs(hash), (u) => u.length > 0);

    const deployment = await Praetor.deploy({
      provider,
      network,
      wallet,
      oracle: { kind: "signed", vk: verificationKeyFromSeed(ORACLE_SEED) },
      markets: DEFAULT_MARKETS,
      initialLiquidity: tusd(1_000),
      faucetSupply: tusd(1_000_000),
      applyDelayMs: 60_000,
      onTx: confirm,
    });
    let clock = Date.now();
    const praetor = new Praetor({ provider, network, wallet, deployment, clock: () => clock });

    const pool0 = await praetor.readPool();
    expect(pool0.stable).toBe(tusd(1_000));
    expect(pool0.datum.shares).toBe(tusd(1_000));

    const price = (mantissa: bigint) => (nonce: { txHash: string; outputIndex: number }) =>
      signPrice(ORACLE_SEED, { feedId: GOLD, mantissa, expo: -2, timestampMs: BigInt(Date.now()), closed: false }, nonce);
    // a closed exchange: the last close (stamped a day ago), priced on chain from the pool's skew
    const closedPrice = (mantissa: bigint) => (nonce: { txHash: string; outputIndex: number }) =>
      signPrice(ORACLE_SEED, { feedId: GOLD, mantissa, expo: -2, timestampMs: BigInt(Date.now() - 86_400_000), closed: true }, nonce);
    const submit = async (built: { sign(): Promise<unknown>; submit(): Promise<unknown>; txHash: string }) => {
      await built.sign();
      await built.submit();
      await confirm(built.txHash);
    };

    // Long 100 tUSD × 5 at 4000.00, close at 4400.00 (+10%).
    clock = Date.now();
    await submit(await praetor.open({ feedId: GOLD, side: "long", margin: tusd(100), leverage: 5, quote: price(400000n) }));
    const afterOpen = await praetor.readPool();
    expect(afterOpen.stable).toBe(750_400_000n);
    expect(afterOpen.datum.reserved).toBe(tusd(250));
    const [long] = await praetor.positions();
    expect(long.datum.side).toBe("long");
    expect(long.datum.borrowBpsPerDay).toBe(5);

    // The pool also earns the borrow fee from opened_at to the close's upper bound.
    clock = Date.now();
    const closeUntil = BigInt(praetor.bounds().until);
    await submit(await praetor.close(long.utxo, price(440000n)));
    const closeBorrow = borrowFee(long.datum.notional, long.datum.borrowBpsPerDay, long.datum.openedAt, closeUntil);
    expect(closeBorrow).toBeGreaterThan(0n);
    const afterClose = await praetor.readPool();
    expect(afterClose.stable).toBe(950_800_000n + closeBorrow);
    expect(afterClose.datum.reserved).toBe(0n);

    // Short 100 × 5 at 4000.00; gold rallies to 4600.00 (+15%) → liquidatable.
    clock = Date.now();
    await submit(await praetor.open({ feedId: GOLD, side: "short", margin: tusd(100), leverage: 5, quote: price(400000n) }));
    const [short] = await praetor.positions();
    clock = Date.now();
    const liqUntil = BigInt(praetor.bounds().until);
    // a keeper signs and pays the fees; the 1% liquidation fee (5 tUSD) goes to someone else
    const brewed2 = MeshWallet.brew();
    const other = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: Array.isArray(brewed2) ? brewed2 : String(brewed2).split(" ") } });
    await other.init();
    const earner = await other.getChangeAddress();
    await submit(await praetor.liquidate(short.utxo, price(460000n), earner));
    const earned = (await poll(() => provider.fetchAddressUTxOs(earner), (u) => u.length > 0))
      .flatMap((u) => u.output.amount)
      .filter((a) => a.unit !== "lovelace")
      .reduce((n, a) => n + BigInt(a.quantity), 0n);
    expect(earned).toBe(tusd(5));
    const liqBorrow = borrowFee(short.datum.notional, short.datum.borrowBpsPerDay, short.datum.openedAt, liqUntil);
    const afterLiq = await praetor.readPool();
    // −250 reserve + 0.4 fee at open, then + 350 − (25 − borrow) equity returned to the pool,
    // plus the 0.5 close fee a liquidation now pays too.
    expect(afterLiq.stable).toBe(afterClose.stable + 75_900_000n + liqBorrow);
    expect(await praetor.positions()).toHaveLength(0);

    // Exchange closed: a 100 x 5 long at the 4,000.00 close pays the skew premium and twice the fee,
    // can't be opened at 10x, can't be liquidated, and closes normally once a live price is back.
    clock = Date.now();
    await expect(praetor.open({ feedId: GOLD, side: "long", margin: tusd(100), leverage: 10, quote: closedPrice(400000n) })).rejects.toThrow(/leverage goes up to 5x/);
    const market = DEFAULT_MARKETS.find((m) => m.feedId === GOLD)!;
    await submit(await praetor.open({ feedId: GOLD, side: "long", margin: tusd(100), leverage: 5, quote: closedPrice(400000n) }));
    const [weekend] = await praetor.positions();
    expect(weekend.datum.entry).toEqual(skewPrice({ mantissa: 400000n, expo: -2 }, 0n, tusd(500), 0n, market.maxLeverage, market.maxOi, true));
    expect(weekend.datum.entry.mantissa).toBeGreaterThan(4_000_000_000n); // above the close: longs pay the premium
    const afterWeekendOpen = await praetor.readPool();
    // -250 reserve + 1.7 after-hours fee (34 bps of 500) - 0.34 to the treasury
    expect(afterWeekendOpen.stable).toBe(afterLiq.stable - 250_000_000n + 1_360_000n);
    await expect(praetor.liquidate(weekend.utxo, closedPrice(200000n))).rejects.toThrow(/Liquidations wait/);
    clock = Date.now();
    await submit(await praetor.close(weekend.utxo, price(400000n)));
    expect(await praetor.positions()).toHaveLength(0);

    // The audit's attack: open at the live close, then close after hours. The live open set the anchor,
    // so the after-hours exit pays for this long's own impact (below the close) instead of collecting it.
    const beforeLive = await praetor.readPool();
    clock = Date.now();
    await submit(await praetor.open({ feedId: GOLD, side: "long", margin: tusd(100), leverage: 5, quote: price(400000n) }));
    expect((await praetor.readPool()).datum.oi.find((e) => e.feedId === GOLD)?.anchor).toBe(tusd(500));
    const [live] = await praetor.positions();
    clock = Date.now();
    await submit(await praetor.close(live.utxo, closedPrice(400000n)));
    const afterAttack = await praetor.readPool();
    const gold = afterAttack.datum.oi.find((e) => e.feedId === GOLD)!;
    expect(gold.long - gold.short).toBe(0n);
    expect(gold.anchor).toBe(tusd(500)); // a close after hours leaves the anchor alone
    // the pool kept 0.4 + 1.36 in fees plus the trader's impact loss and borrow fee: the attacker lost money
    expect(afterAttack.stable - beforeLive.stable).toBeGreaterThan(1_760_000n);
    expect(await praetor.positions()).toHaveLength(0);
  }, 600_000);
});
