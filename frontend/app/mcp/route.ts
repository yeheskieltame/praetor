import { PraetorClient } from "praetor-mcp/praetor";
import { httpHandler } from "praetor-mcp/tools";

// The hosted liquidator MCP: add https://praetor-fi.vercel.app/mcp?payout=addr_test1... to any agent.
// Praetor's keeper wallet (the faucet/deployer key) signs and pays the network fees; the
// liquidation fee goes to `payout`. Nobody hands their seed phrase to this server.
export const dynamic = "force-dynamic";
export const maxDuration = 300; // a sweep waits for each liquidation to confirm

const handler = httpHandler((request) => {
  const url = new URL(request.url);
  const payout = url.searchParams.get("payout")?.trim() || undefined;
  return new PraetorClient(url.origin, process.env.FAUCET_MNEMONIC ?? "", { payTo: payout, needsPayTo: true });
});

// Next passes its route context as the second argument; the handler must not see it.
const serve = (request: Request) => handler.fetch(request);
export { serve as DELETE, serve as GET, serve as POST };
