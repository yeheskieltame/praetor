"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { GROUPS, type MarketInfo } from "@/lib/markets";

import type { Candle } from "./PriceChart";

// The chart touches the DOM and canvas: client only.
const PriceChart = dynamic(() => import("./PriceChart"), { ssr: false, loading: () => <div className="chart-canvas" /> });

// ------------------------------------------------------------ API shapes (bigints arrive as strings)

type Quote = { at: number; price: { mantissa: string; expo: number; timestampMs: string; source: "pyth" | "public" } | null; error?: string };
type Market = {
  feedId: number;
  maxLeverage: number;
  maintMarginBps: number;
  openFeeBps: number;
  closeFeeBps: number;
  liqFeeBps: number;
  maxGainBps: number;
  enabled: boolean;
  info: MarketInfo | null;
  quote: Quote;
  change24h: number | null;
  spark: number[];
};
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
type Range = "1D" | "1W" | "1M";

const TUSD = 1_000_000;
const tusd = (s: string | number) => Number(s) / TUSD;
const money = (n: number, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const priceOf = (p: { mantissa: string; expo: number }) => Number(p.mantissa) * 10 ** p.expo;
const pct = (x: number | null) => (x === null ? "—" : `${x >= 0 ? "↑" : "↓"} ${Math.abs(x * 100).toFixed(2)}%`);

/** Tiny area sparkline for the ticker. */
function Spark(props: { values: number[]; up: boolean }) {
  const v = props.values;
  if (v.length < 2) return <svg className="spark" viewBox="0 0 64 24" aria-hidden />;
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const pts = v.map((y, i) => [(i / (v.length - 1)) * 64, 22 - ((y - lo) / (hi - lo || 1)) * 20] as const);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const color = props.up ? "#12a37c" : "#e5484d";
  const id = `g${props.up ? "u" : "d"}`;
  return (
    <svg className="spark" viewBox="0 0 64 24" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,24 ${line} 64,24`} fill={`url(#${id})`} />
      <polyline points={line} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const WalletIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15v4" /><path d="M3 5v14a2 2 0 0 0 2 2h15v-5" /><path d="M18 12a2 2 0 0 0 0 4h4v-4z" />
  </svg>
);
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

export default function TradeApp() {
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState("");
  const [wallet, setWallet] = useState<{ api: Cip30; address: string; name: string } | null>(null);
  const [wallets, setWallets] = useState<WalletEntry[]>([]);
  const [walletMenu, setWalletMenu] = useState(false);
  const [feedId, setFeedId] = useState<number | null>(null);
  const [side, setSide] = useState<"long" | "short">("long");
  const [margin, setMargin] = useState("100");
  const [leverage, setLeverage] = useState(3);
  const [lpAmount, setLpAmount] = useState("");
  const [lpMode, setLpMode] = useState<"deposit" | "withdraw">("deposit");
  const [tab, setTab] = useState<"positions" | "market">("positions");
  const [range, setRange] = useState<Range>("1D");
  const [kind, setKind] = useState<"area" | "candles">("candles");
  const tickerRef = useRef<HTMLDivElement>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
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
  const digits = selected?.info?.digits ?? 2;
  const selectedFeed = selected?.feedId;

  // Chart data for the selected market and range.
  useEffect(() => {
    if (selectedFeed === undefined) return;
    let cancelled = false;
    api<{ candles: Candle[] }>(`/api/history?feed=${selectedFeed}&range=${range}`)
      .then((r) => !cancelled && setCandles(r.candles))
      .catch(() => !cancelled && setCandles([]));
    return () => {
      cancelled = true;
    };
  }, [selectedFeed, range]);

  const preview = useMemo(() => {
    if (!selected || livePrice === null) return null;
    const m = Number(margin) || 0;
    const notional = m * leverage;
    const lossToLiq = notional > 0 ? (m - (notional * selected.maintMarginBps) / 10_000) / notional : 0;
    return {
      notional,
      fee: (notional * selected.openFeeBps) / 10_000,
      maxGain: (notional * selected.maxGainBps) / 10_000,
      liq: side === "long" ? livePrice * (1 - lossToLiq) : livePrice * (1 + lossToLiq),
    };
  }, [selected, livePrice, margin, leverage, side]);

  async function connect(entry: WalletEntry) {
    setWalletMenu(false);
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
      setNotice({ kind: "ok", text: `${label} submitted. Waiting for the block (about 20 s)…` });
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
  const utilisation = nav > 0 ? reserved / nav : 0;
  const sharePrice = state && Number(state.pool.shares) > 0 ? nav / tusd(state.pool.shares) : 1;
  const mine = (state?.positions ?? []).filter((p) => state?.wallet && p.owner === state.wallet.owner);
  const others = (state?.positions ?? []).filter((p) => !state?.wallet || p.owner !== state.wallet.owner);
  const entries = useMemo(
    () => mine.filter((p) => p.feedId === selectedFeed).map((p) => priceOf(p.entry)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, selectedFeed],
  );

  return (
    <div className="app">
      <header className="appbar">
        <a className="brand" href="/">
          <img src="/praetor-mark.png" alt="" width={30} height={30} />
          <span>Praetor</span>
        </a>
        <nav className="appnav" aria-label="Sections">
          <a href="#trade" aria-current="page">Trade</a>
          <a href="#pool">Pool</a>
          <a href="#positions">Positions</a>
        </nav>
        <div className="appbar-right">
          <span className="pill">Preprod</span>
          <button className="btn ghost" onClick={faucet} disabled={locked}><span className="lg-only">Get test tUSD</span><span className="sm-only">Faucet</span></button>
          {wallet ? (
            <span className="wallet-chip" title={wallet.address}>
              <WalletIcon />
              {state?.wallet ? `${money(tusd(state.wallet.stable))} tUSD` : wallet.name}
            </span>
          ) : (
            <div className="wallet-menu">
              <button className="btn primary icon" onClick={() => setWalletMenu((v) => !v)}><WalletIcon />Connect<span className="lg-only">&nbsp;wallet</span></button>
              {walletMenu && (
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

      <div className="ticker-wrap">
      <div className="ticker" role="tablist" aria-label="Markets" ref={tickerRef}>
        {GROUPS.flatMap((g) => markets.filter((m) => m.info?.group === g)).map((m) => {
          const p = m.quote.price ? priceOf(m.quote.price) : null;
          return (
            <button key={m.feedId} role="tab" aria-selected={selected?.feedId === m.feedId} className="tick" onClick={() => setFeedId(m.feedId)}>
              <span className="tick-name"><img className="ico" src={m.info?.icon} alt="" width={22} height={22} />{m.info?.name}{isOpen(m.quote) && <span className="lamp on" title="Market open" />}</span>
              <span className="tick-price">{p === null ? "—" : money(p, m.info?.digits ?? 2)}</span>
              <span className="tick-foot">
                <span className={`tick-chg ${(m.change24h ?? 0) >= 0 ? "up" : "down"}`}>{pct(m.change24h)}</span>
                <Spark values={m.spark ?? []} up={(m.change24h ?? 0) >= 0} />
              </span>
            </button>
          );
        })}
      </div>
      <button className="ticker-next" aria-label="Scroll markets" onClick={() => tickerRef.current?.scrollBy({ left: 360, behavior: "smooth" })}>›</button>
      </div>

      {loadError && <p className="notice error">Could not load the market: {loadError}</p>}
      {notice && (
        <p className={`notice ${notice.kind}`} role="status">
          {confirming && <span className="spinner" aria-hidden />}
          {notice.text}
        </p>
      )}

      <main className="layout" id="trade">
        <section className="card chart-card" aria-label="Price chart">
          {selected && (
            <div className="chart-head">
              <div>
                <div className="chart-title">
                  <img className="ico lg" src={selected.info?.icon} alt="" width={36} height={36} />
                  {selected.info?.name}
                  <span className="tag">{selected.info?.group}</span>
                  <span className={`tag ${isOpen(selected.quote) ? "live" : ""}`}>{isOpen(selected.quote) ? "Live" : "Closed"}</span>
                </div>
                <div className="chart-price">
                  {livePrice === null ? "—" : money(livePrice, digits)}
                  <span className={`chg ${(selected.change24h ?? 0) >= 0 ? "up" : "down"}`}>{pct(selected.change24h)}</span>
                </div>
                <div className="muted small">{selected.info?.unit} · 24 h</div>
              </div>
              <div className="chart-controls seg" role="group" aria-label="Chart range and type">
                {(["1D", "1W", "1M"] as Range[]).map((r) => (
                  <button key={r} aria-pressed={range === r} onClick={() => setRange(r)}>{r}</button>
                ))}
                <span className="seg-gap" />
                <button aria-pressed={kind === "area"} onClick={() => setKind("area")}>Line</button>
                <button aria-pressed={kind === "candles"} onClick={() => setKind("candles")}>Candles</button>
              </div>
            </div>
          )}
          <PriceChart candles={candles} kind={kind} digits={digits} entries={entries} />
        </section>

        <aside className="card ticket" aria-label="Trade">
          {selected ? (
            <>
              <div className="sides" role="group" aria-label="Direction">
                <button className="side long" aria-pressed={side === "long"} onClick={() => setSide("long")}>Long</button>
                <button className="side short" aria-pressed={side === "short"} onClick={() => setSide("short")}>Short</button>
              </div>
              <label htmlFor="margin">Margin</label>
              <div className="field">
                <input id="margin" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} />
                <span className="unit">tUSD</span>
              </div>
              {state?.wallet && (
                <div className="hint">
                  Balance {money(tusd(state.wallet.stable))} tUSD
                  <button className="link" onClick={() => setMargin(String(Math.floor(tusd(state.wallet!.stable) * 0.5)))}>50%</button>
                </div>
              )}
              <label htmlFor="lev">
                Leverage <strong>{Math.min(leverage, selected.maxLeverage)}×</strong>
              </label>
              <input id="lev" type="range" min={1} max={selected.maxLeverage} value={Math.min(leverage, selected.maxLeverage)} onChange={(e) => setLeverage(Number(e.target.value))} />
              <div className="ticks">
                {Array.from({ length: selected.maxLeverage }, (_, i) => i + 1)
                  .filter((v) => v === 1 || v % (selected.maxLeverage > 5 ? 2 : 1) === 0 || v === selected.maxLeverage)
                  .map((v) => (
                    <button key={v} className="link" onClick={() => setLeverage(v)}>{v}×</button>
                  ))}
              </div>
              {preview && (
                <dl className="facts">
                  <dt>Position size</dt><dd>{money(preview.notional)} tUSD</dd>
                  <dt>Entry price</dt><dd>{livePrice === null ? "—" : money(livePrice, digits)}</dd>
                  <dt>Liquidation near</dt><dd>{money(preview.liq, digits)}</dd>
                  <dt>Max payout</dt><dd>{money(preview.maxGain)} tUSD</dd>
                  <dt>Opening fee</dt><dd>{money(preview.fee)} tUSD</dd>
                </dl>
              )}
              <button
                className={`btn cta ${side} ${isOpen(selected.quote) ? "" : "closed"}`}
                disabled={locked || !isOpen(selected.quote) || !selected.enabled}
                onClick={() => run(`Open ${side}`, { action: "open", feedId: selected.feedId, side, margin, leverage: Math.min(leverage, selected.maxLeverage) })}
              >
                {busy.startsWith("Open")
                  ? "Waiting for your wallet…"
                  : confirming
                    ? "Confirming…"
                    : !isOpen(selected.quote)
                      ? "Market closed"
                      : `${side === "long" ? "Long" : "Short"} ${selected.info?.name ?? ""}`}
              </button>
              {selected.info?.hedge && side === "long" && (
                <p className="hedge">{selected.info.hedge} go long to lock in today&apos;s price: if it rises, the gain offsets their higher supply bill.</p>
              )}
            </>
          ) : (
            <p className="muted">Loading markets…</p>
          )}
        </aside>

        <section className="card positions" id="positions" aria-label="Positions">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === "positions"} onClick={() => setTab("positions")}>
              Positions {mine.length > 0 && <span className="count">{mine.length}</span>}
            </button>
            <button role="tab" aria-selected={tab === "market"} onClick={() => setTab("market")}>
              Open market {others.length > 0 && <span className="count">{others.length}</span>}
            </button>
          </div>
          {tab === "positions" ? (
            state?.wallet ? (
              <PositionsTable positions={mine} markets={markets} locked={locked} mode="own" onAction={(ref) => run("Close", { action: "close", ref })} />
            ) : (
              <p className="empty">Connect a wallet to see your positions.</p>
            )
          ) : (
            <PositionsTable positions={others} markets={markets} locked={locked} mode="others" onAction={(ref) => run("Liquidation", { action: "liquidate", ref })} />
          )}
        </section>

        <section className="card pool" id="pool" aria-label="Liquidity pool">
          <div className="pool-head">
            <h2><img className="ico" src="/praetor-mark.png" alt="" width={22} height={22} />Liquidity pool</h2>
            <span className="pool-note">Counterparty to every trade</span>
          </div>
          <div className="pool-stats">
            <div><span className="stat">{money(nav)}</span><span className="label">Pool value · tUSD</span></div>
            <div><span className="stat">{money(sharePrice, 4)}</span><span className="label">tUSD per PLP</span></div>
            {state?.wallet && <div><span className="stat">{money(tusd(state.wallet.shares))}</span><span className="label">Your PLP</span></div>}
          </div>
          <div className="util">
            <div className="util-bar"><span style={{ width: `${Math.min(100, utilisation * 100)}%` }} /></div>
            <span className="muted small">↑ {(utilisation * 100).toFixed(1)}% reserved for open positions</span>
          </div>
          <div className="seg wide" role="group" aria-label="Pool action">
            <button aria-pressed={lpMode === "deposit"} onClick={() => setLpMode("deposit")}>Deposit</button>
            <button aria-pressed={lpMode === "withdraw"} onClick={() => setLpMode("withdraw")}>Withdraw</button>
          </div>
          <div className="field">
            <input inputMode="decimal" placeholder="0.00" value={lpAmount} onChange={(e) => setLpAmount(e.target.value)} aria-label={lpMode === "deposit" ? "tUSD to deposit" : "PLP to withdraw"} />
            <span className="unit">{lpMode === "deposit" ? "tUSD" : "PLP"}</span>
          </div>
          <button
            className="btn primary block"
            disabled={locked}
            onClick={() => (lpMode === "deposit" ? run("Deposit", { action: "deposit", amount: lpAmount }) : run("Withdrawal", { action: "withdraw", shares: lpAmount }))}
          >
            {lpMode === "deposit" ? "＋ Deposit tUSD" : "Withdraw PLP"}
          </button>
          <p className="muted small">LPs earn the trading fees and traders&apos; losses, and pay traders&apos; gains.</p>
        </section>
      </main>

      <footer className="appfoot">
        {state?.oracle === "pyth"
          ? "Prices from Pyth Lazer, verified on-chain."
          : "Prices: public market data signed by the Praetor oracle key (Pyth Lazer pending). Bitcoin, Cardano and gold are real-time; delayed feeds show as closed."}
        {state && <> · Pool script <code>{state.poolAddress.slice(0, 18)}…</code></>}
      </footer>
    </div>
  );
}

function PositionsTable(props: { positions: Position[]; markets: Market[]; locked: boolean; mode: "own" | "others"; onAction: (ref: string) => void }) {
  if (!props.positions.length) {
    return <p className="empty">{props.mode === "own" ? "No open positions. Pick a market and open one." : "No other open positions."}</p>;
  }
  return (
    <div className="scroll">
      <table className="table">
        <thead>
          <tr><th>Market</th><th>Side</th><th className="num">Size</th><th className="num">Entry</th><th className="num">Mark</th><th className="num">PnL</th><th /></tr>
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
                <td><strong>{m?.info?.name ?? p.feedId}</strong></td>
                <td><span className={`badge ${p.side}`}>{p.side === "long" ? "Long" : "Short"}</span></td>
                <td className="num">{money(notional)}</td>
                <td className="num">{money(entry, d)}</td>
                <td className="num">{now === null ? "—" : money(now, d)}</td>
                <td className={`num ${capped !== null && capped >= 0 ? "up" : "down"}`}>
                  {capped === null ? "—" : `${capped >= 0 ? "+" : ""}${money(capped)}`}
                  {capped !== null && <span className="muted small"> {(((capped / margin) * 100) | 0)}%</span>}
                </td>
                <td className="num">
                  {props.mode === "own" ? (
                    <button className="btn ghost sm" disabled={props.locked} onClick={() => props.onAction(p.ref)}>Close</button>
                  ) : liquidatable ? (
                    <button className="btn ghost sm" disabled={props.locked} onClick={() => props.onAction(p.ref)}>Liquidate</button>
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
