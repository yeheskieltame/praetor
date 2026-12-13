"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { GROUPS } from "@/lib/markets";

import { type Market, money, pct, priceOf, session } from "./shared";

/** Tiny area sparkline of the last 24 h. */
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

const Chevron = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m6 9 6 6 6-6" />
  </svg>
);

/**
 * The market being viewed, as a button. It opens a search panel: type to filter,
 * arrows + Enter or a click to pick. "/" or ⌘K opens it from anywhere on the page.
 */
export function MarketPicker(props: { markets: Market[]; selected: Market; onPick: (feedId: number) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = GROUPS.flatMap((g) => props.markets.filter((m) => m.info?.group === g));
    return q ? all.filter((m) => `${m.info?.name} ${m.info?.group} ${m.info?.unit}`.toLowerCase().includes(q)) : all;
  }, [props.markets, query]);

  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const pick = (m: Market) => {
    props.onPick(m.feedId);
    close();
  };

  // open from anywhere with "/" or ⌘K / Ctrl+K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        setOpen(true);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, results.findIndex((m) => m.feedId === props.selected.feedId)));
    input.current?.focus();
    const away = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    addEventListener("mousedown", away);
    return () => removeEventListener("mousedown", away);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const onInputKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") (e.preventDefault(), setActive((i) => Math.min(results.length - 1, i + 1)));
    else if (e.key === "ArrowUp") (e.preventDefault(), setActive((i) => Math.max(0, i - 1)));
    else if (e.key === "Enter" && results[active]) pick(results[active]);
    else if (e.key === "Escape") close();
  };

  const s = props.selected;
  let lastGroup = "";
  return (
    <div className="mp" ref={root}>
      <button className="mp-trigger" onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open}>
        <img className="ico lg" src={s.info?.icon} alt="" width={36} height={36} />
        <span className="mp-name">{s.info?.name}</span>
        <Chevron />
        <kbd className="lg-only">/</kbd>
      </button>
      {open && (
        <div className="mp-panel" role="dialog" aria-label="Find a market">
          <div className="mp-search">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              ref={input}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onInputKey}
              placeholder="Search markets"
              aria-label="Search markets"
              aria-controls="mp-list"
              aria-activedescendant={results[active] ? `mp-${results[active].feedId}` : undefined}
            />
            <button className="mp-esc" onClick={close} aria-label="Close">Esc</button>
          </div>
          <div className="mp-list" id="mp-list" role="listbox" ref={list}>
            {results.length === 0 && <p className="mp-empty">No market matches “{query}”.</p>}
            {results.map((m, i) => {
              const p = m.quote.price ? priceOf(m.quote.price) : null;
              const head = m.info?.group !== lastGroup ? m.info?.group : null;
              lastGroup = m.info?.group ?? "";
              return (
                <div key={m.feedId}>
                  {head && <div className="mp-group">{head}</div>}
                  <button
                    id={`mp-${m.feedId}`}
                    data-i={i}
                    role="option"
                    aria-selected={m.feedId === s.feedId}
                    className={`mp-row ${i === active ? "active" : ""}`}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pick(m)}
                  >
                    <img className="ico" src={m.info?.icon} alt="" width={30} height={30} />
                    <span className="mp-row-name">
                      <strong>{m.info?.name}</strong>
                      <span className={`mp-state ${session(m) === "live" ? (m.delayed ? "delayed" : "live") : session(m) === "closed" ? "after" : "closed"}`}>{session(m) === "live" ? (m.delayed ? "Delayed" : "Live") : session(m) === "closed" ? "After hours" : "Paused"}</span>
                    </span>
                    <Spark values={m.spark ?? []} up={(m.change24h ?? 0) >= 0} />
                    <span className="mp-row-price">
                      <strong>{p === null ? "n/a" : money(p, m.info?.digits ?? 2)}</strong>
                      <span className={(m.change24h ?? 0) >= 0 ? "up" : "down"}>{pct(m.change24h)}</span>
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
