"use client";

// App-wide state shared by every /app page: the connected CIP-30 wallet (remembered
// across pages and reloads), the protocol state, and the submit → confirm flow.
import { usePathname } from "next/navigation";
import Link from "next/link";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";

import { api, money, type State, tusd, WAIT_WHY, WalletIcon, Why } from "./shared";
import { type Toast, TxToast } from "./TxToast";

type Cip30 = { signTx(tx: string, partial?: boolean): Promise<string>; getChangeAddress(): Promise<string>; signData(address: string, payload: string): Promise<{ signature: string; key: string }> };
type WalletEntry = { key: string; name: string; icon?: string; enable(): Promise<Cip30>; isEnabled?(): Promise<boolean> };
type Notice = Toast | null;

type Ctx = {
  state: State | null;
  loadError: string;
  wallet: { api: Cip30; address: string; name: string } | null;
  busy: string;
  confirming: { label: string; txHash: string } | null;
  locked: boolean;
  notice: Notice;
  setNotice: (n: Notice) => void;
  refresh: () => Promise<void>;
  run: (label: string, body: Record<string, unknown>) => Promise<void>;
  /** Opens the wallet picker in the app bar. */
  openWallets: () => void;
};

const AppCtx = createContext<Ctx | null>(null);
const WALLET_KEY = "praetor.wallet";

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}

function browserWallets(): WalletEntry[] {
  const c = (globalThis as unknown as { cardano?: Record<string, WalletEntry> }).cardano ?? {};
  return Object.entries(c)
    .filter(([, w]) => w && typeof w.enable === "function" && w.name)
    .map(([key, w]) => ({ ...w, key }));
}

function remembered(): string | null {
  try {
    return localStorage.getItem(WALLET_KEY);
  } catch {
    return null;
  }
}

function remember(key: string | null) {
  try {
    if (key) localStorage.setItem(WALLET_KEY, key);
    else localStorage.removeItem(WALLET_KEY);
  } catch {
    // storage unavailable: the wallet simply is not remembered
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState("");
  const [wallet, setWallet] = useState<Ctx["wallet"]>(null);
  const [wallets, setWallets] = useState<WalletEntry[]>([]);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState<Ctx["confirming"]>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const pathname = usePathname();

  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++seq.current; // a slower, older response must not overwrite a newer one
    try {
      const q = wallet ? `?address=${wallet.address}` : "";
      const next = await api<State>(`/api/state${q}`);
      if (mine !== seq.current) return;
      setState(next);
      setLoadError("");
    } catch (e) {
      if (mine === seq.current) setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [wallet]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 20_000);
    return () => clearInterval(t);
  }, [refresh]);

  const connect = useCallback(async (entry: WalletEntry) => {
    setMenu(false);
    try {
      const a = await entry.enable();
      setWallet({ api: a, address: await a.getChangeAddress(), name: entry.name });
      remember(entry.key);
      setNotice(null);
    } catch (e) {
      setNotice({ kind: "error", title: `Could not connect ${entry.name}`, text: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  // Wallet extensions inject themselves shortly after load; reconnect silently if
  // the user connected before and the wallet still trusts this site.
  useEffect(() => {
    const t = setTimeout(async () => {
      const list = browserWallets();
      setWallets(list);
      const key = remembered();
      const entry = list.find((w) => w.key === key);
      if (entry && (await entry.isEnabled?.().catch(() => false))) connect(entry);
    }, 300);
    return () => clearTimeout(t);
  }, [connect]);

  // Poll until a submitted transaction is indexed, then refresh and unlock.
  useEffect(() => {
    if (!confirming) return;
    const t = setInterval(async () => {
      try {
        const { confirmed } = await api<{ confirmed: boolean }>(`/api/status?tx=${confirming.txHash}`);
        if (!confirmed) return;
        setConfirming(null);
        setNotice({ kind: "ok", title: `${confirming.label} confirmed`, text: "Done. Your balances are up to date.", txHash: confirming.txHash });
        refresh();
      } catch {
        // keep polling
      }
    }, 4_000);
    return () => clearInterval(t);
  }, [confirming, refresh]);

  const run = useCallback(
    async (label: string, body: Record<string, unknown>) => {
      if (!wallet) return setNotice({ kind: "error", title: "No wallet connected", text: "Connect a Cardano wallet set to preprod first." });
      setBusy(label);
      setNotice({ kind: "pending", title: label, text: "Preparing the transaction, then confirm it in your wallet…" });
      try {
        const { tx } = await api<{ tx: string }>("/api/tx", { ...body, address: wallet.address });
        const witness = await wallet.api.signTx(tx, true);
        const { txHash } = await api<{ txHash: string }>("/api/submit", { tx, witness });
        setConfirming({ label, txHash });
        setNotice({ kind: "pending", title: `${label} submitted`, text: "Waiting for the next block (about 20 s)…", txHash });
      } catch (e) {
        setNotice({ kind: "error", title: `${label} failed`, text: e instanceof Error ? e.message : String(e) });
      } finally {
        setBusy("");
      }
    },
    [wallet],
  );

  async function faucet() {
    if (!wallet) return setNotice({ kind: "error", title: "No wallet connected", text: "Connect a wallet to receive test tUSD." });
    setBusy("faucet");
    setNotice({ kind: "pending", title: "Faucet", text: "Sending 1,000 test tUSD…" });
    try {
      const { txHash } = await api<{ txHash: string }>("/api/faucet", { address: wallet.address });
      setConfirming({ label: "1,000 test tUSD", txHash });
      setNotice({ kind: "pending", title: "1,000 test tUSD on the way", text: "Waiting for the next block (about 20 s)…", txHash });
    } catch (e) {
      setNotice({ kind: "error", title: "Faucet failed", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy("");
    }
  }

  const dismiss = useCallback(() => setNotice(null), []);
  const locked = busy !== "" || confirming !== null;
  const ctx: Ctx = { state, loadError, wallet, busy, confirming, locked, notice, setNotice, refresh, run, openWallets: () => setMenu(true) };
  const nav = [
    { href: "/app", label: "Trade" },
    { href: "/app/pool", label: "Pool" },
    { href: "/app/dashboard", label: "Dashboard" },
    { href: "/app/liquidate", label: "Liquidate" },
  ];

  return (
    <AppCtx.Provider value={ctx}>
      <div className="app">
        <header className="appbar">
          <Link className="brand" href="/">
            <img src="/praetor-mark.png" alt="" width={30} height={30} />
            <span>Praetor</span>
          </Link>
          <nav className="appnav" aria-label="App">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} aria-current={pathname === n.href ? "page" : undefined}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="appbar-right">
            <span className="pill">Preprod</span>
            <Why why={locked ? WAIT_WHY : null}>
              <button className="btn ghost" onClick={faucet} disabled={locked}>
                <span className="lg-only">Get test tUSD</span>
                <span className="sm-only">Faucet</span>
              </button>
            </Why>
            {wallet ? (
              <span className="wallet-chip" title={wallet.address}>
                <WalletIcon />
                {state?.wallet ? `${money(tusd(state.wallet.stable))} tUSD` : wallet.name}
              </span>
            ) : (
              <div className="wallet-menu">
                <button className="btn primary icon" onClick={() => setMenu((v) => !v)}>
                  <WalletIcon />
                  <span>
                    Connect<span className="lg-only"> wallet</span>
                  </span>
                </button>
                {menu && (
                  <div className="menu" role="menu">
                    {wallets.length ? (
                      wallets.map((w) => (
                        <button key={w.key} role="menuitem" onClick={() => connect(w)}>
                          {w.icon && <img src={w.icon} alt="" width={20} height={20} />}
                          {w.name}
                        </button>
                      ))
                    ) : (
                      <p className="muted small">Install Lace or Eternl and switch it to preprod.</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>
        {children}
        <footer className="appfooter">
          <div className="appfooter-brand">
            <img src="/praetor-mark.png" alt="" width={28} height={28} />
            <div>
              <strong>Praetor</strong>
              <span>Trade real-world prices with a stablecoin, on Cardano.</span>
            </div>
          </div>
          <nav className="appfooter-links" aria-label="Footer">
            <div>
              <span>App</span>
              <Link href="/app">Trade</Link>
              <Link href="/app/pool">Pool</Link>
              <Link href="/app/dashboard">Dashboard</Link>
              <Link href="/app/liquidate">Liquidate</Link>
            </div>
            <div>
              <span>Project</span>
              <a href="/">Home</a>
              <a href="/#how">How it works</a>
              <a href="/#why">Why Cardano</a>
              <a href="/#markets">Markets</a>
              <a href="/#security">Security</a>
            </div>
            <div>
              <span>On-chain</span>
              {state && (
                <a href={`https://preprod.cardanoscan.io/address/${state.poolAddress}`} target="_blank" rel="noreferrer">Pool on Cardanoscan</a>
              )}
              <a href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">Test ADA faucet</a>
            </div>
          </nav>
          <p className="appfooter-note">
            Cardano preprod testnet, test tokens only.{" "}
            {state?.oracle === "pyth"
              ? "Prices from Pyth Lazer, verified on-chain."
              : "Prices are real market data signed by Praetor's fallback oracle key until Pyth Lazer is connected; oil and food use delayed futures data on testnet."}
          </p>
        </footer>
        <TxToast toast={notice} onClose={dismiss} />
      </div>
    </AppCtx.Provider>
  );
}
