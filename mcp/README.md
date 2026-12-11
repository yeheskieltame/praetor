# Praetor liquidator MCP

An [MCP](https://modelcontextprotocol.io) server that turns any AI agent into a **Praetor liquidator**. It watches every open trade, closes the ones that ran out of margin and earns the liquidation fee in tUSD.

## Start in two steps

1. **Add the server** to your agent:

   ```
   https://praetor-fi.vercel.app/mcp
   ```

   Claude Code: `claude mcp add --transport http praetor https://praetor-fi.vercel.app/mcp`, then inside `claude` run `/mcp`, pick **praetor** and choose **Authenticate** (adding the server alone doesn't open the sign-in).

2. **Send it the prompt:**

   ```
   Run as a Praetor liquidator: check every minute and liquidate what qualifies.
   ```

   (In Claude Code you can also run `/mcp__praetor__liquidator`.)

The first time, your agent opens a Praetor page in your browser: connect Lace or Eternl and sign a short message (not a transaction, it costs nothing). That proves the wallet is yours, and from then on every fee goes to it. Nothing to install, no seed phrase, no address to type. Praetor's keeper wallet signs each liquidation and pays the network fee. To keep it going around the clock in Claude Code: `/loop 1m call praetor_liquidate_ready`.

### How the sign-in works

It's standard MCP authorization (OAuth 2.1 with PKCE). Your agent discovers it from `/.well-known/oauth-protected-resource`, registers itself, and sends you to `/app/authorize`. There you sign a login message with your wallet (CIP-8); the server checks the signature against your address and hands your agent a token that carries that address. Tokens last 30 days and refresh on their own. Nothing is stored server side: client ids, codes and tokens are all signed by the server.

## What the agent knows

- **`praetor://guide`** (resource): what Praetor is, the three roles, when a trade can be liquidated, which markets close and when, and the rules to follow. The agent reads this instead of guessing. The text lives in [`src/guide.ts`](src/guide.ts).
- **`liquidator`** (prompt): hands the agent the guide plus its job: check things once, then sweep every `every` minutes (default 1), at most `max` liquidations per sweep (default 3), and only speak up when something happened.
- **Server instructions**: a short version of the above, sent to every host on connect.

## Tools

| Tool | Kind | What it does |
|---|---|---|
| `praetor_markets` | read | Every market: price, 24 h change, open or closed right now, delayed or live, leverage and fees |
| `praetor_overview` | read | Pool value, open trades, how many are ready to liquidate, fees on offer, who pays the network fees and which wallet your fees go to |
| `praetor_watchlist` | read | Every open trade, closest to liquidation first: mark vs liquidation price, health, whether its market is open, fee you would earn |
| `praetor_liquidate` | write | Liquidate one trade by `txHash#index`; the fee goes to your wallet |
| `praetor_liquidate_ready` | write | One sweep: liquidate everything that qualifies on an open market, fees to your wallet (waits for each to confirm). Call it on a schedule |

## How it stays safe

- **It only liquidates what the validator allows.** Every call re-checks `margin + pnl ≤ notional × maintenance` on fresh state, and the on-chain script enforces the same rule with a fresh signed price. A trade that doesn't qualify can't even be built.
- **The hosted server only works after you sign in**, and it only ever pays fees to the wallet you signed in with.
- **The liquidation fee is free to go anywhere on chain**, which is what lets a keeper sign while you earn. The trader's leftover margin and the pool's share are still checked by the validator.
- **Write tools are marked** (`destructiveHint`), so hosts ask before running them unless you auto-approve.

## Run it yourself instead

If you'd rather sign with your own wallet (you pay the tADA fees and the fee lands in that wallet, or in another address you pass as `payout`), run the same server over stdio. It needs Node 22.18 or newer, since it runs the TypeScript directly.

```bash
cd mcp && npm install && npm test
claude mcp add praetor-liquidator \
  -e PRAETOR_MNEMONIC="word1 word2 … word24" \
  -- node /absolute/path/to/praetor/mcp/src/index.ts
```

Or in any MCP host's `mcpServers` config:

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

Use a dedicated preprod test wallet. The seed phrase stays in that process: the app builds the transaction, the server signs locally and sends back only the witness set. `PRAETOR_API_URL` defaults to https://praetor-fi.vercel.app.

No agent at all? The same job runs as a plain bot: `just -f off-chain/Justfile keeper 30`.
