// Talks to a running Praetor app (the same /api routes the browser uses) and signs
// with the agent owner's own wallet. The seed phrase stays in this process: only
// unsigned transactions come in and only witness sets go out.
import { MeshWallet } from "@meshsdk/core";

import type { ApiMarket, ApiPosition } from "./risk.ts";

export type State = {
  poolAddress: string;
  oracle: "signed" | "pyth";
  pool: { stable: string; shares: string; reserved: string };
  positions: ApiPosition[];
  markets: (ApiMarket & { maxLeverage: number; maintMarginBps: number; borrowBpsPerDay: number; delayed?: boolean; change24h?: number | null })[];
  wallet: { address: string; lovelace: string; stable: string; shares: string; owner: string } | null;
};

export class PraetorClient {
  readonly api: string;
  private readonly mnemonic: string[];
  private wallet?: Promise<MeshWallet>;

  /** Where liquidation fees go; unset means the signer's own change. */
  readonly payTo?: string;
  /** Set when the signer is a shared keeper: then liquidating needs a payTo. */
  readonly needsPayTo: boolean;

  constructor(api: string, mnemonic: string, opts: { payTo?: string; needsPayTo?: boolean } = {}) {
    this.api = api.replace(/\/+$/, "");
    this.payTo = opts.payTo;
    this.needsPayTo = !!opts.needsPayTo;
    this.mnemonic = mnemonic.trim() ? mnemonic.trim().split(/\s+/) : [];
  }

  get canSign() {
    return this.mnemonic.length > 0;
  }

  private signer(): Promise<MeshWallet> {
    if (!this.canSign) throw new Error("No wallet: set PRAETOR_MNEMONIC (a preprod test wallet) to liquidate");
    this.wallet ??= (async () => {
      const w = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words: this.mnemonic } });
      await w.init();
      return w;
    })();
    return this.wallet;
  }

  async address(): Promise<string | null> {
    return this.canSign ? (await this.signer()).getChangeAddress() : null;
  }

  private async call<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(this.api + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(data.error ?? `${path} failed (${res.status})`);
    return data;
  }

  async state(): Promise<State> {
    const address = await this.address();
    return this.call<State>(`/api/state${address ? `?address=${address}` : ""}`);
  }

  /** Builds the liquidation (with a fresh oracle price) on the app, signs here, submits. */
  async liquidate(ref: string): Promise<string> {
    if (this.needsPayTo && !this.payTo) throw new Error("Add ?payout=addr_test1... (your preprod address) to the MCP server URL so the fee has somewhere to go");
    const address = await this.address();
    const { tx } = await this.call<{ tx: string }>("/api/tx", { action: "liquidate", ref, address, payTo: this.payTo });
    const witness = await (await this.signer()).signTx(tx, true, false);
    const { txHash } = await this.call<{ txHash: string }>("/api/submit", { tx, witness });
    return txHash;
  }

  async confirmed(txHash: string): Promise<boolean> {
    return (await this.call<{ confirmed: boolean }>(`/api/status?tx=${txHash}`)).confirmed;
  }
}
