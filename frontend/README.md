# Praetor app (Next.js)

The browser connects a CIP-30 wallet (Lace, Eternl) set to **preprod**. Transactions are built on the server (`app/api/tx`) with the `praetor-off-chain` library, signed in the wallet, then completed and submitted by `app/api/submit`. Provider keys, the oracle signer and the faucet key stay on the server.

Pages: landing (`public/landing.html`), Trade (`/app`), Pool (`/app/pool`), Dashboard (`/app/dashboard`), Liquidate (`/app/liquidate`).

The hosted liquidator MCP server lives at `/mcp`. An agent signs in with the user's wallet through standard MCP OAuth: discovery under `/.well-known/`, `/oauth/register`, the sign-in page `/app/authorize` (CIP-8 signed message) and `/oauth/token`. See [`../mcp/README.md`](../mcp/README.md).

```bash
cp .env.example .env.local   # DEMETER_API_KEY or BLOCKFROST_PROJECT_ID, ORACLE_SIGNER_SEED, FAUCET_MNEMONIC
just frontend                # from the repo root, then open http://localhost:3000
```

The deployment is read from `../deployments/preprod.json` (or `PRAETOR_DEPLOYMENT`).
