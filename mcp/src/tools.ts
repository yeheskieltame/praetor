// Everything the agent sees: the guide, the `liquidator` prompt and the tools.
// Served over stdio (index.ts, your own wallet signs) and over HTTP (the hosted
// app at /mcp, where the user signs in with their wallet, Praetor's keeper signs the
// transactions and every fee goes to the signed-in wallet).
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

import { guide } from "./guide.ts";
import { PraetorClient } from "./praetor.ts";
import { type Assessment, rank } from "./risk.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const text = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] });
const explorer = (txHash: string) => `https://preprod.cardanoscan.io/transaction/${txHash}`;
const payoutArg = z
  .string()
  .regex(/^addr_test1[0-9a-z]{50,}$/)
  .optional()
  .describe("Self-hosted only: another preprod address (addr_test1...) to receive the fee. On the hosted server fees always go to the wallet you signed in with.");
/** Where a liquidation's fee goes: the signed-in wallet on the hosted server, else `payout` or the signer. */
const feeTo = (client: PraetorClient, payout?: string) => (client.keeper ? client.payout : payout);
const NOT_SIGNED_IN = "Not signed in: reconnect the Praetor MCP server and sign in with your wallet.";

export function createServer(client: PraetorClient): McpServer {
  const server = new McpServer(
    { name: "praetor-liquidator", version: "0.1.0" },
    {
      instructions:
        "Praetor is a long/short market on food commodities, indices, gold, oil and crypto on Cardano preprod (test money only). " +
        "You act as a liquidator: you close trades that ran out of margin and earn a fee in tUSD. " +
        "Read the praetor://guide resource first, or start from the `liquidator` prompt. " +
        "Every minute or so call praetor_liquidate_ready; praetor_watchlist shows what is close, praetor_markets which markets are open. " +
        "Outside exchange hours food markets still trade, but liquidations wait for the next live price: do not retry them. " +
        (client.keeper
          ? `Your user signed in with their wallet (${client.payout}): every fee goes there. Praetor's keeper signs and pays the network fees, so there is nothing to ask for.`
          : "Your own wallet signs, pays the network fees and keeps the fees, unless you pass `payout`."),
    },
  );

  server.registerResource("guide", "praetor://guide", { title: "How Praetor works, for a liquidator", mimeType: "text/markdown" }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "text/markdown", text: guide }],
  }));

  server.registerPrompt(
    "liquidator",
    {
      title: "Run as a Praetor liquidator",
      description: "Sets the agent up to watch Praetor around the clock and liquidate what qualifies.",
      argsSchema: z.object({
        payout: z.string().optional().describe("Self-hosted only: an address for the fees other than your signing wallet"),
        every: z.string().default("1").describe("Minutes between sweeps"),
        max: z.string().default("3").describe("Most liquidations per sweep"),
      }),
    },
    ({ payout, every, max }) => {
      const where = client.keeper
        ? `I signed in with my wallet (${client.payout}); every fee goes there and Praetor pays the network fees. `
        : payout
          ? `Pass payout ${payout} on every liquidate call. `
          : "";
      return {
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text:
                `${guide}\n\n---\n\nYou are now this Praetor liquidator. ${where}` +
                "Call praetor_overview once and tell me in two lines what you see (pool, open trades, who pays the network fees). " +
                `Then every ${every} minute(s) call praetor_liquidate_ready with max ${max}. Report only when something was liquidated or something is wrong.`,
            },
          },
        ],
      };
    },
  );

  server.registerTool(
    "praetor_markets",
    {
      title: "Markets",
      description: "Every Praetor market: price, 24 h change, whether it is open now (food markets close outside exchange hours), whether its price is delayed, max leverage and fees.",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => {
      const s = await client.state();
      const now = Date.now();
      return text(
        s.markets.map((m) => ({
          market: m.info?.name ?? `feed ${m.feedId}`,
          group: m.info?.group,
          hours: m.info?.hours,
          price: m.quote.price ? Number((Number(m.quote.price.mantissa) * 10 ** m.quote.price.expo).toPrecision(10)) : null,
          change24hPct: m.change24h === null || m.change24h === undefined ? null : Math.round(m.change24h * 10_000) / 100,
          open: !!m.quote.price && now - Number(m.quote.price.timestampMs) <= (m.maxAgeMs ?? Infinity),
          delayed: !!m.delayed,
          maxLeverage: m.maxLeverage,
          maintenancePct: m.maintMarginBps / 100,
          liquidationFeePct: m.liqFeeBps / 100,
          borrowPctPerDay: m.borrowBpsPerDay / 100,
        })),
      );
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
      const actionable = ready.filter((r) => r.marketOpen);
      const poolValue = (Number(s.pool.stable) + Number(s.pool.reserved)) / 1e6;
      return text({
        app: client.api,
        oracle: s.oracle === "pyth" ? "Pyth Lazer" : "signed fallback",
        poolValueTusd: poolValue,
        reservedForTradesTusd: Number(s.pool.reserved) / 1e6,
        openTrades: ranked.length,
        readyToLiquidate: ready.length,
        waitingForMarketToOpen: ready.filter((r) => !r.marketOpen).length,
        feesOnOfferTusd: Math.round(actionable.reduce((a, r) => a + r.feeTusd, 0) * 100) / 100,
        signer: !s.wallet
          ? "none: set PRAETOR_MNEMONIC to liquidate"
          : client.keeper
            ? { who: "Praetor keeper (pays the network fees for you)", tADA: Number(s.wallet.lovelace) / 1e6 }
            : { who: "your wallet", address: s.wallet.address, tUSD: Number(s.wallet.stable) / 1e6, tADA: Number(s.wallet.lovelace) / 1e6 },
        feesGoTo: client.keeper ? (client.payout ?? "not signed in") : (s.wallet?.address ?? "n/a"),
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
        onlyReady: z.boolean().default(false).describe("Return only trades that are liquidatable (check marketOpen before acting)"),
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
      inputSchema: z.object({ ref: z.string().regex(/^[0-9a-f]{64}#\d+$/).describe("Position reference, txHash#index"), payout: payoutArg }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    async ({ ref, payout }) => {
      if (client.keeper && !client.payout) return { ...text({ error: NOT_SIGNED_IN }), isError: true };
      const s = await client.state();
      const target = rank(s.positions, s.markets).find((r) => r.ref === ref);
      if (!target) return { ...text({ error: "That trade is no longer open." }), isError: true };
      if (target.liquidatable && !target.marketOpen) return { ...text({ error: `${target.market} is closed right now (no fresh price). Try again when it opens.` }), isError: true };
      if (!target.liquidatable) return { ...text({ error: "Not liquidatable yet.", health: target.health, liquidationPrice: target.liquidationPrice, mark: target.mark }), isError: true };
      const to = feeTo(client, payout);
      const txHash = await client.liquidate(ref, to);
      return text({ liquidated: ref, market: target.market, expectedFeeTusd: target.feeTusd, paidTo: to ?? "your wallet", txHash, explorer: explorer(txHash) });
    },
  );

  server.registerTool(
    "praetor_liquidate_ready",
    {
      title: "Liquidate everything that qualifies",
      description:
        "One liquidation sweep: liquidates every trade that qualifies right now, one after another (each waits for the previous to confirm, about 20 s), up to `max`. Skips markets that are closed. Safe to call on a schedule; does nothing when no trade qualifies.",
      inputSchema: z.object({ max: z.number().int().min(1).max(10).default(3).describe("Most liquidations in this sweep"), payout: payoutArg }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    async ({ max, payout }) => {
      if (client.keeper && !client.payout) return { ...text({ error: NOT_SIGNED_IN }), isError: true };
      const done: { ref: string; market: string; expectedFeeTusd: number; txHash?: string; error?: string }[] = [];
      for (let i = 0; i < max; i++) {
        const s = await client.state();
        const next: Assessment | undefined = rank(s.positions, s.markets).find((r) => r.liquidatable && r.marketOpen && !done.some((d) => d.ref === r.ref));
        if (!next) break;
        try {
          const txHash = await client.liquidate(next.ref, feeTo(client, payout));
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
  return server;
}

/** Stateless HTTP endpoint (web-standard Request in, Response out), one server per request. */
export function httpHandler(clientFor: (request: Request, signedIn?: string) => PraetorClient) {
  return createMcpHandler(({ requestInfo, authInfo }) => createServer(clientFor(requestInfo!, authInfo?.extra?.address as string | undefined)));
}
