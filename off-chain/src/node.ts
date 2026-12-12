// Node-only helpers: environment loading, chain provider, wallet, and the
// devnet network clock. Re-exports the oracle signer (uses node:crypto).
import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { BlockfrostProvider, customNetwork, MeshWallet, type NetworkInput, YaciProvider } from "@meshsdk/core";
import { Address as CstAddress } from "@meshsdk/core-cst";

export * from "./oracle.js";

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

export type ChainProvider = BlockfrostProvider | YaciProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; projectId: string }
  | { kind: "demeter"; url: string };

export type ChainEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  mnemonic: string[];
};

export type EnvResult = { ok: true; env: ChainEnv } | { ok: false; missing: string[] };

/** Demeter's Blockfrost-compatible port; the key rides in the host name, so no header is needed. */
export const demeterUrl = (network: Network, apiKey: string) =>
  `https://${apiKey}.cardano-${network}.blockfrost-m1.dmtr.host/api/v0`;

/**
 * Reads ../.env (network + devnet connection) and .env.local (secrets).
 * Provider precedence: local devnet (INDEXER_URL) → DEMETER_API_KEY → BLOCKFROST_PROJECT_ID.
 */
export function loadEnv(envFiles = ["../.env", ".env.local", ".env"]): EnvResult {
  for (const path of envFiles) if (existsSync(path)) loadDotenv({ path, override: false });

  const network = (process.env.CARDANO_NETWORK ?? "preprod") as Network;
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
  const blockfrost = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();
  const demeter = (process.env.DEMETER_API_KEY ?? "").trim();
  const mnemonic = (process.env.MNEMONIC ?? "").trim();

  const missing: string[] = [];
  if (!(network in NETWORK_IDS)) missing.push("CARDANO_NETWORK (preview|preprod|mainnet)");
  let provider: ProviderConfig | undefined;
  if (indexerUrl) provider = { kind: "yaci", url: indexerUrl, adminUrl: (process.env.YACI_ADMIN_URL ?? "").trim() || undefined };
  else if (demeter) provider = { kind: "demeter", url: demeterUrl(network, demeter) };
  else if (blockfrost) provider = { kind: "blockfrost", projectId: blockfrost };
  else missing.push("DEMETER_API_KEY or BLOCKFROST_PROJECT_ID (or a local devnet: INDEXER_URL)");
  if (!mnemonic) missing.push("MNEMONIC");
  if (missing.length > 0 || !provider) return { ok: false, missing };

  return { ok: true, env: { network, networkId: NETWORK_IDS[network], provider, mnemonic: mnemonic.split(/\s+/) } };
}

export function createProvider(config: ProviderConfig): ChainProvider {
  if (config.kind === "yaci") return config.adminUrl ? new YaciProvider(config.url, config.adminUrl) : new YaciProvider(config.url);
  if (config.kind === "blockfrost") return new BlockfrostProvider(config.projectId);
  return new BlockfrostProvider(config.url);
}

export async function createWallet(env: ChainEnv, provider: ChainProvider): Promise<MeshWallet> {
  const wallet = new MeshWallet({ networkId: env.networkId, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: env.mnemonic } });
  await wallet.init();
  return wallet;
}

/**
 * The network to build for. A public network is known by name; a local devnet
 * is a `customNetwork` whose slot clock is derived from its latest block.
 */
export async function resolveNetwork(env: ChainEnv, provider: ChainProvider): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;
  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0) slotLengthMs = Number(genesis.slot_length) * 1000;
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic)) magic = genesis.network_magic;
  } catch {
    // older indexers have no /genesis: keep the defaults
  }
  const block = await provider.get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) throw new Error("The devnet returned no latest block to derive its slot timing");
  return customNetwork({ name: "devnet", magic, systemStart: time * 1000 - slot * slotLengthMs, slotLengthMs, epochLength });
}

// ---------------------------------------------------------------- server-side dApp helpers

export { addWitnesses, checkSignature } from "@meshsdk/core";

/** bech32 address from the hex bytes a CIP-30 wallet returns. */
/** A wallet address from bech32 or CIP-30 hex, re-encoded so only a real address ever reaches a provider URL. */
export const canonicalAddress = (s: string): string => (s.startsWith("addr") ? CstAddress.fromBech32(s).toBech32() : bech32FromHex(s));

export function bech32FromHex(hex: string): string {
  return CstAddress.fromBytes(hex as never).toBech32();
}

/**
 * A wallet that only knows an address: the payer of a transaction a browser
 * wallet will sign. Builders read its UTxOs and change address; it never signs.
 */
export async function readOnlyWallet(address: string, provider: ChainProvider, networkId: 0 | 1 = 0): Promise<MeshWallet> {
  const wallet = new MeshWallet({ networkId, fetcher: provider, submitter: provider, key: { type: "address", address } });
  await wallet.init();
  return wallet;
}
