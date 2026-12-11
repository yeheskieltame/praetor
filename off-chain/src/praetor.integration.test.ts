import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { resolveNetwork } from "./node.js";
import { signPrice, verificationKeyFromSeed } from "./oracle.js";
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
    const praetor = new Praetor({ provider, network, wallet, deployment });

    const pool0 = await praetor.readPool();
    expect(pool0.stable).toBe(tusd(1_000));
    expect(pool0.datum.shares).toBe(tusd(1_000));

    const price = (mantissa: bigint) => (nonce: { txHash: string; outputIndex: number }) =>
      signPrice(ORACLE_SEED, { feedId: GOLD, mantissa, expo: -2, timestampMs: BigInt(Date.now()) }, nonce);
    const submit = async (built: { sign(): Promise<unknown>; submit(): Promise<unknown>; txHash: string }) => {
      await built.sign();
      await built.submit();
      await confirm(built.txHash);
    };

    // Long 100 tUSD × 5 at 4000.00, close at 4400.00 (+10%).
    await submit(await praetor.open({ feedId: GOLD, side: "long", margin: tusd(100), leverage: 5, quote: price(400000n) }));
    const afterOpen = await praetor.readPool();
    expect(afterOpen.stable).toBe(750_400_000n);
    expect(afterOpen.datum.reserved).toBe(tusd(250));
    const [long] = await praetor.positions();
    expect(long.datum.side).toBe("long");

    await submit(await praetor.close(long.utxo, price(440000n)));
    const afterClose = await praetor.readPool();
    expect(afterClose.stable).toBe(950_800_000n);
    expect(afterClose.datum.reserved).toBe(0n);

    // Short 100 × 5 at 4000.00; gold rallies to 4600.00 (+15%) → liquidatable.
    await submit(await praetor.open({ feedId: GOLD, side: "short", margin: tusd(100), leverage: 5, quote: price(400000n) }));
    const [short] = await praetor.positions();
    await submit(await praetor.liquidate(short.utxo, price(460000n)));
    const afterLiq = await praetor.readPool();
    // 950.8 − 250 reserve + 0.4 fee, then + 350 − 25 equity returned to the pool.
    expect(afterLiq.stable).toBe(1_026_200_000n);
    expect(await praetor.positions()).toHaveLength(0);
  }, 600_000);
});
