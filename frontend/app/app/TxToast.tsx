"use client";

import { useEffect } from "react";

// One floating status capsule for wallet actions: sign in the wallet, submitted
// (waiting for the block), confirmed or failed, with the transaction linked to
// the explorer and errors put into plain words.

export type Toast = {
  kind: "pending" | "ok" | "error";
  title: string;
  text?: string;
  txHash?: string;
};

const EXPLORER = "https://preprod.cardanoscan.io/transaction/";
const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-6)}`;

/** Wallet and node errors, said the way a person would. */
export function friendly(text = ""): string {
  const missing = text.match(/(\d+) lovelace are missing/);
  if (missing) return `Your wallet needs about ${(Number(missing[1]) / 1e6).toFixed(1)} more test ADA for this. Grab some from the Cardano faucet and try again.`;
  if (/declin|reject|cancel/i.test(text)) return "You cancelled it in your wallet. Nothing was sent.";
  if (/inputs? .*spent|BadInputs|already spent/i.test(text)) return "Your funds moved since this was prepared. Wait a few seconds and try again.";
  if (/not enough|insufficient/i.test(text) && /tUSD|stable/i.test(text)) return "You don't have enough tUSD. Use Get test tUSD at the top.";
  return text;
}

const STEPS = ["Sign", "Submit", "Confirm"];

export function TxToast(props: { toast: Toast | null; onClose: () => void }) {
  const { toast, onClose } = props;

  // successes clear themselves; pending and errors stay until handled
  useEffect(() => {
    if (toast?.kind !== "ok") return;
    const t = setTimeout(onClose, 15_000);
    return () => clearTimeout(t);
  }, [toast, onClose]);

  if (!toast) return null;
  // where we are: signing (no hash yet), waiting for the block, done
  const step = toast.kind === "ok" ? 3 : toast.txHash ? 2 : 1;
  return (
    <div className={`toast ${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"} aria-live="polite">
      <span className="toast-icon" aria-hidden>
        {toast.kind === "pending" ? (
          <svg viewBox="0 0 40 40">
            <circle cx="20" cy="20" r="16" className="ring-bg" />
            <circle cx="20" cy="20" r="16" className="ring-arc" />
          </svg>
        ) : toast.kind === "ok" ? (
          <svg viewBox="0 0 24 24"><path d="M5 12.5 10 17 19 7.5" /></svg>
        ) : (
          <svg viewBox="0 0 24 24"><path d="M12 6.5v7M12 17.5v.01" /></svg>
        )}
      </span>
      <div className="toast-body">
        <strong>{toast.title}</strong>
        {toast.text && <p>{toast.kind === "error" ? friendly(toast.text) : toast.text}</p>}
        {toast.kind !== "error" && (
          <ol className="toast-steps" aria-label="Progress">
            {STEPS.map((s, i) => (
              <li key={s} className={i + 1 < step || toast.kind === "ok" ? "done" : i + 1 === step ? "now" : ""}>{s}</li>
            ))}
          </ol>
        )}
        {toast.txHash && (
          <a className="toast-hash" href={EXPLORER + toast.txHash} target="_blank" rel="noreferrer">
            View on Cardanoscan <code>{short(toast.txHash)}</code> ↗
          </a>
        )}
      </div>
      <button className="toast-close" onClick={onClose} aria-label="Dismiss">
        <svg viewBox="0 0 24 24" aria-hidden><path d="M7 7l10 10M17 7 7 17" /></svg>
      </button>
    </div>
  );
}
