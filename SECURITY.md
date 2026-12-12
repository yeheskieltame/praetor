# Security

Praetor runs on the Cardano preprod testnet with test tokens only. Nothing here holds real money yet.

## Audit

The contract and the app were audited on 12 December 2026 with two open-source security tools:

<p>
<a href="https://github.com/pashov/skills"><img src="assets/readme/logo-pashov.webp" width="40" height="40" alt="Pashov Audit Group"></a>
&nbsp;<b><a href="https://github.com/pashov/skills">Pashov Audit Group skills</a></b> on the contract. Pashov's auditor is built for Solidity, so we ported it to Cardano: the same method, with attacks rewritten for eUTxO.
</p>

<p>
<a href="https://github.com/cloudflare/security-audit-skill"><img src="assets/readme/logo-cloudflare.webp" width="40" height="40" alt="Cloudflare"></a>
&nbsp;<b><a href="https://github.com/cloudflare/security-audit-skill">Cloudflare security-audit</a></b> on the app, the API and the agent sign-in.
</p>

They found 14 issues. 12 are fixed and the contract is redeployed as v6; 2 are known testnet limits. Each one is written up, before and after, in [`docs/security/AUDIT.md`](docs/security/AUDIT.md).

This was an AI-assisted audit. A paid third-party audit comes before mainnet.

## Reporting a problem

If you find a way to break the contract or the app, please don't post the details in public. Open an issue titled "Security" with no details and we'll reach out to you privately. Then tell us what you did and what happened.
