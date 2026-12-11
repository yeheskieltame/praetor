# Praetor dApp (Next.js)

The browser connects a CIP-30 wallet (Lace, Eternl, …) set to **preprod**. Transactions
are built on the server (`app/api/tx`) with the `praetor-off-chain` library, signed in
the wallet, then completed and submitted by `app/api/submit`. Provider keys, the
oracle signer and the faucet key stay on the server.

```bash
cp .env.example .env.local   # fill in BLOCKFROST_PROJECT_ID, ORACLE_SIGNER_SEED, FAUCET_MNEMONIC
just frontend                # from the repo root → http://localhost:3000
```

The deployment is read from `../deployments/preprod.json` (or `PRAETOR_DEPLOYMENT`).
