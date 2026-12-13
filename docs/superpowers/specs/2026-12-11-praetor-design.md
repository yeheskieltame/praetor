# Praetor Markets: oracle-priced commodity & equity markets on Cardano

Status: draft for approval · 2026-12-11 · Cardano DevX Hackathon (submission 13 Dec 18:00 UTC)

## 1. Intent and why

Crypto is in a bear market (BTC −51% from ATH, gold −31% from peak) while food inflation bites in
Southeast Asia (Indonesia food CPI +5.61% y/y, Oct 2026). Crypto users have moved to commodity and
equity exposure elsewhere: stocks + commodities are 69% of Hyperliquid's non-BTC/ETH volume
(>$4B/day, Delphi, Nov 2026); Ostium did $843M of WTI in two weeks. **Cardano has zero synthetic
commodity or equity exposure** (Indigo lists only iUSD/iBTC/iETH/iSOL) and one perps venue.

Praetor is a market where traders go long or short on commodities (coffee, cocoa, wheat, corn,
live cattle, gold, oil) and US equity indices, margined in a stablecoin, priced by Pyth on-chain,
with a stablecoin liquidity pool as counterparty (the Ostium/GMX model: no order book, no DEX needed).

Positioning (revised 2026-12-12): (1) today, exposure to assets that are not crypto for Cardano
traders and stablecoin holders who earn nothing (audit gap 2.12); (2) next, price hedging for
producers' intermediaries: cooperatives and exporters go short a crop to lock in its selling price
and offer farmers a fixed price. Individual small businesses and farmers lack the wallets, margin
and scale to hedge directly, so they are not the direct users.

Evidence of gap (Cardano DeFi ecosystem audit, Sept 2026): 2.14 derivatives: "one production
perpetuals venue… no options market"; not possible today: "Hedging inventory on Cardano".

## 2. Goals / non-goals / anti-goals

Goals (all working on preprod, and a judge can try them with a CIP-30 wallet):
- LP: deposit stablecoin → receive pool shares; withdraw shares → stablecoin.
- Trader: open long/short with margin and leverage on a listed market; close at oracle price;
  anyone can liquidate an under-margined position for a fee.
- Risk parameters per market live in a ContractsLibrary **Settings** UTxO (changes delayed).
- Protocol fees accrue to a ContractsLibrary **Smart Wallet** treasury.
- `just build`, `just test` (incl. Yaci devnet e2e) green; validators on preprod, addresses in
  README; `just frontend` runs against preprod with an externally supplied Blockfrost key.
- Profitability pitch PDF in repo.

Non-goals (v1): funding rates, order types beyond market, partial close, cross-margin,
mark-to-market LP pricing, batching for high concurrency, mainnet.

Anti-goals: any admin path that moves pool or trader funds; stale or unauthenticated prices;
instant parameter changes; mock prices presented as live.

## 3. Actors
- **Trader** opens and closes positions.
- **LP** supplies stablecoin liquidity, takes the other side of trades, earns fees and trader losses.
- **Liquidator** is anyone who closes a position past its maintenance margin, and earns a fee for it.
- **Admin** is the proposer and applier of the Settings instance (key in v1). Changes wait `apply_delay`.
- **Treasury** is the ContractsLibrary Smart Wallet that receives the protocol's share of fees.
- **Oracle** is Pyth Lazer on preprod (verified on-chain via Pyth's withdraw script); fallback signed
  oracle (one Ed25519 key) behind the same interface for devnet and in case the Pyth key is late.

## 4. On-chain design (Aiken)

### 4.1 Composed from ContractsLibrary / Pyth
- **Settings** (reference `settings` validator, unchanged). `current` datum = `PraetorConfig`:
  `stable: (PolicyId, AssetName)`, `treasury: Address`, `protocol_fee_share_bps`,
  `markets: List<Market>` where `Market { feed_id, max_leverage, maint_margin_bps, open_fee_bps,
  close_fee_bps, liq_fee_bps, max_gain_bps, max_oi, max_staleness_ms, borrow_bps_per_day, enabled }`.
  Read by every Praetor tx as a **reference input**, authenticated by the Settings NFT.
- **Smart Wallet** holds the treasury.
- **Pyth Lazer** (`pyth-network/pyth-lazer-cardano`): price = `get_updates(pyth_id, tx)` →
  feed by `feed_id`, `price × 10^exponent`; Praetor enforces freshness against the tx validity range.

Oracle module `praetor/oracle`: `price(tx, feed_id) -> Price`, with two implementations selected by a
validator parameter `OracleSource = Pyth { pyth_id } | Signed { vk }`. Signed: redeemer carries
`(feed_id, price, expo, ts, sig)`; checks `verify_ed25519_signature`.

### 4.2 Pool validator (multivalidator: spend + mint), params `settings_policy`, `oracle`
One pool UTxO, identified by a pool thread NFT. Datum `Pool { shares: Int, reserved: Int,
open_interest: List<(feed_id, long, short)> }`. Mint policy = LP share token and position NFTs.

| Action | Rules |
|---|---|
| `Deposit(n)` | Pool stable +n; mint `n × shares / nav` shares (first deposit 1:1). `nav = free_balance + reserved`. |
| `Withdraw(s)` | Burn s shares; pay `s × nav / shares`, limited to free balance (reserved funds stay locked). |
| `Open` | Trader pays margin `m`; `notional = m × L`, `L ≤ max_leverage`; open fee to pool/treasury split; pool moves `reserve r = notional × max_gain_bps / 10000` into a new **position UTxO** (holding `m + r` + a freshly minted position NFT, datum `Position { owner, feed_id, side, entry_price, notional, margin, reserve, …snapshotted fees, borrow_bps_per_day, opened_at }`, where `opened_at` = the tx's validity lower bound); `reserved += r`; OI updated and `≤ max_oi`; entry price from oracle. |
| `Close` | Owner signs. Spends pool + position; `pnl = min(side × notional × (p − p0) / p0, r) − borrow` (capped at the reserve before the fee, so a position past its max gain still pays it), with `borrow = ⌈notional × borrow_bps_per_day × (upper − opened_at) / (10000 × 86 400 000)⌉` (upper = the tx's validity upper bound, never earlier than inclusion, so the fee is never under-counted); trader gets `clamp(m + pnl − close_fee, 0, m + r)`; remainder returns to pool; position NFT burned; `reserved −= r`; OI updated. |
| `Liquidate` | Anyone. Allowed iff `m + pnl ≤ notional × maint_margin_bps / 10000` (pnl as in Close, net of the borrow fee, so a position held long enough is liquidated even at a flat price). From the equity `clamp(m + pnl, 0, m + r)` the close fee goes to the pool first (so self-liquidating never beats closing), then the liquidator gets up to `liq_fee`, the trader the rest, in an output that also returns the position's ADA; NFT burned. |

Position spend validator: only spendable together with the pool (checks pool thread NFT in
inputs), so all settlement logic lives in one place. Payouts to trader/liquidator carry the
position's `OutputReference` as inline datum (double-satisfaction guard). One position per tx in v1.

### 4.3 Test stablecoin
Use Moneta's preprod **tUSDM** (public faucet) if its policy is usable; otherwise a labelled
`tUSD` faucet policy (devnet/preprod only).

### 4.4 Required adversarial tests
Fake pool/position/Settings NFT; leverage above cap; stale price; wrong feed id; price from an
unauthenticated source; close by non-owner; liquidation of a healthy position; payout above
`m + r`; reserve not returned; share inflation on first deposit; withdraw of reserved funds;
OI cap exceeded; double satisfaction with two outputs to the same trader.

## 5. Off-chain
- **MeshJS builders** (`off-chain/`): `launchSettings`, `launchPool`, `deposit`, `withdraw`,
  `open`, `close`, `liquidate`, plus queries (pool NAV, positions by owner, liquidatable positions).
  ContractsLibrary `@contracts-library/meshjs` for Settings and Smart Wallet. Pyth price fetch via
  `@pythnetwork/pyth-lazer-sdk` in a server route (token kept server-side).
- **Frontend** (Next.js, `frontend/`, `just frontend`, Vercel Hobby): markets list with live prices
  and market-hours status, trade panel (long/short, margin, leverage, liquidation price preview),
  positions with PnL, pool page (deposit/withdraw, NAV, utilisation), faucet link.
  `.env.example`: `BLOCKFROST_PROJECT_ID`, `PYTH_LAZER_TOKEN`, `ORACLE_SIGNER_SKEY` (fallback only).
- **Liquidation keeper**: a script (`just keeper`) any judge can run; optional GitHub Actions cron.

## 6. Business
Revenue: 20% of open/close fees (`protocol_fee_share_bps`) to the treasury; the rest of those fees,
the borrow fee and net trader losses go to LPs; liquidation fees go to liquidators. New markets are
Settings entries; a partner can request one, pay a listing fee and seed the pool. References: Ostium
(commodity/FX perps, oracle-priced pool), GMX. Market: Cardano stablecoins ($55M) with no yield;
commodity cooperatives and exporters that sell at exchange prices. Pitch PDF covers unit economics and mainnet path
(real USDCx/USDM, audited Pyth integration, batcher for concurrency).

## 7. Known limits (stated in README)
- Single pool UTxO → one open/close per block; v2 batcher.
- LP NAV is book value (ignores unrealised PnL and the margin in open positions) → deposit and
  withdrawal timing can be gamed, including depositing just before a liquidation and withdrawing
  right after (audit 2026-12-12); v2 marks to market or delays LP exits.
- Pyth agricultural feeds only update in exchange hours → opening/closing disabled when stale.
- Fallback signed oracle is trusted (one key); disclosed, used only if Pyth access is unavailable.

## 8. Plan (WIB)
- 11 Dec: oracle module (signed + Pyth), pool/position validators, adversarial tests, devnet e2e.
- 12 Dec: off-chain builders, frontend, preprod deploy (Settings, Smart Wallet treasury, pool).
- 13 Dec → 14 Dec 01:00 WIB: liquidation keeper, polish, README, pitch PDF.

## 9. Decisions settled after builder review
- **Pyth status:** Lazer is deployed on preprod (policy `c7d51d897fdfceb7682f4a1a9ef428a027ec0582cadee158429f7e45`,
  State NFT verified at `addr_test1wpz2mpc7etnqx9n37g0qrds7ays4ta5dpgaltfn97a8exps0v759t`); feeds exist
  for coffee 3967, cocoa 3977, wheat 3979, corn 3978, live cattle 3981, oil 3063, gold 346/3153,
  US500 3290, US100 3291. Access token requested (Intersect offer). Until it arrives, the signed
  oracle's keeper fetches **real** market prices from a public source and signs them; the UI labels
  the source ("Pyth" vs "Praetor signer").
- **Weekend:** 12 and 13 Dec are a weekend; agricultural and single-stock feeds are closed. Listed markets
  therefore include 24/7 feeds (gold index 3153, oil index 3063, US500 3290, US100 3291) alongside
  agricultural ones; markets with stale prices show "market closed" and block open/close/liquidate.
  Judging (14 and 15 Dec) falls on market days.
- **Parameter snapshot:** `maint_margin_bps`, fees and `max_gain_bps` are copied into the `Position`
  datum at open; close/liquidate use the snapshot, so a later Settings change can't liquidate an
  existing position. Settings only gates new opens (`enabled`, leverage, OI caps).
- **ContractsLibrary is mandatory** (hackathon rules), so Settings + Smart Wallet stay in scope.
- **Cut order if behind:** keeper cron → liquidation UI (keep CLI) → Vercel hosting (keep `just frontend`)
  → Smart Wallet treasury (fall back to a plain treasury address, Settings stays).

## 10. Left to the builder
UI styling; exact default market parameters; which equity feeds to list; Settings `apply_delay`
on preprod (short, e.g. 10 min, for demo); Smart Wallet member set.

## 11. Borrow fee (added 2026-12-11)

Without it a position could keep LP liquidity reserved forever for only the open/close fee. Each
market sets `borrow_bps_per_day` (validator bound 0 to 1000, so at most 10%/day); the position
snapshots it with `opened_at`. The fee accrues linearly on notional, is subtracted from PnL at
close and liquidation, and stays in the pool (LPs). Defaults on preprod: 5 bps/day for crypto,
gold and indices; 8 bps/day for oil and food. Tests: `math.borrow_*`, `pool_test` borrow section
(rate/time snapshot, later `opened_at` rejected, rate cap, close pays it, skipping it fails,
liquidation caused by it), off-chain mirror vectors, and the devnet lifecycle.

Testnet only: oil and food quote delayed public futures data (CME ~10 min, ICE ~20 min) until
Pyth Lazer, so the signer accepts them up to 25 min old, those markets allow 30 min staleness (the
validator ceiling) and the app labels them delayed.

## 12. Liquidation by agents (added 2026-12-12)

The validator leaves the liquidation fee unconstrained: it checks the trader's remainder and the
pool's share, and whatever is left is the liquidator's. So the transaction builder can send that fee
to any address (`liquidate(position, quote, payTo)`), tagged with the position's reference like
every other payout. This allows a keeper to sign and pay the network fee while someone else earns.
The devnet lifecycle test checks that a different address receives exactly the 1% fee.

The MCP server (`mcp/`) gives an AI agent a guide, a `liquidator` prompt and five tools (markets,
overview, watchlist, liquidate one, liquidate everything ready). It runs two ways:

- **Hosted** at `/mcp` on the app. The user signs in with their wallet through standard MCP OAuth
  (PKCE, dynamic client registration, CIP-8 signed login message, stateless HMAC-signed codes and
  tokens). The keeper signs; every fee goes to the signed-in wallet. Without a token `/mcp` answers 401.
- **Self-hosted** over stdio, signing with the user's own seed phrase, which never leaves that process.

Testnet only: the hosted keeper is the faucet/deployer key. On mainnet it gets its own wallet and a
spending limit.

## 13. One pool for every market (added 2026-12-12)

Markets are synthetic, so the pool only holds tUSD and backs every market at once. LPs carry the
traders' net result, which shrinks as longs, shorts and uncorrelated markets offset. The worst case
is bounded by the reserves set aside at open and the open-interest caps. Each deployment launches
one pool with its own market list in Settings, so themed pools (Food, Crypto) need no contract
change. The Pool page shows the money flow and the pool's live side of each market.


## 14. Security audit fixes, v6 (added 2026-12-12)

An audit (see `docs/security/AUDIT.md`) found three validator issues; v6 fixes them:

- **Signed quotes expire.** `SignedPrice` carries `valid_until_ms`, set by the signer to signing time
  + 2 min and covered by the signature (message prefix `PRAETOR3`). The transaction's upper bound
  may not pass it. Before, a quote stayed usable for the whole staleness window (5 or 30 min), so a
  trader could hold one and open only after the market moved their way. The builder's window is
  now 155 s (55 s back, 100 s ahead), inside the quote's life.
- **PnL is capped at the reserve before the borrow fee.** Before, a position far past its max gain
  had its borrow fee swallowed by the payout clamp.
- **Liquidation charges the close fee first and returns the position's ADA to its owner.** Before,
  a trader could liquidate their own position to skip the close fee, and a liquidator kept the
  min-ADA the trader locked at open.
- `valid_market` also requires `max_leverage × maint_margin_bps < 10000`, so a max-leverage
  position never opens already liquidatable.

## 15. Markets never sleep: pricing after hours, v7 (added 2026-12-13)

Food, oil and the indices trade on exchanges that close at night and on weekends. Before v7 a closed
market froze: no opens, no closes. v7 keeps them open around the clock, borrowing the idea behind
trade.xyz's internal pricing and discovery bounds: while the exchange is shut, the pool itself sets
the price.

- **The quote says when the exchange is closed.** `SignedPrice` gains `closed: Bool`, covered by the
  signature (message prefix `PRAETOR4`, one byte after the expiry). The signer sets it when the
  source's last price is older than the feed's live limit. A 24/7 feed (crypto, gold) never gets a
  closed quote: if its source stalls, the signer refuses. A closed quote keeps the source's own
  timestamp (the last close), so the validator skips the staleness check for it but still bounds the
  validity window, the expiry and the single-use nonce.
- **Price = last close moved by the pool's skew, measured from an anchor.** Each market's open
  interest entry carries `anchor`: the skew (`long OI − short OI`) after the last trade on a live
  price. Live opens, closes and liquidations reset it; after-hours trades leave it alone. With the
  skew before the trade (`s0`) and after it (`s1`), `band = min(1 / max_leverage, 10%)` and
  `D = 2 × max_oi`: `price = close × (1 + band × (s0 + s1 − 2 × anchor) / D)`. Buys (open long,
  close short) round up, sells round down.
- **The skew stays within `max_oi` of the anchor.** An after-hours trade that would take
  `|s − anchor|` past `max_oi` is refused until the reopen. Without this the formula needed a clamp,
  and a large trade across the clamp's edge was priced at the flat end for its whole size (found in
  the second review). Inside the bound the curve is one straight line, and the price never leaves
  `close × (1 ± band)`, the same bound trade.xyz uses for discovery.
- **Why the anchor.** Without it, a long opened at the live close just before the exchange shuts
  moves the skew for free, and closing it after hours pays it the premium it created (found in
  review: 47,750 tUSD per close on a 500k coffee long). Measured from the anchor, that close sells
  below the close instead: the position pays for its own impact.
- **Safer limits while closed.** Leverage is capped at half the market's maximum (at least 1×). The
  open and close fees are `max(2 × fee, band² / 3)`: 34 bps at the 10% band. PnL is measured on
  notional, so the order of trades along the curve, mixed with closing them live at the reopen,
  still leaves an edge. A random search over trade sequences (up to 20 legs, live and after-hours,
  live fee 0) found profit up to 15 bps of the fee and none from about `band² / 4` per side; at a
  20% band it needed over 70 bps, which is why the band stops at 10%. No new Settings fields: all
  of it derives from the market.
- **No liquidations while closed.** A trader is never liquidated on a price the real market did not
  trade. Liquidations resume with the first live price, and then use it.
- **The pool cannot owe more than it holds.** Payouts are still clamped to margin plus reserve, so a
  gap at the reopen costs LPs at most what the reserve already set aside.

Tests: Aiken positive cases (open and close priced by skew, a live-opened long paying its impact)
and attacks (opening at the bare close, the single fee, full leverage, collecting your own skew,
resetting or skipping the anchor, a skew past `max_oi` from the anchor, liquidating while closed,
flipping the closed flag, an expired or unbounded closed quote). Mutation checks: dropping the
anchor, the re-anchoring or the `max_oi` bound makes those tests fail. The TypeScript mirror is checked against the same numbers; the devnet run trades after hours
and replays the anchor attack, which now loses money.
