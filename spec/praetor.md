# Praetor protocol specification

Praetor lets traders go long or short on food, energy, metals, stock indices and crypto, margined in a
stablecoin and priced by an oracle. One stablecoin pool takes the other side of every trade. There is
no order book. This file states what the contracts must do; the code is reviewed against it.

## Actors

- **Trader** opens and closes positions.
- **LP** deposits stablecoin into the pool, receives pool shares (PLP), and earns fees and trader losses.
- **Liquidator** is anyone who closes a position past its maintenance margin, for a fee.
- **Admin** proposes and applies Settings changes. Every change waits the Settings `apply_delay`.
  There is no admin path that moves pool or trader funds.
- **Treasury** is an address that receives the protocol's share of the open and close fees.
- **Oracle** signs prices. Pyth Lazer is the target; until access is granted a single Ed25519 key
  signs real market prices behind the same interface.

## Settings

The ContractsLibrary `settings` validator, unchanged. Its `current` datum is `PraetorConfig`:
the stablecoin, the treasury, `protocol_fee_share_bps`, the minimum margin and a list of markets,
each `Market { feed_id, max_leverage, maint_margin_bps, open_fee_bps, close_fee_bps, liq_fee_bps,
max_gain_bps, max_oi, max_staleness_ms, borrow_bps_per_day, enabled }`. Every Praetor transaction
reads it as a reference input, authenticated by the Settings NFT.

A market is valid only if `max_leverage × maint_margin_bps < 10000` (a max-leverage position never
opens already liquidatable) and `borrow_bps_per_day ≤ 1000`.

## Prices

- **Pyth Lazer:** Pyth's withdraw script verifies the update in the same transaction; Praetor checks
  the feed id and freshness against the transaction's validity range.
- **Signed fallback:** the redeemer carries a `SignedPrice`. The key signs
  `"PRAETOR4" ‖ feed ‖ price ‖ expo ‖ source time ‖ expiry ‖ closed ‖ pool input`. The expiry is
  signing time plus 2 minutes and the transaction's upper bound may not pass it. The pool input makes
  each quote single use. A live quote must be younger than the market's `max_staleness_ms`.
- **Closed markets:** the signer sets `closed` when the source's last price is older than the feed's
  live limit, and keeps the source's own timestamp (the last close). A 24/7 feed never gets a closed
  quote; if its source stalls, the signer refuses.

## Pool and positions

One pool UTxO, identified by a thread NFT, with datum `Pool { shares, reserved, open_interest }`.
Each open interest entry is `(feed_id, long, short, anchor)`. The same validator mints PLP and the
position NFTs. NAV is book value: `free balance + reserved`.

A position is its own UTxO holding the trader's margin `m`, the reserve `r` and a position NFT. Its
datum snapshots everything settlement needs: owner, feed, side, entry price, notional, margin,
reserve, fees, maintenance margin, borrow rate and `opened_at` (the open's validity lower bound).
A later Settings change can block new opens but never changes an open position's terms.

| Action | Rules |
|---|---|
| Deposit `n` | Pool gains `n`; mint `n × shares / nav` PLP (first deposit 1:1). |
| Withdraw `s` | Burn `s` PLP; pay `s × nav / shares`, limited to the free balance. |
| Open | Market enabled; `1 ≤ L ≤ max_leverage`; margin at least the minimum; `notional = m × L`; reserve `r = notional × max_gain_bps / 10000` moves from the free balance into the position; open fee split between pool and treasury; open interest per side stays under `max_oi`; owner signs. |
| Close | Owner signs. `pnl = min(side × notional × (p - p0) / p0, r) - borrow`. Trader gets `clamp(m + pnl - close_fee, 0, m + r)`; the rest returns to the pool; NFT burned; `reserved` and open interest updated. |
| Liquidate | Anyone, on a live price only, iff `m + pnl ≤ notional × maint_margin_bps / 10000`. From the equity `clamp(m + pnl, 0, m + r)` the close fee goes to the pool first, then the liquidator gets up to the liquidation fee, and the trader gets the rest together with the position's ADA. |

`borrow = ceil(notional × borrow_bps_per_day × (upper - opened_at) / (10000 × 86 400 000))`, with
`upper` the transaction's validity upper bound, so the fee is never under counted. It stays in the pool.

The liquidation fee may be paid to any address, so a keeper can sign and pay the network fee while
someone else (for example a user's AI agent) earns. Every payout carries the position's output
reference as its inline datum, so one output cannot satisfy two payouts. One position per transaction.

## After hours

While an exchange is closed, the market keeps trading and the pool sets the price.

- `band = min(1 / max_leverage, 10%)` and `D = 2 × max_oi`. With the skew (`long - short`) before the
  trade `s0` and after it `s1`: `price = close × (1 + band × (s0 + s1 - 2 × anchor) / D)`. Buys round
  up, sells round down.
- `anchor` is the skew after the last trade on a live price. Live trades reset it; after-hours trades
  leave it. So a position opened at the live close pays for its own impact when it closes after hours.
- A trade that would take `|s - anchor|` past `max_oi` is refused until the reopen, so the price stays
  within `close × (1 ± band)`.
- Leverage is capped at half the market's maximum (at least 1×). Open and close fees are
  `max(2 × fee, band² / 3)`.
- No liquidations while closed. They resume with the first live price and use it.
- Payouts stay clamped to margin plus reserve, so a gap at the reopen costs LPs at most the reserve.

## Fees

- Open and close fees: `protocol_fee_share_bps` (20%) to the treasury, the rest to the pool.
- Borrow fee and net trader losses: to the pool.
- Liquidation fee: to whoever the liquidation names.

## Invariants

- No admin path moves pool or trader funds. Settings changes are delayed.
- A price is fresh, authenticated, unexpired and used once.
- No payout exceeds the position's margin plus reserve; reserved funds cannot be withdrawn.
- Pool, position and Settings are recognised only by their NFTs.

## Known limits

- One pool UTxO, so one pool action per block. A batcher comes next.
- LP NAV is book value and ignores open positions, so deposit and withdrawal timing can be gamed
  around a liquidation. Mark to market or delayed exits come next.
- The signed fallback is one trusted key, and on testnet oil and food use delayed public data.
  Pyth Lazer removes both.
- A gap at the reopen after hours is taken by the pool, bounded as above.

The security review behind v6 and v7 is in [`docs/security/AUDIT.md`](../docs/security/AUDIT.md).
