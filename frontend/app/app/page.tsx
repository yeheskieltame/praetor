"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { artOf, GROUPS } from "@/lib/markets";

import { MarketPicker } from "./MarketPicker";
import type { Candle } from "./PriceChart";
import { useApp } from "./provider";
import { api, isOpen, money, pct, priceOf, tusd, WAIT_WHY, Why } from "./shared";

// The chart touches the DOM and canvas: client only.
const PriceChart = dynamic(() => import("./PriceChart"), { ssr: false, loading: () => <div className="chart-canvas" /> });

type Range = "1D" | "1W" | "1M";

export default function TradeApp() {
  const { state, loadError, busy, confirming, locked, run } = useApp();
  const [feedId, setFeedId] = useState<number | null>(null);
  const [side, setSide] = useState<"long" | "short">("long");
  const [margin, setMargin] = useState("100");
  const [leverage, setLeverage] = useState(3);
  const [range, setRange] = useState<Range>("1D");
  const [kind, setKind] = useState<"area" | "candles">("candles");
  const [candles, setCandles] = useState<Candle[]>([]);

  const markets = state?.markets ?? [];
  // /app?m=<feed id> opens that market (links from the landing page)
  useEffect(() => {
    const m = Number(new URLSearchParams(window.location.search).get("m"));
    if (m) setFeedId(m);
  }, []);
  // Start on an open market, food first (coffee first), then energy & metals, then
  // indices, then crypto. With everything shut, coffee (shown as closed). The user's
  // own pick always wins.
  const FOOD_FIRST = [3967, 3977, 3979, 3981];
  const opening = () => {
    const food = FOOD_FIRST.map((id) => markets.find((m) => m.feedId === id));
    const rest = GROUPS.slice(1).flatMap((g) => markets.filter((m) => m.info?.group === g));
    return [...food, ...rest].find((m) => m && isOpen(m)) ?? food[0];
  };
  useEffect(() => {
    if (feedId === null && markets.length) setFeedId(opening()?.feedId ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets.length, feedId]);
  // A pick lands in the URL, so a refresh (or a shared link) keeps the same market.
  const pick = (id: number) => {
    setFeedId(id);
    const url = new URL(location.href);
    url.searchParams.set("m", String(id));
    history.replaceState(null, "", url);
  };
  const selected = markets.find((m) => m.feedId === feedId) ?? opening() ?? markets[0];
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
      borrowPerDay: (notional * selected.borrowBpsPerDay) / 10_000,
      maxGain: (notional * selected.maxGainBps) / 10_000,
      liq: side === "long" ? livePrice * (1 - lossToLiq) : livePrice * (1 + lossToLiq),
    };
  }, [selected, livePrice, margin, leverage, side]);

  const mine = (state?.positions ?? []).filter((p) => state?.wallet && p.owner === state.wallet.owner);
  const entries = useMemo(
    () => mine.filter((p) => p.feedId === selectedFeed).map((p) => priceOf(p.entry)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, selectedFeed],
  );

  return (
    <>
      {loadError && <p className="notice error">Could not load the market: {loadError}</p>}

      <main className="layout" id="trade">
        <section className="card chart-card" aria-label="Price chart">
          {selected && (
            <div className="chart-head">
              <div>
                <div className="chart-title">
                  <MarketPicker markets={markets} selected={selected} onPick={pick} />
                  <span className="tag">{selected.info?.group}</span>
                  <span className={`tag ${isOpen(selected) ? (selected.delayed ? "delayed" : "live") : ""}`} title={selected.delayed ? "On testnet this market uses futures data that runs 10 to 20 minutes behind, until Pyth Lazer is connected" : undefined}>
                    {isOpen(selected) ? (selected.delayed ? "Delayed data" : "Live") : "Closed"}
                  </span>
                </div>
                <div className="chart-price">
                  {livePrice === null ? "n/a" : money(livePrice, digits)}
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
              {selected.info && (
                <div className="ticket-art" style={{ backgroundImage: `url(${artOf(selected.info)})` }}>
                  <span><img className="ico" src={selected.info.icon} alt="" width={22} height={22} />{selected.info.name}</span>
                </div>
              )}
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
                  <dt>Entry price</dt><dd>{livePrice === null ? "n/a" : money(livePrice, digits)}</dd>
                  <dt>Liquidation near</dt><dd>{money(preview.liq, digits)}</dd>
                  <dt>Max payout</dt><dd>{money(preview.maxGain)} tUSD</dd>
                  <dt>Opening fee</dt><dd>{money(preview.fee)} tUSD</dd>
                  <dt>Borrow fee</dt><dd>{money(preview.borrowPerDay)} tUSD / day</dd>
                </dl>
              )}
              <Why
                block
                why={
                  !isOpen(selected)
                    ? selected.info?.hours === "Exchange hours"
                      ? `${selected.info?.name ?? "This market"} is closed right now. It trades in exchange hours, so you can open a trade when it reopens.`
                      : `${selected.info?.name ?? "This market"} has no fresh price right now. Try again in a minute.`
                    : !selected.enabled
                      ? "This market is paused in Settings, so no new trades can open."
                      : locked
                        ? WAIT_WHY
                        : null
                }
              >
              <button
                className={`btn cta ${side} ${isOpen(selected) ? "" : "closed"}`}
                disabled={locked || !isOpen(selected) || !selected.enabled}
                onClick={() => run(`Open ${side}`, { action: "open", feedId: selected.feedId, side, margin, leverage: Math.min(leverage, selected.maxLeverage) })}
              >
                {busy.startsWith("Open")
                  ? "Waiting for your wallet…"
                  : confirming
                    ? "Confirming…"
                    : !isOpen(selected)
                      ? "Market closed"
                      : `${side === "long" ? "Long" : "Short"} ${selected.info?.name ?? ""}`}
              </button>
              </Why>
              {mine.length > 0 && (
                <Link className="open-link" href="/app/dashboard">
                  {mine.length} open position{mine.length > 1 ? "s" : ""} · manage in Dashboard →
                </Link>
              )}
              {selected.info?.hedge && side === "short" && (
                <p className="hedge">{selected.info.hedge} go short to lock in today&apos;s selling price: if the price falls, the gain on the short makes up for what they lose on the harvest.</p>
              )}
            </>
          ) : (
            <p className="muted">Loading markets…</p>
          )}
        </aside>

      </main>

    </>
  );
}
