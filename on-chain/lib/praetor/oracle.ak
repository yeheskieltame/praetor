//// Price oracle. Two sources behind one function:
//// - `PythLazer`: Pyth Lazer updates verified by Pyth's own withdraw script in
////   the same transaction (`pyth_lazer/pyth.get_updates`).
//// - `Signed`: a price signed by one Ed25519 key, carried in the redeemer.
//// Both are checked for freshness against the transaction validity range.

use aiken/builtin
use aiken/collection/list
use aiken/crypto.{VerificationKey}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction, placeholder}
use praetor/types.{Price}
use pyth_lazer/pyth
use pyth_lazer/types/u32
use pyth_lazer/types/u64

pub type OracleSource {
  PythLazer { pyth_id: PolicyId }
  Signed { vk: VerificationKey }
}

pub type SignedPrice {
  feed_id: Int,
  mantissa: Int,
  expo: Int,
  timestamp_ms: Int,
  /// Set by the signer (signing time + about 2 min). A transaction may not use
  /// the quote past it, so a trader can't sit on a quote for the whole
  /// staleness window and use it only once the market has moved their way.
  valid_until_ms: Int,
  /// The market's exchange is closed: `mantissa` is its last close, and the
  /// trade is priced from the pool's own long/short skew around it (spec §15).
  closed: Bool,
  signature: ByteArray,
}

/// A price this transaction may use, and whether the market's exchange is
/// closed (then it is the last close, not a live price).
pub type Quote {
  price: Price,
  closed: Bool,
}

/// Bytes signed by the fallback oracle key (mirrored off-chain):
/// "PRAETOR4" ‖ u32(feed_id) ‖ u64(mantissa + 2^63) ‖ u8(expo + 128)
///   ‖ u64(timestamp_ms) ‖ u64(valid_until_ms) ‖ u8(closed) ‖ nonce tx id
///   (32 bytes) ‖ u16(nonce output index).
/// The nonce is the pool input being spent, so a signature is single-use.
pub fn price_message(
  feed_id: Int,
  mantissa: Int,
  expo: Int,
  timestamp_ms: Int,
  valid_until_ms: Int,
  closed: Bool,
  nonce: OutputReference,
) -> ByteArray {
  "PRAETOR4"
    |> bytearray.concat(bytearray.from_int_big_endian(feed_id, 4))
    |> bytearray.concat(
        bytearray.from_int_big_endian(mantissa + 9_223_372_036_854_775_808, 8),
      )
    |> bytearray.concat(bytearray.from_int_big_endian(expo + 128, 1))
    |> bytearray.concat(bytearray.from_int_big_endian(timestamp_ms, 8))
    |> bytearray.concat(bytearray.from_int_big_endian(valid_until_ms, 8))
    |> bytearray.concat(
        bytearray.from_int_big_endian(
          if closed {
            1
          } else {
            0
          },
          1,
        ),
      )
    |> bytearray.concat(nonce.transaction_id)
    |> bytearray.concat(bytearray.from_int_big_endian(nonce.output_index, 2))
}

/// The transaction's validity bounds in POSIX ms. Both must be finite: an open
/// upper bound would let a stale price settle at any later time.
pub fn window(tx: Transaction) -> (Int, Int) {
  expect Finite(lower) = tx.validity_range.lower_bound.bound_type
  expect Finite(upper) = tx.validity_range.upper_bound.bound_type
  (lower, upper)
}

/// The price must still be fresh at the latest moment the transaction can be
/// included (its upper bound), and the window itself may not exceed the
/// staleness limit, so a submitter cannot backdate the lower bound to an old
/// price. A price may be at most 60 s ahead of the lower bound (clock skew).
/// A closed market's last close is as old as the closure, so only the window
/// is bounded; the signer's expiry still limits how long the quote lives.
fn fresh(tx: Transaction, ts: Int, max_staleness_ms: Int, closed: Bool) -> Bool {
  let (lower, upper) = window(tx)
  and {
    upper - lower <= max_staleness_ms,
    closed || upper - ts <= max_staleness_ms,
    ts <= lower + 60_000,
  }
}

/// Price of `feed_id` for this transaction. Fails if the price is missing,
/// unauthenticated, not positive, for another feed, not fresh, or (signed
/// source) signed for another pool input than `nonce`.
pub fn read_price(
  source: OracleSource,
  tx: Transaction,
  feed_id: Int,
  max_staleness_ms: Int,
  signed: Option<SignedPrice>,
  nonce: OutputReference,
) -> Quote {
  when source is {
    Signed { vk } -> {
      expect Some(p) = signed
      expect p.feed_id == feed_id
      expect p.mantissa > 0
      expect
        builtin.verify_ed25519_signature(
          vk,
          price_message(
            p.feed_id,
            p.mantissa,
            p.expo,
            p.timestamp_ms,
            p.valid_until_ms,
            p.closed,
            nonce,
          ),
          p.signature,
        )
      expect fresh(tx, p.timestamp_ms, max_staleness_ms, p.closed)
      let (_, upper) = window(tx)
      expect upper <= p.valid_until_ms
      Quote { price: Price { mantissa: p.mantissa, expo: p.expo }, closed: p.closed }
    }
    PythLazer { pyth_id } -> {
      expect Some(price) = list.find_map(
        pyth.get_updates(pyth_id, tx),
        fn(update) {
          list.find_map(
            update.feeds,
            fn(feed) {
              if u32.as_int(feed.feed_id) == feed_id {
                when (feed.price, feed.exponent) is {
                  (Some(Some(mantissa)), Some(expo)) ->
                    Some(
                      (
                        Price { mantissa, expo },
                        u64.as_int(update.timestamp_us) / 1000,
                      ),
                    )
                  _ -> None
                }
              } else {
                None
              }
            },
          )
        },
      )
      let (p, ts) = price
      expect p.mantissa > 0
      expect fresh(tx, ts, max_staleness_ms, False)
      Quote { price: p, closed: False }
    }
  }
}

// --------------------------------- TESTS --------------------------------------

const test_vk =
  #"8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c"

const test_ts = 1_765_400_000_000

fn nonce() -> OutputReference {
  OutputReference {
    transaction_id: #"3333333333333333333333333333333333333333333333333333333333333333",
    output_index: 0,
  }
}

fn other_nonce() -> OutputReference {
  OutputReference {
    transaction_id: #"4444444444444444444444444444444444444444444444444444444444444444",
    output_index: 1,
  }
}

fn test_price() -> SignedPrice {
  SignedPrice {
    feed_id: 3153,
    mantissa: 412345,
    expo: -2,
    timestamp_ms: test_ts,
    valid_until_ms: test_ts + 120_000,
    closed: False,
    signature: #"aa0ee06fc0ac75803538065731af7d9a4365b45d9d4eaf318de69c5e2848b0ff4b0da349d3d5c05bac7debd0da2a4c429d5d445fdf31d61fb7dfe6cdade65302",
  }
}

fn tx_between(lower: Int, upper: Int) -> Transaction {
  Transaction { ..placeholder, validity_range: interval.between(lower, upper) }
}

fn read(
  tx: Transaction,
  feed_id: Int,
  p: SignedPrice,
  n: OutputReference,
) -> Price {
  read_price(Signed(test_vk), tx, feed_id, 60_000, Some(p), n).price
}

test price_message_layout() {
  price_message(3153, 412345, -2, test_ts, test_ts + 120_000, False, nonce()) == #"50524145544f523400000c518000000000064ab97e0000019b0a0a36000000019b0a0c0ac00033333333333333333333333333333333333333333333333333333333333333330000"
}

test signed_ok() {
  read(tx_between(test_ts, test_ts + 30_000), 3153, test_price(), nonce()) == Price(
    412345,
    -2,
  )
}

test signed_wrong_feed() fail {
  read(tx_between(test_ts, test_ts + 30_000), 3063, test_price(), nonce()) == Price(
    412345,
    -2,
  )
}

test signed_bad_sig() fail {
  read(
    tx_between(test_ts, test_ts + 30_000),
    3153,
    SignedPrice { ..test_price(), mantissa: 999999 },
    nonce(),
  ) == Price(999999, -2)
}

test signed_replayed_on_other_pool_input() fail {
  read(tx_between(test_ts, test_ts + 30_000), 3153, test_price(), other_nonce()) == Price(
    412345,
    -2,
  )
}

test signed_stale_at_upper_bound() fail {
  // the tx may land at its upper bound, 100 s after the price
  read(
    tx_between(test_ts + 90_000, test_ts + 100_000),
    3153,
    test_price(),
    nonce(),
  ) == Price(412345, -2)
}

test signed_backdated_lower_bound() fail {
  // lower bound backdated to the price, upper bound far later: window too wide
  read(tx_between(test_ts, test_ts + 3_600_000), 3153, test_price(), nonce()) == Price(
    412345,
    -2,
  )
}

test signed_unbounded_upper() fail {
  read(
    Transaction { ..placeholder, validity_range: interval.after(test_ts) },
    3153,
    test_price(),
    nonce(),
  ) == Price(412345, -2)
}

test signed_used_after_expiry() fail {
  // fresh by staleness (60 s) but past the signer's expiry (ts + 120 s): a held quote
  read_price(
    Signed(test_vk),
    tx_between(test_ts + 100_000, test_ts + 130_000),
    3153,
    300_000,
    Some(test_price()),
    nonce(),
  ).price == Price(412345, -2)
}

test signed_expiry_tampered() fail {
  read(
    tx_between(test_ts, test_ts + 30_000),
    3153,
    SignedPrice { ..test_price(), valid_until_ms: test_ts + 3_600_000 },
    nonce(),
  ) == Price(412345, -2)
}

fn closed_price() -> SignedPrice {
  // last close stamped a day before, quote signed for the next 2 minutes
  SignedPrice {
    ..test_price(),
    timestamp_ms: test_ts - 86_400_000,
    valid_until_ms: test_ts + 120_000,
    closed: True,
    signature: #"9b6144414e4117f1cc9f1e9270780562390e27e8ba817297897c00b386a7dca48f3fcd2cbc6d11458ff39aff6dac78e23827ded5877b4538580f13e15e86fd0e",
  }
}

test signed_closed_last_close_is_accepted() {
  // a day old is fine while the exchange is closed, and the quote says so
  read_price(Signed(test_vk), tx_between(test_ts, test_ts + 30_000), 3153, 60_000, Some(closed_price()), nonce()) == Quote { price: Price(412345, -2), closed: True }
}

test signed_closed_flag_flipped() fail {
  // the same day-old price passed off as live: the signature covers the flag
  read(tx_between(test_ts, test_ts + 30_000), 3153, SignedPrice { ..closed_price(), closed: False }, nonce()) == Price(412345, -2)
}

test signed_closed_still_expires() fail {
  read(tx_between(test_ts + 100_000, test_ts + 130_000), 3153, closed_price(), nonce()) == Price(412345, -2)
}

test signed_closed_window_still_bounded() fail {
  read(tx_between(test_ts - 3_600_000, test_ts + 30_000), 3153, closed_price(), nonce()) == Price(412345, -2)
}

test signed_future() fail {
  read(
    tx_between(test_ts - 120_000, test_ts - 90_000),
    3153,
    test_price(),
    nonce(),
  ) == Price(412345, -2)
}

test signed_zero_price() fail {
  read(
    tx_between(test_ts, test_ts + 30_000),
    3153,
    SignedPrice {
      ..test_price(),
      mantissa: 0,
      signature: #"a6caa5676e8bfd14a12bace4cd6515bd081639f79d501e25b3c293146165c9d661c74c41013a8fdcc73e66d55a81ef7d9b04b6fe94566085da512a7fd4a81a02",
    },
    nonce(),
  ) == Price(0, -2)
}

test signed_missing() fail {
  read_price(
    Signed(test_vk),
    tx_between(test_ts, test_ts + 30_000),
    3153,
    60_000,
    None,
    nonce(),
  ).price == Price(412345, -2)
}
