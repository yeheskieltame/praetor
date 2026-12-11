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
use cardano/transaction.{Transaction, placeholder}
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
  signature: ByteArray,
}

/// Bytes signed by the fallback oracle key (mirrored off-chain):
/// "PRAETOR1" ‖ u32(feed_id) ‖ u64(mantissa + 2^63) ‖ u8(expo + 128) ‖ u64(ts).
pub fn price_message(
  feed_id: Int,
  mantissa: Int,
  expo: Int,
  timestamp_ms: Int,
) -> ByteArray {
  "PRAETOR1"
    |> bytearray.concat(bytearray.from_int_big_endian(feed_id, 4))
    |> bytearray.concat(
        bytearray.from_int_big_endian(mantissa + 9_223_372_036_854_775_808, 8),
      )
    |> bytearray.concat(bytearray.from_int_big_endian(expo + 128, 1))
    |> bytearray.concat(bytearray.from_int_big_endian(timestamp_ms, 8))
}

/// The transaction's validity lower bound in POSIX ms; fails when unbounded.
pub fn now(tx: Transaction) -> Int {
  expect Finite(lower) = tx.validity_range.lower_bound.bound_type
  lower
}

fn fresh(tx: Transaction, ts: Int, max_staleness_ms: Int) -> Bool {
  let t = now(tx)
  t - ts <= max_staleness_ms && ts <= t + 60_000
}

/// Price of `feed_id` for this transaction. Fails if the price is missing,
/// unauthenticated, for another feed, or not fresh.
pub fn read_price(
  source: OracleSource,
  tx: Transaction,
  feed_id: Int,
  max_staleness_ms: Int,
  signed: Option<SignedPrice>,
) -> Price {
  when source is {
    Signed { vk } -> {
      expect Some(p) = signed
      expect p.feed_id == feed_id
      expect
        builtin.verify_ed25519_signature(
          vk,
          price_message(p.feed_id, p.mantissa, p.expo, p.timestamp_ms),
          p.signature,
        )
      expect fresh(tx, p.timestamp_ms, max_staleness_ms)
      Price { mantissa: p.mantissa, expo: p.expo }
    }
    PythLazer { pyth_id } -> {
      expect Some(price) =
        list.find_map(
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

const test_sig =
  #"732dfb159f4968a89ba485f2ce5dd92f6a9a639d125d6f19679d37929e56c9f5c1dde1cb1ad54d82678c668bedef328359c4070527cd69e955f725dde8031d09"

const test_ts = 1_765_400_000_000

fn test_price() -> SignedPrice {
  SignedPrice {
    feed_id: 3153,
    mantissa: 412345,
    expo: -2,
    timestamp_ms: test_ts,
    signature: test_sig,
  }
}

fn tx_from(lower: Int) -> Transaction {
  Transaction {
    ..placeholder,
    validity_range: interval.after(lower),
  }
}

test price_message_layout() {
  price_message(3153, 412345, -2, test_ts) == #"50524145544f523100000c518000000000064ab97e0000019b0a0a3600"
}

test signed_ok() {
  read_price(
    Signed(test_vk),
    tx_from(test_ts + 30_000),
    3153,
    60_000,
    Some(test_price()),
  ) == Price(412345, -2)
}

test signed_wrong_feed() fail {
  read_price(
    Signed(test_vk),
    tx_from(test_ts + 30_000),
    3063,
    60_000,
    Some(test_price()),
  ) == Price(412345, -2)
}

test signed_bad_sig() fail {
  read_price(
    Signed(test_vk),
    tx_from(test_ts + 30_000),
    3153,
    60_000,
    Some(SignedPrice { ..test_price(), mantissa: 999999 }),
  ) == Price(999999, -2)
}

test signed_stale() fail {
  read_price(
    Signed(test_vk),
    tx_from(test_ts + 120_000),
    3153,
    60_000,
    Some(test_price()),
  ) == Price(412345, -2)
}

test signed_future() fail {
  read_price(
    Signed(test_vk),
    tx_from(test_ts - 120_000),
    3153,
    60_000,
    Some(test_price()),
  ) == Price(412345, -2)
}

test signed_missing() fail {
  read_price(Signed(test_vk), tx_from(test_ts), 3153, 60_000, None) == Price(
    412345,
    -2,
  )
}

test no_lower_bound() fail {
  read_price(
    Signed(test_vk),
    Transaction { ..placeholder, validity_range: interval.everything },
    3153,
    60_000,
    Some(test_price()),
  ) == Price(412345, -2)
}
