# Security

Praetor runs on the Cardano preprod testnet with test tokens only. Nothing here holds real money yet.

## Audit

The contract and the app were audited on 12 December 2026:

- **The contract** with Pashov Audit Group's open-source auditor skills, ported from Solidity to Cardano.
- **The app, the API and the agent sign-in** with Cloudflare's open-source security-audit skill.

They found 14 issues. 12 are fixed and the contract is redeployed as v6; 2 are known testnet limits. Each one is written up, before and after, in [`docs/security/AUDIT.md`](docs/security/AUDIT.md).

This was an AI-assisted audit. A paid third-party audit comes before mainnet.

## Reporting a problem

If you find a way to break the contract or the app, please don't post the details in public. Open an issue titled "Security" with no details and we'll reach out to you privately. Then tell us what you did and what happened.
