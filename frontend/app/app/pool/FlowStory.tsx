"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { money, Why } from "../shared";

// One coffee trade, step by step: coins fly between the four roles and every balance
// updates. Numbers follow the real coffee market (3x, 100 tUSD margin, 0.15% fees,
// 8% maintenance, 1% liquidation fee, 50% max gain, 0.08% a day borrow, 20% of fees to
// Praetor) and the same settlement math as the validator.

type Node = "lp" | "pool" | "trader" | "liq";
type Flow = { from: Node; to: Node; coins: number; label: string };
type Bal = { lpWallet: number; lpStake: number; pool: number; reserved: number; trWallet: number; trTrade: number; liq: number };
type Step = { title: string; text: string; flows: Flow[]; bal: Bal; hi: Node[] };

const START: Bal = { lpWallet: 10_000, lpStake: 0, pool: 0, reserved: 0, trWallet: 200, trTrade: 0, liq: 0 };
const FUNDED: Bal = { ...START, lpWallet: 0, lpStake: 10_000, pool: 10_000 };
const OPEN: Bal = { ...FUNDED, pool: 10_000.36, lpStake: 10_000.36, reserved: 150, trWallet: 99.55, trTrade: 100 };

const COMMON: Step[] = [
  {
    title: "Three roles, one pool",
    text: "Liquidity providers fund the pool. Traders take a side against it. Liquidators step in when a trade runs out of margin. Press Next to follow 10,000 tUSD and one coffee trade.",
    flows: [],
    bal: START,
    hi: [],
  },
  {
    title: "LPs fill the pool",
    text: "An LP deposits 10,000 tUSD and gets PLP shares back. That one pool now backs every market at once: coffee, gold, Bitcoin and the rest.",
    flows: [{ from: "lp", to: "pool", coins: 7, label: "10,000" }],
    bal: FUNDED,
    hi: ["lp", "pool"],
  },
  {
    title: "A trader goes long coffee",
    text: "100 tUSD of margin at 3x makes a 300 tUSD position. The 0.45 opening fee goes to the pool, with 0.09 of it to Praetor. The pool sets aside 150 tUSD, the most this trade can ever win, so it can always pay.",
    flows: [{ from: "trader", to: "pool", coins: 3, label: "0.45 fee" }],
    bal: OPEN,
    hi: ["trader", "pool"],
  },
  {
    title: "Time passes",
    text: "Holding the position costs a borrow fee of 0.24 tUSD a day, owed to the pool. After two days that's 0.48, settled when the trade ends.",
    flows: [{ from: "trader", to: "pool", coins: 2, label: "0.24 / day" }],
    bal: OPEN,
    hi: ["trader", "pool"],
  },
];

const OUTCOME: Record<"up" | "down", Step[]> = {
  up: [
    {
      title: "Coffee rose 10%",
      text: "The trader closes with a 30 tUSD gain, less 0.48 borrow fee and the 0.45 closing fee, and gets 129.07 back. The pool pays the gain out of what it set aside, so the LPs' 10,000 is now worth 9,971.20.",
      flows: [{ from: "pool", to: "trader", coins: 6, label: "129.07" }],
      bal: { ...OPEN, pool: 9_971.2, lpStake: 9_971.2, reserved: 0, trWallet: 228.62, trTrade: 0 },
      hi: ["pool", "trader"],
    },
    {
      title: "Who took what",
      text: "This time the trader won: up 28.62 after fees. The LPs gave back 28.80. Over many trades it evens out the other way, because the pool earns every fee and borrow fee while only paying the traders' net gains. The liquidator had nothing to do.",
      flows: [],
      bal: { ...OPEN, pool: 9_971.2, lpStake: 9_971.2, reserved: 0, trWallet: 228.62, trTrade: 0 },
      hi: ["lp", "trader"],
    },
  ],
  down: [
    {
      title: "Coffee fell 26%",
      text: "The loss eats the margin down to the 8% safety line, so anyone may close the trade. A liquidator does: they earn 3 tUSD, the trader keeps the last 18.52, and the pool keeps 78.48 of the loss.",
      flows: [
        { from: "trader", to: "pool", coins: 6, label: "78.48" },
        { from: "trader", to: "liq", coins: 2, label: "3.00" },
      ],
      bal: { ...OPEN, pool: 10_078.84, lpStake: 10_078.84, reserved: 0, trWallet: 118.07, trTrade: 0, liq: 3 },
      hi: ["trader", "liq", "pool"],
    },
    {
      title: "Who took what",
      text: "The trader lost 81.93. The LPs gained 78.84, the liquidator earned 3 for keeping the pool safe, and Praetor 0.09. Without the liquidator, a falling price could push the trade below zero and the pool would cover the gap.",
      flows: [],
      bal: { ...OPEN, pool: 10_078.84, lpStake: 10_078.84, reserved: 0, trWallet: 118.07, trTrade: 0, liq: 3 },
      hi: ["lp", "liq"],
    },
  ],
};

const WIDE: Record<Node, [number, number]> = { lp: [13, 52], pool: [45, 50], trader: [80, 24], liq: [80, 78] };
const NARROW: Record<Node, [number, number]> = { lp: [50, 15], pool: [50, 48], trader: [25, 84], liq: [75, 84] };
const ART: Record<Node, string> = {
  lp: "/landing/role-lp.webp",
  pool: "/landing/role-liquidator.webp",
  trader: "/landing/role-trader.webp",
  liq: "/landing/role-liquidator.webp",
};
const NAME: Record<Node, string> = { lp: "Liquidity providers", pool: "The pool", trader: "Trader", liq: "Liquidator" };

/** A number that glides to its new value. */
function Glide(props: { value: number; d?: number }) {
  const [shown, setShown] = useState(props.value);
  // where the number is on screen right now, so a glide cut short by the next step starts from there
  const at = useRef(props.value);
  useEffect(() => {
    const a = at.current, b = props.value, t0 = performance.now();
    if (a === b) return;
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 900), e = 1 - Math.pow(1 - k, 3);
      at.current = a + (b - a) * e;
      setShown(at.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [props.value]);
  return <>{money(shown, props.d ?? 2)}</>;
}

export function FlowStory() {
  const [i, setI] = useState(0);
  const [branch, setBranch] = useState<"up" | "down">("down");
  const [narrow, setNarrow] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const steps = [...COMMON, ...OUTCOME[branch]];
  const step = steps[i];
  const pos = narrow ? NARROW : WIDE;

  useLayoutEffect(() => {
    const m = matchMedia("(max-width: 720px)");
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);

  // fly the coins for this step
  useEffect(() => {
    const el = stage.current;
    if (!el || !step.flows.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const { width: W, height: H } = el.getBoundingClientRect();
    const made: HTMLElement[] = [];
    step.flows.forEach((f, fi) => {
      const [x0, y0] = [(pos[f.from][0] / 100) * W, (pos[f.from][1] / 100) * H];
      const [x1, y1] = [(pos[f.to][0] / 100) * W, (pos[f.to][1] / 100) * H];
      // bow the path sideways so it reads as a throw, not a line
      const cx = (x0 + x1) / 2 - (y1 - y0) * 0.25, cy = (y0 + y1) / 2 + (x1 - x0) * 0.25 - 40;
      for (let c = 0; c < f.coins; c++) {
        const coin = document.createElement("img");
        coin.src = "/landing/obj-coin.webp";
        coin.className = "fs-coin";
        el.appendChild(coin);
        made.push(coin);
        const frames = Array.from({ length: 17 }, (_, k) => {
          const t = k / 16, u = 1 - t;
          const x = u * u * x0 + 2 * u * t * cx + t * t * x1, y = u * u * y0 + 2 * u * t * cy + t * t * y1;
          return { transform: `translate(${x - 14}px, ${y - 14}px) scale(${0.7 + Math.sin(t * Math.PI) * 0.5}) rotate(${t * 300}deg)`, opacity: t < 0.08 || t > 0.94 ? 0 : 1 };
        });
        coin.animate(frames, { duration: 1100, delay: 350 + fi * 500 + c * 110, easing: "cubic-bezier(.45,.05,.55,.95)", fill: "both" });
      }
    });
    return () => made.forEach((m) => m.remove());
  }, [i, branch, narrow]); // eslint-disable-line react-hooks/exhaustive-deps

  const b = step.bal;
  const lines: Record<Node, [string, number][]> = {
    lp: [["Wallet", b.lpWallet], ["In the pool", b.lpStake]],
    pool: [["Holds", b.pool], ["Set aside", b.reserved]],
    trader: [["Wallet", b.trWallet], ["In the trade", b.trTrade]],
    liq: [["Earned", b.liq]],
  };
  const choosing = i >= COMMON.length;

  return (
    <section className="card flow-card" aria-label="How the money moves">
      <div className="flow-head">
        <h2>How the money moves</h2>
        <p className="muted">One coffee trade, step by step. Every number follows the real coffee market and the contract&apos;s own math.</p>
      </div>

      <div className="flow-body">
        <div className={`flow-stage ${narrow ? "narrow" : ""}`} ref={stage}>
          {(Object.keys(pos) as Node[]).map((n) => (
            <div key={n} className={`fs-node fs-${n} ${step.hi.includes(n) ? "on" : ""}`} style={{ left: `${pos[n][0]}%`, top: `${pos[n][1]}%` }}>
              <span className="fs-art" style={{ backgroundImage: `url(${ART[n]})` }} />
              <strong>{NAME[n]}</strong>
              <span className="fs-bal">
                {lines[n].map(([k, v]) => (
                  <span key={k}>
                    {k} <b><Glide value={v} /></b>
                  </span>
                ))}
              </span>
            </div>
          ))}
          {step.flows.map((f) => (
            <span key={`${i}-${f.from}-${f.to}`} className="fs-tag" style={{ left: `${(pos[f.from][0] + pos[f.to][0]) / 2}%`, top: `${(pos[f.from][1] + pos[f.to][1]) / 2}%` }}>
              {f.label}
            </span>
          ))}
        </div>

        <div className="flow-text">
          <ol className="fs-dots" aria-label="Steps">
            {steps.map((s, k) => (
              <li key={k}>
                <button aria-current={k === i} aria-label={`Step ${k + 1}: ${s.title}`} onClick={() => setI(k)} />
              </li>
            ))}
          </ol>
          <h3 key={`t${i}${branch}`}>{step.title}</h3>
          <p key={`p${i}${branch}`}>{step.text}</p>
          {choosing && (
            <div className="seg fs-branch" role="group" aria-label="What coffee did">
              <button aria-pressed={branch === "up"} onClick={() => setBranch("up")}>Coffee rises 10%</button>
              <button aria-pressed={branch === "down"} onClick={() => setBranch("down")}>Coffee falls 26%</button>
            </div>
          )}
          <div className="fs-nav">
            <Why start why={i === 0 ? "This is the first step. Press Next to follow the coffee trade." : null}>
              <button className="btn ghost" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}>Back</button>
            </Why>
            {i < steps.length - 1 ? (
              <button className="btn primary" onClick={() => setI(i + 1)}>Next</button>
            ) : (
              <button className="btn primary" onClick={() => setI(0)}>Start again</button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
