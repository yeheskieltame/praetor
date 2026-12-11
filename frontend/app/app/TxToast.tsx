"use client";

import { useEffect } from "react";

// One prominent status card for wallet actions: waiting for the wallet, submitted
// (waiting for the block), confirmed or failed, with the transaction hash linked
// to the explorer.

export type Toast = {
  kind: "pending" | "ok" | "error";
  title: string;
  text?: string;
  txHash?: string;
};

const EXPLORER = "https://preprod.cardanoscan.io/transaction/";
const short = (h: string) => `${h.slice(0, 10)}…${h.slice(-8)}`;

export function TxToast(props: { toast: Toast | null; onClose: () => void }) {
  const { toast, onClose } = props;

  // successes clear themselves; pending and errors stay until handled
  useEffect(() => {
    if (toast?.kind !== "ok") return;
    const t = setTimeout(onClose, 15_000);
    return () => clearTimeout(t);
  }, [toast, onClose]);

  if (!toast) return null;
  return (
    <div className={`toast ${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"} aria-live="polite">
      <span className="toast-icon" aria-hidden>
        {toast.kind === "pending" ? <span className="toast-spin" /> : toast.kind === "ok" ? "✓" : "!"}
      </span>
      <div className="toast-body">
        <strong>{toast.title}</strong>
        {toast.text && <p>{toast.text}</p>}
        {toast.txHash && (
          <a className="toast-hash" href={EXPLORER + toast.txHash} target="_blank" rel="noreferrer">
            <span>Tx {short(toast.txHash)}</span>
            <span aria-hidden>View on Cardanoscan ↗</span>
          </a>
        )}
      </div>
      <button className="toast-close" onClick={onClose} aria-label="Dismiss">×</button>
    </div>
  );
}
