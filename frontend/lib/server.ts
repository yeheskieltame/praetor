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
  demeterUrl,
  fetchPrice,
  type MarketPrice,
  type ProviderConfig,
  readOnlyWallet,
  signPrice,
} from "praetor-off-chain/node";

const NETWORK = "preprod" as const;

function env(name: string): string {
  const v = (process.env[name] ?? "").trim();
  if (!v) throw new Error(`${name} is not set (see frontend/.env.example)`);
  return v;
}

/** Demeter's Blockfrost port when its key is set, otherwise Blockfrost itself. */
function providerConfig(): ProviderConfig {
  const demeter = (process.env.DEMETER_API_KEY ?? "").trim();
  if (demeter) return { kind: "demeter", url: demeterUrl(NETWORK, demeter) };
  return { kind: "blockfrost", projectId: env("BLOCKFROST_PROJECT_ID") };
}

let provider: ChainProvider | undefined;
export function chain(): ChainProvider {
  provider ??= createProvider(providerConfig());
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

// ------------------------------------------------------------ pending transactions
// Blockfrost indexes a submitted transaction ~20 s after it lands. Until then
// its inputs still look unspent, so the next action would reuse them and fail
// with "All inputs are spent". We remember what every submitted tx spends.

const PENDING_MS = 5 * 60_000;
const pending = new Map<string, number>(); // "txHash#index" -> expiry
const builtInputs = new Map<string, string[]>(); // built tx hash -> its inputs

function isPending(ref: string): boolean {
  const until = pending.get(ref);
  if (until === undefined) return false;
  if (Date.now() > until) {
    pending.delete(ref);
    return false;
  }
  return true;
}

export function rememberBuilt(txHash: string, inputs: { txHash: string; outputIndex: number }[]) {
  builtInputs.set(txHash, inputs.map((i) => `${i.txHash}#${i.outputIndex}`));
  if (builtInputs.size > 500) builtInputs.delete(builtInputs.keys().next().value as string);
}

export function markSubmitted(txHash: string) {
  for (const ref of builtInputs.get(txHash) ?? []) pending.set(ref, Date.now() + PENDING_MS);
  builtInputs.delete(txHash);
}

/** A Praetor client whose payer is the browser wallet's address (read-only). */
export async function praetorFor(address: string): Promise<Praetor> {
  const wallet = await readOnlyWallet(address, chain());
  return new Praetor({ provider: chain(), network: NETWORK, wallet, deployment: getDeployment(), isPending });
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
 * input the transaction spends (a signature is single-use). When the exchange is
 * closed the quote is the last close, flagged closed, and the validator prices
 * the trade from the pool's skew. Fails only when a 24/7 source is down.
 */
export function quoteFor(feedId: number) {
  return async (nonce: { txHash: string; outputIndex: number }) => {
    const p = await fetchPrice(feedId);
    return signPrice(env("ORACLE_SIGNER_SEED"), p.source === "pyth" ? p : attestPrice(p), nonce);
  };
}

// ------------------------------------------------------------ faucet

const lastDrip = new Map<string, number>();
const hourly: number[] = [];
export const FAUCET_AMOUNT = 1_000_000_000n; // 1,000 tUSD

// The faucet wallet also pays the keeper's network fees, so drips are limited per
// address, per IP and per hour. simplification: in-memory per instance; a shared store
// (or splitting faucet and keeper wallets) if this ever guards more than test ADA.
export async function drip(address: string, ip: string): Promise<string> {
  const now = Date.now();
  while (hourly.length && now - hourly[0] > 3_600_000) hourly.shift();
  if (hourly.length >= 60) throw new Error("The faucet is busy. Try again in a few minutes.");
  for (const k of [address, `ip:${ip}`]) {
    if (now - (lastDrip.get(k) ?? 0) < 10 * 60_000) throw new Error("You got test tUSD less than 10 minutes ago");
  }
  // claimed before the await so parallel requests can't race past the limit; released if the drip fails
  lastDrip.set(address, now);
  lastDrip.set(`ip:${ip}`, now);
  hourly.push(now);
  try {
    const wallet = await createWallet(
      { network: NETWORK, networkId: 0, provider: providerConfig(), mnemonic: env("FAUCET_MNEMONIC").split(/\s+/) },
      chain(),
    );
    const praetor = new Praetor({ provider: chain(), network: NETWORK, wallet, deployment: getDeployment(), isPending });
    const built = await praetor.faucet(FAUCET_AMOUNT, address);
    rememberBuilt(built.txHash, built.inputs);
    await built.sign();
    await built.submit();
    markSubmitted(built.txHash);
    return built.txHash;
  } catch (e) {
    lastDrip.delete(address);
    lastDrip.delete(`ip:${ip}`);
    hourly.splice(hourly.indexOf(now), 1);
    throw e;
  }
}

/** JSON with bigints as strings. */
export function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v)), {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
}

/** Turn ledger / provider errors into one sentence a person can act on. */
function friendlyError(e: unknown): string {
  const raw = e instanceof Error ? `${e.message} ${JSON.stringify((e as Error & { cause?: unknown }).cause ?? "")}` : String(e);
  if (/All inputs are spent|BadInputsUTxO|already been included/.test(raw)) {
    return "Your previous transaction is still being confirmed. Wait about 20 seconds and try again.";
  }
  if (/market closed/.test(raw)) return (raw.match(/market closed[^"\\]*/)?.[0] ?? "This market is closed right now.").replace(/^m/, "M");
  if (/OutsideValidityIntervalUTxO/.test(raw)) return "The price quote expired before the transaction landed. Try again.";
  if (/InsufficientFunds|not enough|Insufficient/i.test(raw)) return "Your wallet does not hold enough tADA or tUSD for this.";
  if (/declined|cancel|rejected/i.test(raw)) return "The transaction was not signed.";
  const short = e instanceof Error ? e.message : String(e);
  return short.length > 240 ? `${short.slice(0, 240)}…` : short;
}

export function errorJson(e: unknown, status = 400) {
  return json({ error: friendlyError(e) }, { status });
}
