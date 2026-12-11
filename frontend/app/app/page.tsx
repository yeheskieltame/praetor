"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { GROUPS, type MarketInfo } from "@/lib/markets";

// ------------------------------------------------------------ API shapes (bigints arrive as strings)

type Quote = { at: number; price: { mantissa: string; expo: number; timestampMs: string; source: "pyth" | "public" } | null; error?: string };
type Market = { feedId: number; maxLeverage: number; maintMarginBps: number; openFeeBps: number; maxGainBps: number; enabled: boolean; info: MarketInfo | null; quote: Quote };
type Position = { ref: string; owner: string; feedId: number; side: "long" | "short"; entry: { mantissa: string; expo: number }; notional: string; margin: string; reserve: string; maintMarginBps: number };
type State = {
  poolAddress: string;
  oracle: "signed" | "pyth";
  minMargin: string;
  pool: { stable: string; shares: string; reserved: string };
  positions: Position[];
  markets: Market[];
  wallet: { address: string; lovelace: string; stable: string; shares: string; owner: string } | null;
};

type Cip30 = { signTx(tx: string, partial?: boolean): Promise<string>; getChangeAddress(): Promise<string> };
type WalletEntry = { key: string; name: string; icon?: string; enable(): Promise<Cip30> };

const TUSD = 1_000_000;
const tusd = (s: string | number) => Number(s) / TUSD;
const money = (n: number, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const priceOf = (p: { mantissa: string; expo: number }) => Number(p.mantissa) * 10 ** p.expo;
const OPEN_MS = 120_000; // the fallback signer refuses older source prices

function isOpen(q: Quote) {
  return !!q.price && Date.now() - Number(q.price.timestampMs) < OPEN_MS;
}

function browserWallets(): WalletEntry[] {
  const c = (globalThis as unknown as { cardano?: Record<string, WalletEntry> }).cardano ?? {};
  return Object.entries(c)
    .filter(([, w]) => w && typeof w.enable === "function" && w.name)
    .map(([key, w]) => ({ ...w, key }));
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export default function Home() {
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState("");
  const [wallet, setWallet] = useState<{ api: Cip30; address: string; name: string } | null>(null);
  const [wallets, setWallets] = useState<WalletEntry[]>([]);
  const [feedId, setFeedId] = useState<number | null>(null);
  const [side, setSide] = useState<"long" | "short">("long");
  const [margin, setMargin] = useState("100");
  const [leverage, setLeverage] = useState(3);
  const [lpAmount, setLpAmount] = useState("");
  const [busy, setBusy] = useState("");
  // A submitted transaction we wait for before allowing the next action.
  const [confirming, setConfirming] = useState<{ label: string; txHash: string } | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const q = wallet ? `?address=${wallet.address}` : "";
      setState(await api<State>(`/api/state${q}`));
      setLoadError("");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [wallet]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 20_000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    const t = setTimeout(() => setWallets(browserWallets()), 300);
    return () => clearTimeout(t);
  }, []);

  // Poll until the submitted transaction is indexed, then refresh and unlock.
  useEffect(() => {
    if (!confirming) return;
    const t = setInterval(async () => {
      try {
        const { confirmed } = await api<{ confirmed: boolean }>(`/api/status?tx=${confirming.txHash}`);
        if (!confirmed) return;
        setConfirming(null);
        setNotice({ kind: "ok", text: `${confirming.label} confirmed on-chain.` });
        refresh();
      } catch {
        // keep polling
      }
    }, 4_000);
    return () => clearInterval(t);
  }, [confirming, refresh]);

  const locked = busy !== "" || confirming !== null;

  const markets = state?.markets ?? [];
  const selected = markets.find((m) => m.feedId === feedId) ?? markets.find((m) => isOpen(m.quote)) ?? markets[0];
  const livePrice = selected?.quote.price ? priceOf(selected.quote.price) : null;

  const preview = useMemo(() => {
    if (!selected || livePrice === null) return null;
    const m = Number(margin) || 0;
    const notional = m * leverage;
    const lossToLiq = (m - (notional * selected.maintMarginBps) / 10_000) / notional;
    return {
      notional,
      fee: (notional * selected.openFeeBps) / 10_000,
      maxGain: (notional * selected.maxGainBps) / 10_000,
      liq: side === "long" ? livePrice * (1 - lossToLiq) : livePrice * (1 + lossToLiq),
    };
  }, [selected, livePrice, margin, leverage, side]);

  async function connect(entry: WalletEntry) {
    try {
      const a = await entry.enable();
      setWallet({ api: a, address: await a.getChangeAddress(), name: entry.name });
      setNotice(null);
    } catch (e) {
      setNotice({ kind: "error", text: `Could not connect ${entry.name}: ${e instanceof Error ? e.message : e}` });
    }
  }

  async function run(label: string, body: Record<string, unknown>) {
    if (!wallet) return setNotice({ kind: "error", text: "Connect a Cardano wallet set to preprod first." });
    setBusy(label);
    setNotice(null);
    try {
      const { tx } = await api<{ tx: string }>("/api/tx", { ...body, address: wallet.address });
      const witness = await wallet.api.signTx(tx, true);
      const { txHash } = await api<{ txHash: string }>("/api/submit", { tx, witness });
      setConfirming({ label, txHash });
      setNotice({ kind: "ok", text: `${label} submitted. Waiting for the block (about 20 s)… Transaction ${txHash.slice(0, 12)}…` });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy("");
    }
  }

  async function faucet() {
    if (!wallet) return setNotice({ kind: "error", text: "Connect a wallet to receive test tUSD." });
    setBusy("faucet");
    try {
      const { txHash } = await api<{ txHash: string }>("/api/faucet", { address: wallet.address });
      setConfirming({ label: "Faucet: 1,000 test tUSD", txHash });
      setNotice({ kind: "ok", text: "1,000 test tUSD are on the way to your wallet (about 20 s)." });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy("");
    }
  }

  const poolStable = state ? tusd(state.pool.stable) : 0;
  const reserved = state ? tusd(state.pool.reserved) : 0;
  const nav = poolStable + reserved;
  const sharePrice = state && Number(state.pool.shares) > 0 ? nav / tusd(state.pool.shares) : 1;
  const mine = (state?.positions ?? []).filter((p) => !state?.wallet || p.owner === state.wallet.owner);
  const others = (state?.positions ?? []).filter((p) => state?.wallet && p.owner !== state.wallet.owner);

  return (
    <main className="shell">
      <header className="top">
        <a className="wordmark" href="/"><img src="/praetor-mark.png" alt="" width={34} height={34} />Praetor</a>
        <p className="tagline">Go long or short on coffee, wheat, gold, oil and stock indices with a stablecoin, settled on Cardano.</p>
        <div className="top-actions">
          <span className="net">Cardano preprod</span>
          <button className="btn" onClick={faucet} disabled={locked}>Get 1,000 test tUSD</button>
          {wallet ? (
            <span className="btn" title={wallet.address}>{wallet.name}: {state?.wallet ? `${money(tusd(state.wallet.stable))} tUSD` : "…"}</span>
          ) : wallets.length ? (
            wallets.map((w) => (
              <button key={w.key} className="btn btn-primary" onClick={() => connect(w)}>Connect {w.name}</button>
            ))
          ) : (
            <span className="small muted">Install a CIP-30 wallet (Lace, Eternl) set to preprod</span>
          )}
        </div>
      </header>

      {loadError && <p className="notice error">Could not load the market: {loadError}</p>}
      {notice && <p className={`notice ${notice.kind}`} role="status">{notice.text}</p>}

      <div className="grid">
        <section aria-label="Markets">
          {GROUPS.map((g) => {
            const rows = markets.filter((m) => m.info?.group === g);
            if (!rows.length) return null;
            return (
              <div className="board-group" key={g}>
                <h3>{g}</h3>
                {rows.map((m) => {
                  const open = isOpen(m.quote);
                  const p = m.quote.price ? priceOf(m.quote.price) : null;
                  return (
                    <button key={m.feedId} className="row" aria-pressed={selected?.feedId === m.feedId} onClick={() => setFeedId(m.feedId)}>
                      <span className={`lamp ${open ? "on" : ""}`} aria-label={open ? "Market open" : "Market closed"} />
                      <span>
                        <span className="row-name">{m.info?.name ?? `Feed ${m.feedId}`}</span>
                        <br />
                        <span className="row-sub">{m.info?.unit} · up to {m.maxLeverage}×</span>
                      </span>
                      <span>
                        <span className="row-price">{p === null ? "—" : money(p, m.info?.digits ?? 2)}</span>
                        <br />
                        <span className="row-meta">{open ? (m.quote.price?.source === "pyth" ? "Pyth" : "Live") : "Closed"}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </section>

        <aside className="ticket" aria-label="Trade">
          {selected ? (
            <>
              <h2>{selected.info?.name}</h2>
              <p className="muted small" style={{ margin: 0 }}>
                {livePrice === null ? "No price yet" : `${money(livePrice, selected.info?.digits ?? 2)} ${selected.info?.unit}`}
              </p>
              <div className="sides" role="group" aria-label="Direction">
                <button className="side long" aria-pressed={side === "long"} onClick={() => setSide("long")}>Long</button>
                <button className="side short" aria-pressed={side === "short"} onClick={() => setSide("short")}>Short</button>
              </div>
              <label htmlFor="margin">Margin (tUSD)</label>
              <input id="margin" className="input" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} />
              <label htmlFor="lev">Leverage: {leverage}×</label>
              <input id="lev" type="range" min={1} max={selected.maxLeverage} value={Math.min(leverage, selected.maxLeverage)} onChange={(e) => setLeverage(Number(e.target.value))} />
              {preview && (
                <dl className="facts">
                  <dt>Position size</dt><dd>{money(preview.notional)} tUSD</dd>
                  <dt>Opening fee</dt><dd>{money(preview.fee)} tUSD</dd>
                  <dt>Most you can win</dt><dd>{money(preview.maxGain)} tUSD</dd>
                  <dt>Liquidated near</dt><dd>{money(preview.liq, selected.info?.digits ?? 2)}</dd>
                </dl>
              )}
              <button
                className="btn btn-primary"
                disabled={locked || !isOpen(selected.quote) || !selected.enabled}
                onClick={() => run(`Open ${side}`, { action: "open", feedId: selected.feedId, side, margin, leverage: Math.min(leverage, selected.maxLeverage) })}
              >
                {busy.startsWith("Open") ? "Waiting for your wallet…" : confirming ? "Confirming previous transaction…" : !isOpen(selected.quote) ? "Market closed" : `Open ${side} ${selected.info?.name ?? ""}`}
              </button>
              {selected.info?.hedge && side === "long" && (
                <p className="hedge">{selected.info.hedge} use a long position to lock in today&apos;s price: if it rises, the gain offsets what they pay suppliers.</p>
              )}
            </>
          ) : (
            <p className="muted">Loading markets…</p>
          )}
        </aside>
      </div>

      <section className="section" aria-label="Positions">
        <h2>{state?.wallet ? "Your positions" : "Open positions"}</h2>
        <PositionsTable positions={mine} markets={markets} busy={locked ? "locked" : ""} onAction={(ref, action) => run(action === "close" ? "Close" : "Liquidation", { action, ref })} canClose={!!state?.wallet} />
        {others.length > 0 && (
          <>
            <h2 style={{ marginTop: 24 }}>Other traders</h2>
            <PositionsTable positions={others} markets={markets} busy={locked ? "locked" : ""} onAction={(ref) => run("Liquidation", { action: "liquidate", ref })} canClose={false} />
          </>
        )}
      </section>

      <section className="section" aria-label="Liquidity pool">
        <h2>Liquidity pool</h2>
        <p className="muted small" style={{ maxWidth: "70ch" }}>
          The pool is every trader&apos;s counterparty. Liquidity providers earn the trading fees and the losses of traders, and pay out their gains.
        </p>
        <div className="pool">
          <div><div className="stat-value">{money(nav)}</div><div className="stat-label">Pool value (tUSD)</div></div>
          <div><div className="stat-value">{money(reserved)}</div><div className="stat-label">Set aside for open positions</div></div>
          <div><div className="stat-value">{money(sharePrice, 4)}</div><div className="stat-label">tUSD per pool share</div></div>
          {state?.wallet && <div><div className="stat-value">{money(tusd(state.wallet.shares))}</div><div className="stat-label">Your pool shares</div></div>}
        </div>
        <div className="inline-form">
          <input className="input" inputMode="decimal" placeholder="Amount" value={lpAmount} onChange={(e) => setLpAmount(e.target.value)} aria-label="Amount" />
          <button className="btn btn-primary" disabled={locked} onClick={() => run("Deposit", { action: "deposit", amount: lpAmount })}>Deposit tUSD</button>
          <button className="btn" disabled={locked} onClick={() => run("Withdrawal", { action: "withdraw", shares: lpAmount })}>Withdraw shares</button>
        </div>
      </section>

      <footer className="foot">
        <p>
          Testnet only. {state?.oracle === "pyth"
            ? "Prices come from Pyth Lazer and are verified on-chain."
            : "Until a Pyth Lazer key is granted, prices are public market data signed by the Praetor oracle key with their original timestamps: Bitcoin, Cardano and gold (via PAXG, a token backed by one troy ounce) are real-time; delayed feeds show as closed."}{" "}
          Every signed price is bound to the pool output it settles against, so it can be used once. Risk limits live in a ContractsLibrary Settings UTxO and change only after a public delay.
        </p>
        {state && <p>Pool script: <code>{state.poolAddress}</code></p>}
      </footer>
    </main>
  );
}

function PositionsTable(props: {
  positions: Position[];
  markets: Market[];
  busy: string;
  canClose: boolean;
  onAction: (ref: string, action: "close" | "liquidate") => void;
}) {
  if (!props.positions.length) return <p className="muted">No open positions. Pick a market above to open one.</p>;
  return (
    <div className="scroll">
      <table className="table">
        <thead>
          <tr><th>Market</th><th>Side</th><th className="num">Size</th><th className="num">Entry</th><th className="num">Now</th><th className="num">Profit / loss</th><th /></tr>
        </thead>
        <tbody>
          {props.positions.map((p) => {
            const m = props.markets.find((x) => x.feedId === p.feedId);
            const entry = priceOf(p.entry);
            const now = m?.quote.price ? priceOf(m.quote.price) : null;
            const notional = tusd(p.notional);
            const margin = tusd(p.margin);
            const pnl = now === null ? null : ((p.side === "long" ? now - entry : entry - now) / entry) * notional;
            const capped = pnl === null ? null : Math.max(-margin, Math.min(pnl, tusd(p.reserve)));
            const liquidatable = capped !== null && margin + capped <= (notional * p.maintMarginBps) / 10_000;
            const d = m?.info?.digits ?? 2;
            return (
              <tr key={p.ref}>
                <td>{m?.info?.name ?? p.feedId}</td>
                <td className={p.side === "long" ? "up" : "down"}>{p.side === "long" ? "Long" : "Short"}</td>
                <td className="num">{money(notional)}</td>
                <td className="num">{money(entry, d)}</td>
                <td className="num">{now === null ? "—" : money(now, d)}</td>
                <td className={`num ${capped !== null && capped >= 0 ? "up" : "down"}`}>{capped === null ? "—" : `${capped >= 0 ? "+" : ""}${money(capped)}`}</td>
                <td className="num">
                  {props.canClose ? (
                    <button className="btn" disabled={props.busy !== ""} onClick={() => props.onAction(p.ref, "close")}>Close</button>
                  ) : liquidatable ? (
                    <button className="btn" disabled={props.busy !== ""} onClick={() => props.onAction(p.ref, "liquidate")}>Liquidate</button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
