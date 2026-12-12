import { bech32FromHex, checkSignature } from "praetor-off-chain/node";

import { clientTag, json, loginMessage, open, seal } from "@/lib/oauth";

// Called by /app/authorize once the wallet has signed the login message: checks the
// client, the redirect and the signature, then hands back the redirect with a code.
export const dynamic = "force-dynamic";

// Only Praetor's own sign-in page calls this, so no other site may read the code it returns.
const sameOrigin = (res: Response) => (res.headers.delete("access-control-allow-origin"), res);

export async function POST(request: Request) {
  try {
    const b = await request.json();
    const client = open<{ n: string; r: string[] }>("client", b.client_id);
    if (!client) throw new Error("This agent is not registered. Remove the server from your agent and add it again.");
    if (!client.r.includes(b.redirect_uri)) throw new Error("This sign-in link does not match the agent that registered.");
    if (b.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(String(b.code_challenge))) throw new Error("The agent must use PKCE (S256).");
    const address = String(b.address).startsWith("addr") ? String(b.address) : bech32FromHex(String(b.address));
    const issued = Date.parse(String(b.issuedAt));
    if (!(Math.abs(Date.now() - issued) < 10 * 60_000)) throw new Error("The signed message is too old. Sign again.");
    const message = loginMessage({ client: client.n, address, issuedAt: String(b.issuedAt), returnsTo: new URL(b.redirect_uri).host, challenge: b.code_challenge });
    const ok = await checkSignature(Buffer.from(message).toString("hex"), { signature: String(b.signature), key: String(b.key) }, address);
    if (!ok) throw new Error("The signature does not match this wallet.");
    const code = seal("code", { a: address, c: clientTag(b.client_id), r: b.redirect_uri, ch: b.code_challenge }, 300);
    const to = new URL(b.redirect_uri);
    to.searchParams.set("code", code);
    if (b.state) to.searchParams.set("state", String(b.state));
    return sameOrigin(json({ redirect: to.toString(), address }));
  } catch (e) {
    return sameOrigin(json({ error: e instanceof Error ? e.message : String(e) }, 400));
  }
}
