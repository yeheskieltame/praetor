import { PraetorClient } from "praetor-mcp/praetor";
import { httpHandler } from "praetor-mcp/tools";

import { open, origin } from "@/lib/oauth";

// The hosted liquidator MCP: add https://praetor-fi.vercel.app/mcp to any agent. The agent
// first sends you to sign in with your Cardano wallet (OAuth, see /oauth and /app/authorize);
// Praetor's keeper wallet then signs and pays the network fees, and every liquidation fee
// goes to the wallet you signed in with. No seed phrase ever comes here.
export const dynamic = "force-dynamic";
export const maxDuration = 300; // a sweep waits for each liquidation to confirm

// The keeper signs what this API builds, so its address is fixed here, never taken from the request's Host.
const api = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : `http://127.0.0.1:${process.env.PORT ?? 3000}`;
const handler = httpHandler((_request, address) => new PraetorClient(api, process.env.FAUCET_MNEMONIC ?? "", { keeper: true, payout: address }));

async function serve(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const access = open<{ a: string; c: string }>("access", token);
  if (!access) {
    const challenge = `Bearer resource_metadata="${origin(request)}/.well-known/oauth-protected-resource/mcp"${token ? ', error="invalid_token"' : ""}`;
    return new Response(JSON.stringify({ error: "Sign in with your Cardano wallet to use the Praetor MCP server." }), {
      status: 401,
      headers: { "content-type": "application/json", "www-authenticate": challenge },
    });
  }
  return handler.fetch(request, { authInfo: { token, clientId: access.c, scopes: ["liquidate"], expiresAt: access.exp, extra: { address: access.a } } });
}

export { serve as DELETE, serve as GET, serve as POST };
