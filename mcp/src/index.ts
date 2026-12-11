#!/usr/bin/env node
// Praetor liquidator MCP server over stdio, signing with your own wallet. The
// hosted version needs no install: https://praetor-fi.vercel.app/mcp?payout=addr_test1...
//
//   PRAETOR_API_URL   the Praetor app to use (default https://praetor-fi.vercel.app)
//   PRAETOR_MNEMONIC  seed phrase of a preprod test wallet; needed only to liquidate
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

import { PraetorClient } from "./praetor.ts";
import { createServer } from "./tools.ts";

const client = new PraetorClient(process.env.PRAETOR_API_URL ?? "https://praetor-fi.vercel.app", process.env.PRAETOR_MNEMONIC ?? "");
await createServer(client).connect(new StdioServerTransport());
