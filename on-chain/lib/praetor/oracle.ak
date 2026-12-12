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
  signature: ByteArray,
}

/// Bytes signed by the fallback oracle key (mirrored off-chain):
/// "PRAETOR3" ‖ u32(feed_id) ‖ u64(mantissa + 2^63) ‖ u8(expo + 128)
///   ‖ u64(timestamp_ms) ‖ u64(valid_until_ms) ‖ nonce tx id (32 bytes)
///   ‖ u16(nonce output index).
/// The nonce is the pool input being spent, so a signature is single-use.
pub fn price_message(
  feed_id: Int,
  mantissa: Int,
  expo: Int,
  timestamp_ms: Int,
  valid_until_ms: Int,
  nonce: OutputReference,
) -> ByteArray {
  "PRAETOR3"
    |> bytearray.concat(bytearray.from_int_big_endian(feed_id, 4))
    |> bytearray.concat(
        bytearray.from_int_big_endian(mantissa + 9_223_372_036_854_775_808, 8),
      )
    |> bytearray.concat(bytearray.from_int_big_endian(expo + 128, 1))
    |> bytearray.concat(bytearray.from_int_big_endian(timestamp_ms, 8))
    |> bytearray.concat(bytearray.from_int_big_endian(valid_until_ms, 8))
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
fn fresh(tx: Transaction, ts: Int, max_staleness_ms: Int) -> Bool {
  let (lower, upper) = window(tx)
  and {
    upper - lower <= max_staleness_ms,
    upper - ts <= max_staleness_ms,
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
) -> Price {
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
            nonce,
          ),
          p.signature,
        )
      expect fresh(tx, p.timestamp_ms, max_staleness_ms)
      let (_, upper) = window(tx)
      expect upper <= p.valid_until_ms
      Price { mantissa: p.mantissa, expo: p.expo }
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
      expect fresh(tx, ts, max_staleness_ms)
      p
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
    signature: #"2c38b6033f37c9f40e0a1edb09d5d7e6fd8dbfc3977b719914ef96c465850676f4b232867bf39b381e687a4fdf86a4f29de2ecb3e951aee4213bf812277fe50d",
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
  read_price(Signed(test_vk), tx, feed_id, 60_000, Some(p), n)
}

test price_message_layout() {
  price_message(3153, 412345, -2, test_ts, test_ts + 120_000, nonce()) == #"50524145544f523300000c518000000000064ab97e0000019b0a0a36000000019b0a0c0ac033333333333333333333333333333333333333333333333333333333333333330000"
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
  ) == Price(412345, -2)
}

test signed_expiry_tampered() fail {
  read(
    tx_between(test_ts, test_ts + 30_000),
    3153,
    SignedPrice { ..test_price(), valid_until_ms: test_ts + 3_600_000 },
    nonce(),
  ) == Price(412345, -2)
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
      signature: #"3bcef454ce0d186e7f582028bf63bbd63ec29d1f9ecdbd805d1f9efb49a7234045e9ac13a0ac9ba5f2e167eb3976211a219e8a07b3e1f9b6ae449758351c8d05",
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
  ) == Price(412345, -2)
}
