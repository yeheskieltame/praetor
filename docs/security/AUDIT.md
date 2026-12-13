# Praetor security audit

**Date:** 12 December 2026 · **Audited commit:** `7406e46` · **Fixed in:** validator v6 (preprod), app and off-chain on the same branch

We attacked our own protocol before shipping it. Nine attacker agents went through the validator and the app, each told to break one thing and to bring a concrete transaction as proof. They found three real holes in the validator and five in the app. All of them are fixed, the validator is redeployed as v6, and every fix has a test that fails on the old code.

This is an AI-assisted internal audit, not a paid third-party one. It's the first line of defence, and it's why the fixes below exist. A professional audit is still on the road to mainnet.

## How we audited

| Part | Method | What it does |
|---|---|---|
| Aiken validator | [`aiken-auditor`](#the-aiken-auditor), our Cardano port of [Pashov Audit Group's `solidity-auditor`](https://github.com/pashov/skills) | Five attacker agents in parallel, nine eUTxO specialties between them (double satisfaction, value and tokens, datum and thread, time and oracle, auth and Settings, math and economics, invariants, redeemer composition, and a gap hunter for what falls between them). A finding needs a concrete transaction that passes the validator and moves value. Without that proof it stays a lead. |
| App, API, OAuth, MCP | [Cloudflare's `security-audit` skill](https://github.com/cloudflare/security-audit-skill) | The app split into units (sign-in and MCP; API and server). One read-only reviewer per unit follows each input from the request to where it's used, then checks every claim again against the code. |

Every finding went through Pashov's four gates before we accepted it: the code path really exists, the attacker really controls the inputs, nothing else in the transaction stops it, and the value moved is real. Findings reported by several agents were merged.

### The aiken-auditor

Pashov's skill is written for Solidity: reentrancy, `delegatecall`, storage collisions. Those bugs don't exist on Cardano. What does exist is double satisfaction, unbounded validity ranges, datum hijacking and tokens smuggled into outputs. So we kept Pashov's discipline (attacker mindset, proof or it's a lead, four gates, confidence threshold 75) and rewrote the attack classes, the agents and the "safe pattern" list for eUTxO. It's a reusable Claude Code skill. Pashov's work is MIT licensed and credited in the skill.

## Results

| ID | Where | Severity | Finding | Status |
|---|---|---|---|---|
| PR-01 | Validator, oracle | **High** | A signed price could be kept for 5 to 30 minutes and used only once the market had moved | **Fixed in v6** |
| PR-02 | Validator, math | Medium | A trade far past its max gain stopped paying the borrow fee | **Fixed in v6** |
| PR-03 | Validator, liquidation | Low | A trader could liquidate themselves to skip the close fee | **Fixed in v6** |
| PR-04 | Validator, liquidation | Low | The liquidator kept the ADA the trader locked in the position | **Fixed in v6** |
| PR-05 | Validator, Settings | Info | The admin could list a market whose max-leverage trades open already liquidatable | **Fixed in v6** |
| APP-01 | Off-chain reads | **High** | One junk UTxO sent to the pool address broke the app for everyone | **Fixed** |
| APP-02 | Hosted MCP | Medium | The keeper signed whatever came back from an address taken from the request | **Fixed** |
| APP-03 | Faucet | Medium | Anyone could drain the faucet, which also pays the keeper's fees | **Mitigated** |
| APP-04 | `/api/activity` | Medium | An address parameter could rewrite the provider request and burn quota | **Fixed** |
| APP-05 | Wallet sign-in | Low | A sign-in signature wasn't tied to the request it was made for | **Fixed** |
| APP-06 | OAuth keys | Low | Tokens fell back to a public signing key if no secret was set | **Fixed** |
| APP-07 | API, keeper | Info | Leverage wasn't checked server-side; one bad UTxO stopped the CLI keeper | **Fixed** |
| PR-06 | Validator, LP pricing | Medium | Deposit right before a liquidation, withdraw right after | Known limit |
| PR-07 | Testnet oracle | Medium (testnet) | Oil and food run on delayed data that live traders can see ahead of | Known limit |

## Validator findings

### PR-01 · A signed price was a free option (High) · fixed in v6

Found by five of the nine agents independently.

**Before.** The signer puts the feed, price, source time and the pool input in each signature, and the validator only checked that the price was fresh: up to 5 minutes old for crypto, gold and indices, and 30 minutes for oil and food. `/api/tx` hands a freshly signed price to anyone who asks, inside the unsigned transaction.

**The attack.** Ask for a quote, don't sign anything, and wait. If BTC rises 0.5% in the next three minutes, build your own Open with the old quote and close in the next block at the live price. If it falls, throw the quote away. Every round wins, and the LPs pay. On BTC at 5x, one round made about +15 tUSD per 1,000 tUSD of margin, and a liquidator could do the same to pick the worst price of the last 5 minutes for someone else's trade.

**After.** Every signed price now carries an expiry, set by the signer two minutes after signing and covered by the signature (`valid_until_ms`, message prefix `PRAETOR3`). A transaction's upper bound can't pass it. Two minutes covers a wallet popup and a Cardano block. The builder's window shrank from 235 s to 155 s to fit inside it.

```aiken
// on-chain/lib/praetor/oracle.ak
expect fresh(tx, p.timestamp_ms, max_staleness_ms)
let (_, upper) = window(tx)
expect upper <= p.valid_until_ms
```

**Tests.** `signed_used_after_expiry` (fresh by staleness, past the expiry: rejected), `signed_expiry_tampered` (a longer expiry breaks the signature), and the price-message vector shared with the TypeScript signer.

**What's left.** A two-minute option instead of a 5 or 30 minute one. It's smaller than the 0.2% round-trip fee on almost every two-minute move. Closing it completely needs two-step orders (commit now, fill at the next oracle price), which is on the roadmap with the batcher.

### PR-02 · The borrow fee disappeared past the max gain (Medium) · fixed in v6

**Before.** The validator subtracted the borrow fee from the raw PnL and then capped the payout at margin + reserve. Once a trade was further in profit than its reserve, the cap swallowed the fee.

**The attack.** Open a long, let it run past its max gain, and hold it. The LPs' reserve stays locked, which blocks their withdrawals and new trades, and the borrow fee that exists to stop exactly this is never paid. On a 1,000 tUSD margin, a year of holding cost 0 instead of 913 tUSD.

**After.** PnL is capped at the reserve first, then the fee comes off.

```aiken
// on-chain/lib/praetor/pool.ak, net_pnl
min(math.pnl(ps.side, ps.notional, ps.entry, exit), ps.reserve) - math.borrow_fee(...)
```

**Tests.** `close_past_max_gain_pays_borrow_fee` passes; `close_past_max_gain_skipping_borrow_fee_fails` uses the old payout and is rejected.

### PR-03 · Liquidating yourself skipped the close fee (Low) · fixed in v6

**Before.** Liquidation charged no close fee and let the liquidator be anyone, including the owner. A trader at the edge could liquidate their own trade, take the liquidator's fee and skip the close fee owed to LPs and the treasury.

**After.** A liquidation takes the close fee first and keeps it in the pool, then pays the liquidator, then the owner. Self-liquidating now pays exactly what closing pays.

**Tests.** `self_liquidation_pays_like_close`, `liquidation_fee_first`, and `liquidate_skipping_close_fee_fails` (the old split is rejected).

### PR-04 · The liquidator kept the trader's ADA (Low) · fixed in v6

**Before.** Every position UTxO holds about 2 ADA that the trader paid at open. The validator checked the owner's tUSD on liquidation but not the ADA, so the liquidator could keep it, even when the trade had nothing left.

**After.** The owner's output must carry at least the position's ADA. Our own builder already sent it back before v6; now the validator requires it.

**Test.** `liquidate_keeping_position_ada_fails`.

### PR-05 · A market could open already liquidatable (Info) · fixed in v6

`valid_market` now also requires `max_leverage × maintenance margin < 100%`. Our markets were fine (5 × 8% and 10 × 5%), but an admin typo could have listed a market where every max-leverage trade is liquidated the moment it opens. Tests: `market_bounds_ok`, `market_liquidatable_at_open_rejected`.

## App findings

### APP-01 · One junk UTxO broke the app for everyone (High) · fixed

Anyone can send an output to a script address. A UTxO with a malformed datum made `positions()` throw, which took down `/api/state`, every close and liquidation build, the MCP tools and the CLI keeper, permanently and for 1.2 tADA. A well-formed fake position without its NFT showed up as a real trade that could never be settled.

Now `positions()` only reads UTxOs holding exactly one position NFT, and skips any datum it can't parse. Test: "skips junk sent to the script address instead of failing every read".

### APP-02 · The keeper trusted the request's own address (Medium) · fixed

The hosted MCP built its API client from `request.url`, then signed whatever transaction that API returned with the keeper key. If a proxy ever let a client choose the Host header, an attacker with any valid token could point the keeper at their own server and get it to sign anything. The API address is now fixed from the deployment, never taken from the request.

### APP-03 · The faucet could be drained (Medium) · mitigated

The 10-minute limit was per address, so new addresses got around it, and the faucet wallet also pays the keeper's network fees. Drips are now limited per address, per IP and to 60 an hour, and a failed drip doesn't count. The full fix (separate faucet and keeper wallets and a shared rate-limit store) is listed for mainnet; on testnet the faucet only gives out test money.

### APP-04 · `/api/activity` could rewrite the provider request (Medium) · fixed

The address went into the provider URL as typed, so `addr_test1…/transactions?count=100#` turned one request into about a hundred. Addresses are now decoded and re-encoded before use, so only a real address reaches the URL.

### APP-05 · A sign-in signature could be replayed (Low) · fixed

The message a wallet signs to sign in to the hosted MCP named the agent and the wallet, but not the request. A signature captured once could be replayed for a different OAuth client within 10 minutes. The message now includes where you'll be sent back to and the agent's PKCE challenge, the sign-in page shows that host, and the approve endpoint no longer allows cross-site reads. Today a token only decides where liquidation fees go, so the impact was nil, but it would matter the day a token could do more.

### APP-06 · A public fallback key for tokens (Low) · fixed

With no secret configured, OAuth tokens were signed with a constant anyone could compute. The server now refuses to sign at all without a secret.

### APP-07 · Small hardening (Info) · fixed

`/api/tx` rejects a leverage that isn't a whole number from 1 (the validator also enforces it), and the CLI keeper logs and carries on when one read fails instead of exiting.

## v7 after-hours pricing

v7 lets food, oil and the indices trade while their exchange is closed: the price is the last close moved by the pool's long/short skew (spec §15). Before it went to preprod, one attacker agent went at the new code in three rounds, each with scratch Aiken tests as proof.

### V7-01 · A live open could cash in its own skew after hours (High) · fixed

**Before:** the after-hours price counted all open interest, including positions opened at the plain live price. Open a 500k coffee long at the live close just before the exchange shuts, close it after hours, and the close sells at the close plus half the band: about 47,750 tUSD from LPs, every time the exchange closes.
**After:** each market's open interest carries an `anchor`, the skew after the last live trade. After-hours prices move from the anchor, so that close now sells below the close and the long pays for its own impact. Tests: `closed_close_of_a_live_open_collecting_its_own_skew_fails`, `closed_close_of_a_live_open_pays_its_impact_ok`, `live_open_without_re_anchoring_fails`; removing the anchor makes them fail.

### V7-02 · A big trade across the clamp edge got a mispriced fill (High) · fixed

**Before:** with the anchor, the skew could move up to twice `max_oi` from it, and the formula clamped. A trade whose midpoint sat at the clamp edge was priced at the flat end for its whole size, worth about 4% of `max_oi` per closure.
**After:** an after-hours trade that would take the skew more than `max_oi` from the anchor waits for the reopen, so the price is always one straight line. Tests: `skew_price_past_max_oi_from_the_anchor_fails`, `skew_price_start_past_max_oi_fails`; removing the bound makes them fail.

### V7-03 · Trade order still left an edge at a 20% band (Medium) · fixed

**Before:** PnL is measured on notional, so the order of trades along the curve can earn a little. With the band at 20%, a random search over trade sequences found it beating fees below about 70 bps per side.
**After:** the band stops at 10% and the after-hours fee is at least `band² / 3` (34 bps). The same search finds no profitable sequence, and the reviewer's own estimate for the worst ordering came to 0.17% against 0.68% in fees.

**Round three** found nothing exploitable. What it confirmed: a tiny live trade can't fake the anchor, a market with no entry starts at zero, the price never drops below 0.9× the close, rounding still goes against the trader, and the new bound only delays a trade to the reopen. Someone can pay about 5% impact plus fees to hold other closes until then, which we list as a known limit.

## Known limits we're keeping for now

- **PR-06 · LP pricing at book value.** PLP is valued at free + reserved and ignores open trades. Someone can deposit just before liquidating a losing trade and withdraw right after, taking most of what the existing LPs earned from it. It's in the README's known limits. The fix is a mark-to-market NAV or a delay on LP exits, and both need more than one pool transaction per block, so they come with the batcher.
- **PR-07 · Delayed testnet feeds.** Oil and food are priced from public futures data that is 10 to 20 minutes behind, because Pyth Lazer access isn't live yet. Someone with live CME or ICE prices can see where the oracle is going. The app labels these markets as delayed. Pyth Lazer removes the delay.

### Leads (no working proof, but worth watching)

- **Pool contention.** With one pool UTxO, someone could fill every block with tiny deposits to delay a liquidation. It costs about 0.3 ADA per block. The batcher removes the single point.
- **Feed retirement.** Closing and liquidating need a fresh price. If a feed stopped forever, its trades and their reserve would be stuck. A settle-at-last-price escape hatch is on the list.
- **Admin key.** Closing the Settings UTxO would freeze exits, and on testnet the admin key is also the hosted keeper. On mainnet Settings moves behind a multisig.
- **Payout stake key.** The owner's output is checked by payment key only, so a liquidator can pick its stake key. The funds stay the owner's; some wallets just don't show them.
- **Pyth Lazer lookback.** When we switch to Pyth, any update in the staleness window verifies, the same option PR-01 closed for the signer. Pyth markets will need a much tighter window.

## What held

Every agent also listed the attacks that failed and the line that stopped them. A few of them:

- Paying two positions with one output (double satisfaction): payouts are tagged with the spent UTxO, and only one position settles per transaction.
- Spending a position without the pool, or the pool with a position's redeemer.
- Minting extra LP tokens or position NFTs, or a second pool NFT.
- Replaying a signed price on another pool input, or for another feed.
- Backdating `opened_at` or the validity window to shrink the borrow fee.
- A fake Settings UTxO, or Settings values outside their on-chain bounds.
- Stuffing tokens or a reference script into the pool or a position.
- Closing someone else's trade, or liquidating a healthy one.
- Withdrawing reserved liquidity, or the last LP leaving while trades are open.
- Donation and first-depositor share-inflation tricks.
- In the app: forging a token, swapping the redirect, stealing a code without its PKCE verifier, script injection through the agent's name, and getting the server to co-sign a transaction it didn't build.

## Verification

- `aiken check`: 119 checks pass, 61 of them attacks that must be rejected (55 before the audit).
- Off-chain and MCP unit tests pass, including the new junk-UTxO and close-fee cases.
- Full devnet lifecycle passes: deploy, open, close in profit, open, liquidate, with the pool balance checked to the last unit.
- On preprod, v6 is deployed and a real BTC trade was opened and closed through the new oracle message.
