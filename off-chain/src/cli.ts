// Praetor command line. Reads ../.env and .env.local (see .env.example).
//
//   npx tsx src/cli.ts status
//   npx tsx src/cli.ts deploy                         # writes ../deployments/<network>.json
//   npx tsx src/cli.ts price <feedId>
//   npx tsx src/cli.ts faucet <address> <tUSD>
//   npx tsx src/cli.ts deposit <tUSD> | withdraw <shares>
//   npx tsx src/cli.ts open <feedId> <long|short> <margin tUSD> <leverage>
//   npx tsx src/cli.ts positions
//   npx tsx src/cli.ts close <txHash#index> | liquidate <txHash#index>
//   npx tsx src/cli.ts keeper [intervalSeconds]       # liquidates unhealthy positions
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { hasBundledBlueprint } from "./blueprint.js";
import { isLiquidatable, pnl } from "./math.js";
import { attestPrice, createProvider, createWallet, fetchPrice, loadEnv, resolveNetwork, signPrice, verificationKeyFromSeed } from "./node.js";
import { TxBuilder } from "@meshsdk/core";

import { DEFAULT_MARKETS, deploymentFromJson, deploymentToJson, Praetor, publishReference } from "./praetor.js";

const TUSD = 1_000_000n;
const toUnits = (s: string) => BigInt(Math.round(Number(s) * 1_000_000));
const fmt = (n: bigint) => (Number(n) / Number(TUSD)).toLocaleString("en-US", { maximumFractionDigits: 6 });

async function setup() {
  const loaded = loadEnv();
  if (!loaded.ok) {
    console.error("Missing configuration (see .env.example):");
    for (const m of loaded.missing) console.error(`  - ${m}`);
    process.exit(1);
  }
  const { env } = loaded;
  const provider = createProvider(env.provider);
  const wallet = await createWallet(env, provider);
  const network = await resolveNetwork(env, provider);
  const name = env.provider.kind === "yaci" ? "devnet" : env.network;
  const file = `../deployments/${name}.json`;
  return { env, provider, wallet, network, file };
}

function oracleSeed(): string {
  const seed = (process.env.ORACLE_SIGNER_SEED ?? "").trim();
  if (!seed) throw new Error("ORACLE_SIGNER_SEED (32 bytes hex) is required for the signed oracle");
  return seed;
}

/** A quote callback: fetch a market price and sign it for the pool input being spent. */
const quoteFor = (feedId: number) => async (nonce: { txHash: string; outputIndex: number }) => {
  const p = await fetchPrice(feedId);
  return signPrice(oracleSeed(), p.source === "pyth" ? p : attestPrice(p), nonce);
};

async function load() {
  const s = await setup();
  if (!existsSync(s.file)) throw new Error(`${s.file} not found: run \`deploy\` first`);
  const deployment = deploymentFromJson(readFileSync(s.file, "utf8"));
  return { ...s, praetor: new Praetor({ provider: s.provider, network: s.network, wallet: s.wallet, deployment }) };
}

async function submit(built: { sign(): Promise<unknown>; submit(): Promise<unknown>; txHash: string }) {
  await built.sign();
  await built.submit();
  console.log(`submitted ${built.txHash}`);
  return built.txHash;
}

/**
 * Wait until `txHash` is on-chain AND the provider's address index shows its
 * outputs at `address`: Blockfrost's address UTxO view lags the tx view, and
 * building on a stale view selects inputs that are already spent.
 */
async function waitFor(
  provider: { fetchUTxOs(h: string): Promise<unknown[]>; fetchAddressUTxOs(a: string): Promise<{ input: { txHash: string } }[]> },
  txHash: string,
  address?: string,
) {
  for (let i = 0; i < 180; i++) {
    try {
      const onChain = (await provider.fetchUTxOs(txHash)).length > 0;
      const indexed = !address || (await provider.fetchAddressUTxOs(address)).some((u) => u.input.txHash === txHash);
      if (onChain && indexed) return;
    } catch {
      // not yet indexed
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`${txHash} not confirmed`);
}

function parseRef(s: string) {
  const [txHash, ix] = s.split("#");
  return { txHash, outputIndex: Number(ix ?? 0) };
}

async function findPosition(praetor: Praetor, refStr: string) {
  const r = parseRef(refStr);
  const p = (await praetor.positions()).find((x) => x.utxo.input.txHash === r.txHash && x.utxo.input.outputIndex === r.outputIndex);
  if (!p) throw new Error(`position ${refStr} not found`);
  return p;
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd ?? "status") {
    case "status": {
      console.log(`blueprint bundled: ${hasBundledBlueprint()}`);
      const env = loadEnv();
      console.log(env.ok ? `environment ready (${env.env.network}, ${env.env.provider.kind})` : `missing: ${env.missing.join(", ")}`);
      return;
    }
    case "deploy": {
      const s = await setup();
      const deployment = await Praetor.deploy({
        provider: s.provider,
        network: s.network,
        wallet: s.wallet,
        networkId: s.env.networkId,
        oracle: { kind: "signed", vk: verificationKeyFromSeed(oracleSeed()) },
        markets: DEFAULT_MARKETS,
        initialLiquidity: 10_000n * TUSD,
        faucetSupply: 1_000_000_000n * TUSD,
        applyDelayMs: 600_000,
        onTx: async (h) => {
          console.log(`  tx ${h}`);
          await waitFor(s.provider, h, await s.wallet.getChangeAddress());
        },
      });
      mkdirSync("../deployments", { recursive: true });
      writeFileSync(s.file, deploymentToJson(deployment));
      console.log(`deployed → ${s.file}`);
      return;
    }
    case "publish-ref": {
      const { provider, network, wallet, file, praetor } = await load();
      const built = await publishReference({ builder: new TxBuilder({ network, provider }), wallet, deployment: praetor.deployment });
      const hash = await submit(built);
      await waitFor(provider, hash);
      const out = (await provider.fetchUTxOs(hash)).find((u) => u.output.scriptRef);
      if (!out) throw new Error("reference output not found");
      const next = { ...praetor.deployment, pool: { ...praetor.deployment.pool, refScript: { txHash: hash, outputIndex: out.input.outputIndex } } };
      writeFileSync(file, deploymentToJson(next));
      console.log(`reference script now at ${hash}#${out.input.outputIndex}`);
      return;
    }
    case "price": {
      const p = await fetchPrice(Number(args[0]));
      console.log(`${p.feedId}: ${Number(p.mantissa) * 10 ** p.expo} (${p.source}, ${new Date(Number(p.timestampMs)).toISOString()})`);
      return;
    }
    case "faucet": {
      const { praetor } = await load();
      await submit(await praetor.faucet(toUnits(args[1]), args[0]));
      return;
    }
    case "deposit": {
      const { praetor } = await load();
      await submit(await praetor.deposit(toUnits(args[0])));
      return;
    }
    case "withdraw": {
      const { praetor } = await load();
      await submit(await praetor.withdraw(toUnits(args[0])));
      return;
    }
    case "open": {
      const { praetor } = await load();
      const [feed, side, margin, lev] = args;
      if (side !== "long" && side !== "short") throw new Error("side must be long or short");
      await submit(await praetor.open({ feedId: Number(feed), side, margin: toUnits(margin), leverage: Number(lev), quote: quoteFor(Number(feed)) }));
      return;
    }
    case "positions": {
      const { praetor } = await load();
      for (const { utxo, datum } of await praetor.positions()) {
        console.log(`${utxo.input.txHash}#${utxo.input.outputIndex}  ${datum.side} feed ${datum.feedId}  margin ${fmt(datum.margin)}  notional ${fmt(datum.notional)}`);
      }
      return;
    }
    case "close":
    case "liquidate": {
      const { praetor } = await load();
      const pos = await findPosition(praetor, args[0]);
      const quote = quoteFor(pos.datum.feedId);
      await submit(cmd === "close" ? await praetor.close(pos.utxo, quote) : await praetor.liquidate(pos.utxo, quote));
      return;
    }
    case "keeper": {
      const { praetor } = await load();
      const every = Number(args[0] ?? 0);
      do {
        const open = await praetor.positions().catch((e) => (console.error(String(e)), []));
        for (const pos of open) {
          const price = await fetchPrice(pos.datum.feedId).catch(() => null);
          if (!price) continue;
          const move = pnl(pos.datum.side, pos.datum.notional, pos.datum.entry, price);
          if (isLiquidatable(pos.datum.margin, move, pos.datum.notional, pos.datum.maintMarginBps)) {
            console.log(`liquidating ${pos.utxo.input.txHash}#${pos.utxo.input.outputIndex}`);
            await submit(await praetor.liquidate(pos.utxo, quoteFor(pos.datum.feedId))).catch((e) => console.error(String(e)));
          }
        }
        if (every > 0) await new Promise((r) => setTimeout(r, every * 1000));
      } while (every > 0);
      return;
    }
    default:
      console.error(`unknown command: ${cmd}`);
      process.exit(1);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  // Ledger / provider refusals carry the reason in `cause`.
  const cause = e instanceof Error ? (e as Error & { cause?: unknown }).cause : undefined;
  if (cause) console.error(String(typeof cause === "string" ? cause : JSON.stringify(cause)).replace(/\\+"/g, '"').slice(0, 2000));
  process.exit(1);
});
