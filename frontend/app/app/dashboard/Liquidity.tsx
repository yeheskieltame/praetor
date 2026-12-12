import { useState } from "react";

import { money, WAIT_WHY, Why } from "../shared";
import { signed } from "./Portfolio";
import { Meter } from "./viz";

/** The LP side: what you hold in the pool, your share of it, deposit / withdraw. */
export function Liquidity(props: { shares: number; value: number; poolValue: number; sharePrice: number; locked: boolean; run: (label: string, body: Record<string, unknown>) => void }) {
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  const [amount, setAmount] = useState("");
  const share = props.poolValue > 0 ? props.value / props.poolValue : 0;
  return (
    <section className="card liquidity-card" aria-label="Liquidity">
      <div className="lp-art">
        <span>Liquidity pool</span>
        <span className="lp-art-sub">{signed((props.sharePrice - 1) * 100)}% since launch</span>
      </div>
      <div className="lp-body">
        <div className="lp-figure">
          <span className="eyebrow">Your liquidity</span>
          <strong>{money(props.value)} <span className="u">tUSD</span></strong>
          <span className="muted small">{money(props.shares)} PLP · {money(props.sharePrice, 4)} tUSD each</span>
        </div>
        <div className="lp-share">
          <span className="k">Your share of the pool <strong>{(share * 100).toFixed(2)}%</strong></span>
          <Meter value={share} name="Your share of the pool" />
          <span className="muted small">of {money(props.poolValue)} tUSD</span>
        </div>
      </div>
      <div className="lp-form">
        <div className="seg wide" role="group" aria-label="Pool action">
          <button aria-pressed={mode === "deposit"} onClick={() => setMode("deposit")}>Deposit</button>
          <button aria-pressed={mode === "withdraw"} onClick={() => setMode("withdraw")}>Withdraw</button>
        </div>
        <div className="field">
          <input inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={mode === "deposit" ? "tUSD to deposit" : "PLP to withdraw"} />
          <span className="unit">{mode === "deposit" ? "tUSD" : "PLP"}</span>
        </div>
        <Why block why={props.locked ? WAIT_WHY : null}>
        <button
          className="btn primary block"
          disabled={props.locked}
          onClick={() => (mode === "deposit" ? props.run("Deposit", { action: "deposit", amount }) : props.run("Withdrawal", { action: "withdraw", shares: amount }))}
        >
          {mode === "deposit" ? "Deposit tUSD" : "Withdraw PLP"}
        </button>
        </Why>
        <p className="muted small">The pool takes the other side of every trade: it earns fees and traders&apos; losses, and pays their gains.</p>
      </div>
    </section>
  );
}
