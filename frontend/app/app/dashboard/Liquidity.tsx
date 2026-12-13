import { useState } from "react";

import { money, type State, WAIT_WHY, Why } from "../shared";
import { signed } from "./Portfolio";
import { Meter } from "./viz";

const FILLS = [10, 20, 50, 75, 100];

/** Base units (6 decimals) as the shortest exact decimal string. */
const units = (b: bigint) => {
  const frac = (b % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${b / 1_000_000n}${frac ? `.${frac}` : ""}`;
};

/**
 * Most the wallet can put in or take out, in base units. A withdrawal is paid from the pool's free tUSD
 * (the validator's `pay <= free`), so it stops at free x shares / pool value, whatever PLP you hold.
 */
function limits(wallet: State["wallet"], pool: State["pool"]) {
  if (!wallet) return null;
  const total = BigInt(pool.shares);
  const nav = BigInt(pool.stable) + BigInt(pool.reserved);
  const held = BigInt(wallet.shares);
  const free = total > 0n && nav > 0n ? (BigInt(pool.stable) * total) / nav : held;
  return { deposit: BigInt(wallet.stable), withdraw: held < free ? held : free, held };
}

/** The LP side: what you hold in the pool, your share of it, deposit / withdraw. */
export function Liquidity(props: { shares: number; value: number; poolValue: number; sharePrice: number; wallet: State["wallet"]; pool: State["pool"]; locked: boolean; run: (label: string, body: Record<string, unknown>) => void }) {
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  const [amount, setAmount] = useState("");
  const share = props.poolValue > 0 ? props.value / props.poolValue : 0;
  const lim = limits(props.wallet, props.pool);
  const max = lim ? (mode === "deposit" ? lim.deposit : lim.withdraw) : 0n;
  const capped = mode === "withdraw" && !!lim && lim.withdraw < lim.held;
  // why the quick-fill buttons are off, if they are
  const fillWhy = !lim
    ? "Connect a wallet to fill this from your balance."
    : max > 0n
      ? null
      : mode === "deposit"
        ? "You have no tUSD yet. Use Get test tUSD at the top."
        : lim.held > 0n
          ? "All of the pool's free tUSD backs open trades right now. Try again after some close."
          : "You have no PLP to withdraw yet. Deposit first."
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
          <button aria-pressed={mode === "deposit"} onClick={() => { setMode("deposit"); setAmount(""); }}>Deposit</button>
          <button aria-pressed={mode === "withdraw"} onClick={() => { setMode("withdraw"); setAmount(""); }}>Withdraw</button>
        </div>
        <div className="field">
          <input inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={mode === "deposit" ? "tUSD to deposit" : "PLP to withdraw"} />
          <span className="unit">{mode === "deposit" ? "tUSD" : "PLP"}</span>
        </div>
        <div className="fills">
          <span className="muted small">
            {lim ? `${mode === "deposit" ? "In your wallet" : capped ? "Can withdraw now" : "You hold"} ${money(Number(max) / 1e6)} ${mode === "deposit" ? "tUSD" : "PLP"}` : "Connect a wallet to see your balance"}
          </span>
          <Why why={fillWhy}>
            <div className="fill-row" role="group" aria-label="Fill from your balance">
              {FILLS.map((p) => {
                const v = units((max * BigInt(p)) / 100n);
                return (
                  <button key={p} className="fill" aria-pressed={max > 0n && amount === v} disabled={!!fillWhy} onClick={() => setAmount(v)}>
                    {p === 100 ? "Max" : `${p}%`}
                  </button>
                );
              })}
            </div>
          </Why>
        </div>
        {capped && <p className="muted small">The rest of your PLP backs open trades and can leave once they close.</p>}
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
