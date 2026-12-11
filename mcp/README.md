# Praetor liquidator MCP

An [MCP](https://modelcontextprotocol.io) server that lets an always-on AI agent act as a **Praetor liquidator**: it watches every open trade and liquidates the ones whose equity fell to their maintenance margin, earning the liquidation fee into your own wallet.

## How it stays safe

- **Your seed phrase never leaves this process.** The server asks the Praetor app to build the transaction (with a fresh, verified oracle price), signs it locally and sends back only the witness set. It is the same flow a browser wallet uses.
- **It only liquidates what the validator allows.** Every call re-checks `margin + pnl ≤ notional × maintenance` on fresh state; the on-chain script enforces the same rule.
- **Write tools are marked** (`destructiveHint`), so hosts ask before running them unless you auto-approve.
- Use a **dedicated preprod test wallet** with a few tADA for fees.

## Tools

| Tool | Kind | What it does |
|---|---|---|
| `praetor_overview` | read | Pool value, open trades, how many are ready to liquidate, fees on offer, your wallet's balances |
| `praetor_watchlist` | read | Every open trade, closest to liquidation first: mark vs liquidation price, health, fee you would earn |
| `praetor_liquidate` | write | Liquidate one trade by `txHash#index` |
| `praetor_liquidate_ready` | write | One sweep: liquidate everything that qualifies now (waits for each to confirm). Call it on a schedule |

## Run it

Requires Node ≥ 22.18 (runs the TypeScript directly) and a running Praetor app (`just frontend`, or a hosted URL).

```bash
cd mcp && npm install && npm test
```

**Claude Code**

```bash
claude mcp add praetor-liquidator \
  -e PRAETOR_API_URL=https://praetor-lemon.vercel.app \
  -e PRAETOR_MNEMONIC="word1 word2 … word24" \
  -- node /absolute/path/to/praetor/mcp/src/index.ts
```

Then keep it running around the clock, for example with `/loop 1m call praetor_liquidate_ready`.

**Claude Desktop or any MCP host** (`mcpServers` config)

```json
{
  "mcpServers": {
    "praetor-liquidator": {
      "command": "node",
      "args": ["/absolute/path/to/praetor/mcp/src/index.ts"],
      "env": { "PRAETOR_API_URL": "https://praetor-lemon.vercel.app", "PRAETOR_MNEMONIC": "word1 word2 … word24" }
    }
  }
}
```

No agent? The same job runs as a plain bot: `just -f off-chain/Justfile keeper 30`.
