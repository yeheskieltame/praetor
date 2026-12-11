import { PraetorClient } from "praetor-mcp/praetor";
import { httpHandler } from "praetor-mcp/tools";

// The hosted liquidator MCP: add https://praetor-fi.vercel.app/mcp to any agent. Praetor's
// keeper wallet (the faucet/deployer key) signs and pays the network fees; the agent asks its
// user for a payout address and passes it on each liquidation. No seed phrase ever comes here.
export const dynamic = "force-dynamic";
export const maxDuration = 300; // a sweep waits for each liquidation to confirm

const handler = httpHandler((request) => new PraetorClient(new URL(request.url).origin, process.env.FAUCET_MNEMONIC ?? "", { keeper: true }));

// Next passes its route context as the second argument; the handler must not see it.
const serve = (request: Request) => handler.fetch(request);
export { serve as DELETE, serve as GET, serve as POST };
