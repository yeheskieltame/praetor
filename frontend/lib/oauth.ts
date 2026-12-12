import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// OAuth for the hosted MCP server, with no database: every client id, code and
// token is a signed, self-describing string. A user "logs in" by signing a short
// message with their Cardano wallet (CIP-8); the token then carries that address,
// which is where their liquidation fees go.
// ponytail: stateless, so a code can be replayed until it expires (5 min, PKCE-bound);
// a store of used codes would close that if this ever guards real money.

const key = () => {
  const secret = process.env.OAUTH_SECRET || process.env.FAUCET_MNEMONIC;
  if (!secret) throw new Error("OAUTH_SECRET is not set"); // never sign with a public key
  return createHash("sha256").update(`praetor-oauth|${secret}`).digest();
};
const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const mac = (body: string) => createHmac("sha256", key()).update(body).digest("base64url");

export type Kind = "client" | "code" | "access" | "refresh";

export function seal(kind: Kind, payload: Record<string, unknown>, ttlSec: number): string {
  const body = b64(JSON.stringify({ ...payload, k: kind, exp: Math.floor(Date.now() / 1000) + ttlSec }));
  return `${body}.${mac(body)}`;
}

export function open<T extends Record<string, unknown>>(kind: Kind, token: string | null | undefined): (T & { exp: number }) | null {
  const [body, sig] = String(token ?? "").split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(mac(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let data: T & { k: string; exp: number };
  try {
    data = JSON.parse(Buffer.from(body, "base64url").toString());
  } catch {
    return null;
  }
  return data.k === kind && data.exp > Date.now() / 1000 ? data : null;
}

/** Short fingerprint of a (long) client id, carried inside codes and tokens. */
export const clientTag = (clientId: string) => createHash("sha256").update(clientId).digest("base64url").slice(0, 16);

/** PKCE S256: base64url(sha256(verifier)). */
export const s256 = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

export const ACCESS_TTL = 30 * 86_400;
export const REFRESH_TTL = 365 * 86_400;

export { loginMessage } from "./login";

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" } });

export const origin = (request: Request) => {
  const u = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? u.host;
  const proto = request.headers.get("x-forwarded-proto") ?? u.protocol.replace(":", "");
  return `${proto}://${host}`;
};
