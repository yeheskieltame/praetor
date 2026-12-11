# Praetor liquidator MCP

An [MCP](https://modelcontextprotocol.io) server that lets an always-on AI agent act as a **Praetor liquidator**: it watches every open trade and liquidates the ones whose equity fell to their maintenance margin, earning the liquidation fee into your own wallet.

## How it stays safe

- **Your seed phrase never leaves this process.** The server asks the Praetor app to build the transaction (with a fresh, verified oracle price), signs it locally and sends back only the witness set. It is the same flow a browser wallet uses.
- **It only liquidates what the validator allows.** Every call re-checks `margin + pnl ≤ notional × maintenance` on fresh state; the on-chain script enforces the same rule.
- **Write tools are marked** (`destructiveHint`), so hosts ask before running them unless you auto-approve.
- Use a **dedicated preprod test wallet** with a few tADA for fees.

## What the agent knows

- **`praetor://guide`** (resource): what Praetor is, the three roles, when a trade can be liquidated, which markets close and when, and the rules to follow. The agent reads this instead of guessing. The text lives in [`src/guide.md`](src/guide.md).
- **`liquidator`** (prompt): hands the agent the guide plus its job: check the wallet once, then sweep every `every` minutes (default 1), at most `max` liquidations per sweep (default 3), and only speak up when something happened.
- **Server instructions**: a short version of the above, sent to every host on connect.

## Tools

| Tool | Kind | What it does |
|---|---|---|
| `praetor_markets` | read | Every market: price, 24 h change, open or closed right now, delayed or live, leverage and fees |
| `praetor_overview` | read | Pool value, open trades, how many are ready to liquidate, fees on offer, your wallet's balances |
| `praetor_watchlist` | read | Every open trade, closest to liquidation first: mark vs liquidation price, health, whether its market is open, fee you would earn |
| `praetor_liquidate` | write | Liquidate one trade by `txHash#index` |
| `praetor_liquidate_ready` | write | One sweep: liquidate everything that qualifies on an open market (waits for each to confirm). Call it on a schedule |

## Run your own liquidator bot

1. **Make a preprod wallet** just for the bot (Lace or Eternl, switched to preprod) and put a few test ADA in it from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet). Fees are paid in tADA; your earnings arrive in tUSD.
2. **Get the server.** It needs Node 22.18 or newer (it runs the TypeScript directly):

   ```bash
   git clone <this repo> && cd praetor/mcp && npm install && npm test
   ```

3. **Connect it to your agent** (below). `PRAETOR_API_URL` defaults to the live app, https://praetor-fi.vercel.app, so you only need to pass the seed phrase.
4. **Start it.** In Claude Code, run the prompt `/mcp__praetor-liquidator__liquidator`, or simply ask the agent to "run as a Praetor liquidator". To keep it going around the clock, use `/loop 1m call praetor_liquidate_ready`.

**Claude Code**

```bash
claude mcp add praetor-liquidator \
  -e PRAETOR_MNEMONIC="word1 word2 … word24" \
  -- node /absolute/path/to/praetor/mcp/src/index.ts
```

**Claude Desktop or any MCP host** (`mcpServers` config)

```json
{
  "mcpServers": {
    "praetor-liquidator": {
      "command": "node",
      "args": ["/absolute/path/to/praetor/mcp/src/index.ts"],
      "env": { "PRAETOR_MNEMONIC": "word1 word2 … word24" }
    }
  }
}
```

No agent? The same job runs as a plain bot: `just -f off-chain/Justfile keeper 30`.
