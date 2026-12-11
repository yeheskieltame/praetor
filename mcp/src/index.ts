#!/usr/bin/env node
// Praetor liquidator MCP server (stdio). Give it to an always-on agent and it can
// watch every open Praetor trade and liquidate the ones that qualify, earning the
// liquidation fee into the agent owner's wallet.
//
//   PRAETOR_API_URL   the Praetor app to use (default https://praetor-lemon.vercel.app)
//   PRAETOR_MNEMONIC  seed phrase of a preprod test wallet; needed only to liquidate
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

import { PraetorClient } from "./praetor.ts";
import { type Assessment, rank } from "./risk.ts";

const client = new PraetorClient(process.env.PRAETOR_API_URL ?? "https://praetor-lemon.vercel.app", process.env.PRAETOR_MNEMONIC ?? "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const text = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] });
const explorer = (txHash: string) => `https://preprod.cardanoscan.io/transaction/${txHash}`;

const server = new McpServer(
  { name: "praetor-liquidator", version: "0.1.0" },
  {
    instructions:
      "Praetor is a long/short market on commodities, indices and crypto on Cardano preprod. " +
      "As a liquidator you earn a fee for closing trades whose equity fell to their maintenance margin. " +
      "On a schedule (every minute is plenty), call praetor_liquidate_ready; use praetor_watchlist to see what is close. " +
      "Amounts are in tUSD (test stablecoin). Liquidating spends a little tADA for fees from the configured wallet.",
  },
);

server.registerTool(
  "praetor_overview",
  {
    title: "Praetor overview",
    description: "Pool value, how much of it backs open trades, how many trades are open and ready to liquidate, and the liquidator wallet's balances.",
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async () => {
    const s = await client.state();
    const ranked = rank(s.positions, s.markets);
    const ready = ranked.filter((r) => r.liquidatable);
    const poolValue = (Number(s.pool.stable) + Number(s.pool.reserved)) / 1e6;
    return text({
      app: client.api,
      oracle: s.oracle === "pyth" ? "Pyth Lazer" : "signed fallback",
      poolValueTusd: poolValue,
      reservedForTradesTusd: Number(s.pool.reserved) / 1e6,
      openTrades: ranked.length,
      readyToLiquidate: ready.length,
      feesOnOfferTusd: Math.round(ready.reduce((a, r) => a + r.feeTusd, 0) * 100) / 100,
      liquidatorWallet: s.wallet ? { address: s.wallet.address, tUSD: Number(s.wallet.stable) / 1e6, tADA: Number(s.wallet.lovelace) / 1e6 } : "not configured (set PRAETOR_MNEMONIC to liquidate)",
    });
  },
);

server.registerTool(
  "praetor_watchlist",
  {
    title: "Open trades by risk",
    description:
      "Every open Praetor trade, closest to liquidation first: market, side, size, mark vs liquidation price, health (share of margin cushion left, 0 = liquidatable) and the fee a liquidator would earn now.",
    inputSchema: z.object({
      onlyReady: z.boolean().default(false).describe("Return only trades that can be liquidated right now"),
      limit: z.number().int().min(1).max(100).default(20).describe("Maximum number of trades to return"),
    }),
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async ({ onlyReady, limit }) => {
    const s = await client.state();
    const rows = rank(s.positions, s.markets).filter((r) => !onlyReady || r.liquidatable);
    return text({ count: rows.length, trades: rows.slice(0, limit) });
  },
);

server.registerTool(
  "praetor_liquidate",
  {
    title: "Liquidate one trade",
    description:
      "Liquidate one Praetor trade by its ref (txHash#index from praetor_watchlist). Checks it is still liquidatable, then builds the transaction with a fresh oracle price, signs it with the configured wallet and submits it. Returns the transaction hash.",
    inputSchema: z.object({ ref: z.string().regex(/^[0-9a-f]{64}#\d+$/).describe("Position reference, txHash#index") }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  async ({ ref }) => {
    const s = await client.state();
    const target = rank(s.positions, s.markets).find((r) => r.ref === ref);
    if (!target) return { ...text({ error: "That trade is no longer open." }), isError: true };
    if (!target.liquidatable) return { ...text({ error: "Not liquidatable yet.", health: target.health, liquidationPrice: target.liquidationPrice, mark: target.mark }), isError: true };
    const txHash = await client.liquidate(ref);
    return text({ liquidated: ref, market: target.market, expectedFeeTusd: target.feeTusd, txHash, explorer: explorer(txHash) });
  },
);

server.registerTool(
  "praetor_liquidate_ready",
  {
    title: "Liquidate everything that qualifies",
    description:
      "One liquidation sweep: liquidates every trade that qualifies right now, one after another (each waits for the previous to confirm, about 20 s), up to `max`. Safe to call on a schedule; does nothing when no trade qualifies.",
    inputSchema: z.object({ max: z.number().int().min(1).max(10).default(3).describe("Most liquidations in this sweep") }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
  async ({ max }) => {
    const done: { ref: string; market: string; expectedFeeTusd: number; txHash?: string; error?: string }[] = [];
    for (let i = 0; i < max; i++) {
      const s = await client.state();
      const next: Assessment | undefined = rank(s.positions, s.markets).find((r) => r.liquidatable && !done.some((d) => d.ref === r.ref));
      if (!next) break;
      try {
        const txHash = await client.liquidate(next.ref);
        done.push({ ref: next.ref, market: next.market, expectedFeeTusd: next.feeTusd, txHash });
        // the next liquidation spends the pool output this one creates: wait for it
        for (let t = 0; t < 30 && !(await client.confirmed(txHash).catch(() => false)); t++) await sleep(4_000);
      } catch (e) {
        done.push({ ref: next.ref, market: next.market, expectedFeeTusd: next.feeTusd, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return text(done.length ? { liquidations: done.map((d) => (d.txHash ? { ...d, explorer: explorer(d.txHash) } : d)) } : { liquidations: [], note: "Nothing to liquidate right now." });
  },
);

await server.connect(new StdioServerTransport());
