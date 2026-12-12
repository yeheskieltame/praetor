import { useEffect, useState } from "react";

import { api, Why } from "../shared";
import { signed } from "./Portfolio";

type Item = { txHash: string; time: number; praetor: boolean; stable: number; ada: number };

function ago(t: number) {
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** The wallet's transactions, a page at a time (each page is one cached server call). */
export function Activity(props: { address: string }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: Item[]; more: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api<{ items: Item[]; more: boolean }>(`/api/activity?address=${props.address}&page=${page}`)
        .then((r) => !cancelled && setData(r))
        .catch(() => !cancelled && setData({ items: [], more: false }));
    setData(null);
    load();
    // only the newest page changes; refresh it now and then
    const t = page === 1 ? setInterval(load, 60_000) : undefined;
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [props.address, page]);

  return (
    <section className="card activity-card" aria-label="Activity">
      <div className="section-head">
        <h2>Activity</h2>
        <div className="pager">
          <Why start why={page === 1 ? "You're on the newest page." : null}>
            <button className="btn ghost sm" disabled={page === 1} onClick={() => setPage((p) => p - 1)} aria-label="Newer">‹ Newer</button>
          </Why>
          <span className="muted small">Page {page}</span>
          <Why why={!data?.more ? (data ? "There are no older transactions." : "Still loading your activity.") : null}>
            <button className="btn ghost sm" disabled={!data?.more} onClick={() => setPage((p) => p + 1)} aria-label="Older">Older ›</button>
          </Why>
        </div>
      </div>
      {data === null ? (
        <p className="empty">Loading…</p>
      ) : data.items.length === 0 ? (
        <p className="empty">No transactions yet.</p>
      ) : (
        <ul className="activity">
          {data.items.map((a) => {
            const shown = a.stable || a.ada;
            const label = a.praetor ? "Praetor trade or pool" : shown >= 0 ? "Received" : "Sent";
            return (
              <li key={a.txHash}>
                <span className={`act-icon ${a.praetor ? "p" : shown >= 0 ? "in" : "out"}`} aria-hidden>
                  {a.praetor ? <img src="/praetor-mark.png" alt="" width={18} height={18} /> : shown >= 0 ? "↓" : "↑"}
                </span>
                <span className="act-what">
                  <strong>{label}</strong>
                  <span className="muted small">{ago(a.time)}</span>
                </span>
                <span className={`num ${shown >= 0 ? "up" : "down"}`}>{a.stable ? `${signed(a.stable)} tUSD` : `${signed(a.ada)} ADA`}</span>
                <a className="link" href={`https://preprod.cardanoscan.io/transaction/${a.txHash}`} target="_blank" rel="noreferrer">View</a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
