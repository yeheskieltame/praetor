// Server-only: chain provider, deployment, oracle signing and transaction
// building. Keys (Blockfrost, oracle signer, faucet wallet) never reach the
// browser; the browser only signs the transactions built here.
import "server-only";

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { type Deployment, deploymentFromJson, Praetor } from "praetor-off-chain";
import {
  attestPrice,
  type ChainProvider,
  createProvider,
  createWallet,
  fetchPrice,
  type MarketPrice,
  readOnlyWallet,
  signPrice,
} from "praetor-off-chain/node";

export const NETWORK = "preprod" as const;

function env(name: string): string {
  const v = (process.env[name] ?? "").trim();
  if (!v) throw new Error(`${name} is not set (see frontend/.env.example)`);
  return v;
}

let provider: ChainProvider | undefined;
export function chain(): ChainProvider {
  provider ??= createProvider({ kind: "blockfrost", projectId: env("BLOCKFROST_PROJECT_ID") });
  return provider;
}

let deployment: Deployment | undefined;
export function getDeployment(): Deployment {
  if (deployment) return deployment;
  const inline = (process.env.PRAETOR_DEPLOYMENT ?? "").trim();
  if (inline) return (deployment = deploymentFromJson(inline));
  const candidates = [join(process.cwd(), "deployment.json"), join(process.cwd(), "..", "deployments", `${NETWORK}.json`)];
  const file = candidates.find((f) => existsSync(f));
  if (!file) throw new Error("No deployment found: run `just -f off-chain/Justfile deploy` first");
  return (deployment = deploymentFromJson(readFileSync(file, "utf8")));
}

/** A Praetor client whose payer is the browser wallet's address (read-only). */
export async function praetorFor(address: string): Promise<Praetor> {
  const wallet = await readOnlyWallet(address, chain());
  return new Praetor({ provider: chain(), network: NETWORK, wallet, deployment: getDeployment() });
}

// ------------------------------------------------------------ prices

const cache = new Map<number, { at: number; price: MarketPrice | null; error?: string }>();
const PRICE_TTL_MS = 15_000;

export async function marketPrice(feedId: number) {
  const hit = cache.get(feedId);
  if (hit && Date.now() - hit.at < PRICE_TTL_MS) return hit;
  try {
    const entry = { at: Date.now(), price: await fetchPrice(feedId) };
    cache.set(feedId, entry);
    return entry;
  } catch (e) {
    const entry = { at: Date.now(), price: null, error: e instanceof Error ? e.message : String(e) };
    cache.set(feedId, entry);
    return entry;
  }
}

/**
 * Quote callback for a trade: fetches the price and signs it for the exact pool
 * input the transaction spends (a signature is single-use). Fails when the
 * market is closed.
 */
export function quoteFor(feedId: number) {
  return async (nonce: { txHash: string; outputIndex: number }) => {
    const p = await fetchPrice(feedId);
    return signPrice(env("ORACLE_SIGNER_SEED"), p.source === "pyth" ? p : attestPrice(p), nonce);
  };
}

// ------------------------------------------------------------ faucet

const lastDrip = new Map<string, number>();
export const FAUCET_AMOUNT = 1_000_000_000n; // 1,000 tUSD

export async function drip(address: string): Promise<string> {
  const last = lastDrip.get(address) ?? 0;
  if (Date.now() - last < 10 * 60_000) throw new Error("This address got test tUSD less than 10 minutes ago");
  const wallet = await createWallet(
    { network: NETWORK, networkId: 0, provider: { kind: "blockfrost", projectId: env("BLOCKFROST_PROJECT_ID") }, mnemonic: env("FAUCET_MNEMONIC").split(/\s+/) },
    chain(),
  );
  const praetor = new Praetor({ provider: chain(), network: NETWORK, wallet, deployment: getDeployment() });
  const built = await praetor.faucet(FAUCET_AMOUNT, address);
  await built.sign();
  await built.submit();
  lastDrip.set(address, Date.now());
  return built.txHash;
}

/** JSON with bigints as strings. */
export function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v)), {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
}

export function errorJson(e: unknown, status = 400) {
  return json({ error: e instanceof Error ? e.message : String(e) }, { status });
}
