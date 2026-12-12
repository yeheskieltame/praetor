"use client";

import "./authorize.css";

import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";

import { loginMessage } from "@/lib/login";

import { useApp } from "../provider";

/** The client id is a signed blob from /oauth/register; its first half names the agent (display only, the server checks it). */
function agentName(clientId: string | null) {
  try {
    return (JSON.parse(atob(String(clientId).split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))).n as string) || "Your AI agent";
  } catch {
    return null;
  }
}

const hex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");

function Authorize() {
  const q = useSearchParams();
  const { wallet, state, openWallets } = useApp();
  const [step, setStep] = useState<"idle" | "signing" | "done">("idle");
  const [error, setError] = useState("");
  const name = useMemo(() => agentName(q.get("client_id")), [q]);
  const returnsTo = useMemo(() => {
    try {
      return new URL(String(q.get("redirect_uri"))).host;
    } catch {
      return null;
    }
  }, [q]);
  const valid = name !== null && returnsTo && q.get("redirect_uri") && q.get("code_challenge") && q.get("response_type") === "code";

  async function signIn() {
    if (!wallet) return openWallets();
    setError("");
    setStep("signing");
    try {
      const address = state?.wallet?.address;
      if (!address) throw new Error("Still reading your wallet, try again in a second.");
      const issuedAt = new Date().toISOString();
      const message = loginMessage({ client: name ?? "Your AI agent", address, issuedAt, returnsTo: returnsTo ?? "", challenge: q.get("code_challenge") ?? "" });
      const { signature, key } = await wallet.api.signData(wallet.address, hex(message));
      const res = await fetch("/oauth/approve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_id: q.get("client_id"),
          redirect_uri: q.get("redirect_uri"),
          state: q.get("state"),
          code_challenge: q.get("code_challenge"),
          code_challenge_method: q.get("code_challenge_method"),
          address: wallet.address,
          issuedAt,
          signature,
          key,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error ?? "Sign-in failed");
      setStep("done");
      location.href = out.redirect;
    } catch (e) {
      setStep("idle");
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  if (!valid)
    return (
      <section className="card auth-card auth-plain">
        <h1>Nothing to sign in to</h1>
        <p className="muted">This page opens from your AI agent when you add the Praetor MCP server. Add it from the Liquidate page and your agent will bring you back here.</p>
        <a className="btn primary" href="/app/liquidate">Go to Liquidate</a>
      </section>
    );

  const short = state?.wallet?.address ? `${state.wallet.address.slice(0, 14)}…${state.wallet.address.slice(-6)}` : null;
  return (
    <section className="card auth-card">
      <div className="auth-art" aria-hidden />
      <div className="auth-body">
        <h1>
          {name} wants to liquidate on Praetor for you
        </h1>
        <p className="muted">Sign in with your wallet so it knows where to send what it earns. You sign a short message, not a transaction. Afterwards you go back to <b>{returnsTo}</b>.</p>

        <div className="auth-terms">
          <div>
            <h2>It can</h2>
            <ul>
              <li>Watch every open trade</li>
              <li>Liquidate the ones that qualify</li>
              <li>Send each fee to this wallet</li>
            </ul>
          </div>
          <div>
            <h2>It can't</h2>
            <ul className="no">
              <li>Move or spend your funds</li>
              <li>Open or close your trades</li>
              <li>Charge you: Praetor pays the network fee</li>
            </ul>
          </div>
        </div>

        {step === "done" ? (
          <p className="auth-done">Signed in. Taking you back to {name}…</p>
        ) : (
          <>
            <button className="btn primary lg" onClick={signIn} disabled={step === "signing"}>
              {!wallet ? "Connect wallet" : step === "signing" ? "Check your wallet…" : `Sign in with ${wallet.name}`}
            </button>
            {short && <p className="muted small auth-wallet">Fees go to {short}</p>}
          </>
        )}
        {error && <p className="auth-error">{error}</p>}
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <div className="dash auth-page">
      <Suspense>
        <Authorize />
      </Suspense>
    </div>
  );
}
