//// Settlement math. Pure integer functions shared by every pool action.

use aiken/math
use praetor/types.{Long, Price, Short, Side}

/// `x * b / 10000`, floored.
pub fn bps(x: Int, b: Int) -> Int {
  x * b / 10_000
}

/// Mantissa of `p` expressed at exponent `expo` (`expo <= p.expo`).
fn at_expo(p: Price, expo: Int) -> Int {
  p.mantissa * math.pow(10, p.expo - expo)
}

/// Profit (positive) or loss (negative) of a position of `notional`, entered
/// at `entry`, valued at `exit`. Floored, so rounding never favours the trader.
pub fn pnl(side: Side, notional: Int, entry: Price, exit: Price) -> Int {
  let expo = math.min(entry.expo, exit.expo)
  let p0 = at_expo(entry, expo)
  let p1 = at_expo(exit, expo)
  let move = when side is {
    Long -> p1 - p0
    Short -> p0 - p1
  }
  notional * move / p0
}

/// Borrow fee owed for holding `notional` from `from` to `to` (POSIX ms) at
/// `rate_bps_per_day`. Rounded up, so rounding never favours the trader; no
/// fee for a non-positive duration.
pub fn borrow_fee(
  notional: Int,
  rate_bps_per_day: Int,
  from: Int,
  to: Int,
) -> Int {
  let num = notional * rate_bps_per_day * math.max(0, to - from)
  let den = 10_000 * 86_400_000
  ( num + den - 1 ) / den
}

/// Split of a voluntary close: `(to_trader, fee_taken, to_pool)`.
/// The trader's gross is bounded by `[0, margin + reserve]`; the fee comes out
/// of the gross; everything not paid to the trader returns to the pool.
pub fn settle_close(
  margin: Int,
  reserve: Int,
  pnl: Int,
  fee: Int,
) -> (Int, Int, Int) {
  let locked = margin + reserve
  let gross = math.clamp(margin + pnl, 0, locked)
  let fee_taken = math.min(fee, gross)
  (gross - fee_taken, fee_taken, locked - gross)
}

/// A position is liquidatable once its equity is at or below the maintenance
/// margin.
pub fn is_liquidatable(
  margin: Int,
  pnl: Int,
  notional: Int,
  maint_bps: Int,
) -> Bool {
  margin + pnl <= bps(notional, maint_bps)
}

/// Split of a liquidation: `(to_trader, to_liquidator, to_pool)`.
/// The close fee is taken first and stays in the pool, exactly as in a close,
/// so liquidating your own position never costs less than closing it.
pub fn settle_liquidation(
  margin: Int,
  reserve: Int,
  pnl: Int,
  close_fee: Int,
  liq_fee: Int,
) -> (Int, Int, Int) {
  let locked = margin + reserve
  let equity = math.clamp(margin + pnl, 0, locked)
  let fee_taken = math.min(close_fee, equity)
  let to_liquidator = math.min(liq_fee, equity - fee_taken)
  (
    equity - fee_taken - to_liquidator,
    to_liquidator,
    locked - equity + fee_taken,
  )
}

/// Price of a trade while the market's exchange is closed (spec §15). There is
/// no live price, so the pool's own long/short skew moves the last close: the
/// trade moves the skew from `s0` to `s1`, and pays the average of the two,
/// measured from the skew at the last live trade (`anchor`). A skew `max_oi`
/// from the anchor moves the price by the band (1/max leverage, at most 10%);
/// a trade that would go past that waits for the exchange to reopen, so the
/// curve stays a straight line. `buy` rounds up, a sale rounds down, never in
/// the trader's favour. Four more decimals keep small prices exact.
pub fn skew_price(
  close: Price,
  s0: Int,
  s1: Int,
  anchor: Int,
  max_leverage: Int,
  max_oi: Int,
  buy: Bool,
) -> Price {
  expect and {
      math.abs(s0 - anchor) <= max_oi,
      math.abs(s1 - anchor) <= max_oi,
    }
  let band = skew_band(max_leverage)
  let d = 2 * max_oi * 10_000
  let num = close.mantissa * 10_000 * ( d + band * ( s0 + s1 - 2 * anchor ) )
  let m =
    if buy {
      ( num + d - 1 ) / d
    } else {
      num / d
    }
  Price { mantissa: m, expo: close.expo - 4 }
}

/// How far the skew can move a closed market's price, in bps: one
/// max-leverage step, at most 10%.
pub fn skew_band(max_leverage: Int) -> Int {
  math.min(10_000 / max_leverage, 1_000)
}

/// Open or close fee while the exchange is closed: twice the market's fee, and
/// never under band^2 / 3. PnL is measured on notional, so the order of trades
/// along the curve (and closing them live at the reopen) leaves an edge; in
/// simulation it disappears at about band^2 / 4 per side (spec §15).
pub fn closed_fee_bps(fee_bps: Int, max_leverage: Int) -> Int {
  let band = skew_band(max_leverage)
  math.max(2 * fee_bps, ( band * band + 29_999 ) / 30_000)
}

/// LP shares minted for a deposit of `amount` into a pool worth `nav`.
pub fn shares_for_deposit(amount: Int, shares: Int, nav: Int) -> Int {
  if shares == 0 {
    amount
  } else {
    amount * shares / nav
  }
}

/// Stablecoin paid for burning `burn` shares of a pool worth `nav`.
pub fn payout_for_shares(burn: Int, shares: Int, nav: Int) -> Int {
  burn * nav / shares
}

// --------------------------------- TESTS --------------------------------------

test pnl_long_up() {
  pnl(Long, 500_000_000, Price(500, -2), Price(550, -2)) == 50_000_000
}

test pnl_short_up() {
  pnl(Short, 500_000_000, Price(500, -2), Price(550, -2)) == -50_000_000
}

test pnl_rescales_expo() {
  pnl(Long, 500_000_000, Price(50000, -4), Price(550, -2)) == 50_000_000
}

test pnl_loss_floors_against_trader() {
  // -1/3 of 100 is -33.33.., the trader is charged -34
  pnl(Long, 100, Price(300, 0), Price(200, 0)) == -34
}

test borrow_one_day() {
  // 1% a day on 500 for exactly one day
  borrow_fee(500_000_000, 100, 0, 86_400_000) == 5_000_000
}

test borrow_rounds_up() {
  // 1 ms of 1 bps/day on 1 unit is a tiny fraction, charged as 1
  borrow_fee(1, 1, 0, 1) == 1
}

test borrow_none_without_time() {
  borrow_fee(500_000_000, 100, 10, 10) == 0 && borrow_fee(
    500_000_000,
    100,
    10,
    5,
  ) == 0
}

test borrow_zero_rate() {
  borrow_fee(500_000_000, 0, 0, 86_400_000) == 0
}

test close_capped_at_reserve() {
  settle_close(100, 250, 1000, 1) == (349, 1, 0)
}

test close_wipeout() {
  settle_close(100, 250, -500, 1) == (0, 0, 350)
}

test close_profit_partial() {
  // gross = 150, fee 2 -> trader 148, pool gets back 350 - 150 = 200
  settle_close(100, 250, 50, 2) == (148, 2, 200)
}

test liq_threshold() {
  is_liquidatable(100, -75, 500, 500) && !is_liquidatable(100, -74, 500, 500)
}

test liquidation_split() {
  // equity 20, close fee 1, liq fee 5 -> trader 14, liquidator 5, pool 331
  settle_liquidation(100, 250, -80, 1, 5) == (14, 5, 331)
}

test liquidation_underwater() {
  settle_liquidation(100, 250, -200, 1, 5) == (0, 0, 350)
}

test liquidation_fee_first() {
  // equity 3: the close fee (2) comes before the liquidator (gets the last 1)
  settle_liquidation(100, 250, -97, 2, 5) == (0, 1, 349)
}

test self_liquidation_pays_like_close() {
  // a trader liquidating their own position keeps what a close would pay them
  let (to_trader, to_liquidator, _) = settle_liquidation(100, 250, -80, 1, 5)
  let (close_trader, _, _) = settle_close(100, 250, -80, 1)
  to_trader + to_liquidator == close_trader
}

test skew_price_flat_pool_is_the_close() {
  skew_price(Price(400000, -2), 0, 0, 0, 10, 1_000, True) == Price(4_000_000_000, -6)
}

test skew_price_longs_pay_a_premium() {
  // band 10% (10x); skew 0 -> 500 of max 1000: average 250, so +2.5%
  skew_price(Price(400000, -2), 0, 500, 0, 10, 1_000, True) == Price(4_100_000_000, -6)
}

test skew_price_shorts_sell_at_a_discount() {
  skew_price(Price(400000, -2), 0, -500, 0, 10, 1_000, False) == Price(3_900_000_000, -6)
}

test skew_price_round_trip_has_no_edge() {
  // opening then closing the same size at the same moment: bought at 2.5% up,
  // sold back at 2.5% up, so nothing is left but the fees
  let opened = skew_price(Price(400000, -2), 0, 500, 0, 10, 1_000, True)
  let closed = skew_price(Price(400000, -2), 500, 0, 0, 10, 1_000, False)
  opened == closed
}

test skew_price_rounds_against_the_trader() {
  // 3 x (1 + 0.1 x 1/14) = 3.0214285...: a buyer pays 3.0215, a seller gets 3.0214
  let up = skew_price(Price(3, 0), 0, 1, 0, 10, 7, True)
  let down = skew_price(Price(3, 0), 0, 1, 0, 10, 7, False)
  up.mantissa == down.mantissa + 1
}

test skew_price_band_caps_at_10_percent() {
  // 2x leverage would allow 50%; the band stops at 10%: 0 -> 1,000 of 1,000
  // averages half the band, +5%
  skew_price(Price(100, 0), 0, 1_000, 0, 2, 1_000, True) == Price(1_050_000, -4)
}

test skew_price_past_max_oi_from_the_anchor_fails() fail {
  // past max_oi the line would bend into the clamp: such a trade waits
  skew_price(Price(100, 0), 0, 1_001, 0, 2, 1_000, True) == Price(1_050_050, -4)
}

test skew_price_start_past_max_oi_fails() fail {
  skew_price(Price(100, 0), -1_001, -500, 0, 2, 1_000, False).mantissa > 0
}

test shares_first_deposit() {
  shares_for_deposit(1_000, 0, 0) == 1_000
}

test shares_pro_rata() {
  shares_for_deposit(50, 100, 200) == 25
}

test payout_pro_rata() {
  payout_for_shares(25, 100, 200) == 50
}

test bps_floor() {
  bps(999, 10) == 0 && bps(10_000, 10) == 10
}

test skew_price_moves_from_the_anchor() {
  // a 500 long opened live left the anchor at 500: closing it after hours
  // takes the skew 500 -> 0, so it sells below the close, not above it
  skew_price(Price(400000, -2), 500, 0, 500, 10, 1_000, False) == Price(
    3_900_000_000,
    -6,
  )
}

test closed_fee_doubles_or_covers_the_band() {
  and {
    // band 10% (10x or 5x): floor 34 bps beats 2 x 10 and 2 x 15
    closed_fee_bps(10, 10) == 34,
    closed_fee_bps(15, 5) == 34,
    // 20x: band 5%, floor 9 bps, so 2 x 10 wins
    closed_fee_bps(10, 20) == 20,
  }
}
