//// Pool and position validation logic of the `praetor` multivalidator.
////
//// One pool UTxO (identified by the `POOL` NFT) holds LP liquidity. Each open
//// position is its own UTxO at the same script address, holding the trader's
//// margin plus the reserve the pool set aside for the maximum gain, and a
//// position NFT. All settlement logic runs in the pool spend; a position UTxO
//// can only be spent together with the pool.

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/math.{min} as num
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{
  AssetName, Assets, PolicyId, from_asset, lovelace_of, merge, quantity_of,
  tokens, without_lovelace, zero,
}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use praetor/math
use praetor/oracle.{OracleSource, Quote, SignedPrice, read_price, window}
use praetor/types.{
  Asset, Close, Deposit, LaunchPool, Liquidate, Long, Market, MintAction, Open,
  OpenInterest, Pool, PoolAction, PoolDatum, PoolOp, Position, PositionDatum,
  PraetorConfig, PraetorDatum, Price, Short, Side, Withdraw,
}

pub type SpendRedeemer {
  PoolSpend { action: PoolAction, price: Option<SignedPrice> }
  PositionSpend
}

pub const pool_nft: AssetName = "POOL"

/// LP share token, a CIP-68 fungible token (label 333) named "PLP".
pub const lp_token: AssetName = #"0014df10504c50"

/// Its CIP-68 reference NFT (label 100), minted once at launch; its datum
/// carries the token's name, ticker, decimals and logo for wallets.
pub const lp_reference: AssetName = #"000643b0504c50"

/// Asset name of the ContractsLibrary Settings NFT ("settings").
pub const settings_nft: AssetName = "settings"

/// Position NFT name: the id of the transaction that produced the pool input.
/// Every pool transaction produces exactly one pool output, so the id is unique
/// per pool input, and it is trivially reproducible off-chain.
pub fn position_name(pool_input: OutputReference) -> AssetName {
  pool_input.transaction_id
}

// ------------------------------- SHARED HELPERS -------------------------------

fn read_config(settings_policy: PolicyId, tx: Transaction) -> PraetorConfig {
  expect Some(input) = list.find(
    tx.reference_inputs,
    fn(i) { quantity_of(i.output.value, settings_policy, settings_nft) == 1 },
  )
  expect InlineDatum(raw) = input.output.datum
  expect sd: SettingsDatum = raw
  expect cfg: PraetorConfig = sd.current
  cfg
}

fn stable_of(asset: Asset, value: Assets) -> Int {
  quantity_of(value, asset.policy, asset.name)
}

fn stable(asset: Asset, n: Int) -> Assets {
  from_asset(asset.policy, asset.name, n)
}

/// Bounds on what a Settings change may set: no admin path can push fees or
/// shares past 100%, remove the maintenance margin, disable staleness, or set a
/// borrow rate above 10% a day.
pub fn valid_config(cfg: PraetorConfig) -> Bool {
  and {
    cfg.protocol_fee_share_bps >= 0,
    cfg.protocol_fee_share_bps <= 10_000,
    cfg.min_margin > 0,
  }
}

pub fn valid_market(m: Market) -> Bool {
  let fee_ok = fn(b: Int) { b >= 0 && b <= 1_000 }
  and {
    m.max_leverage >= 1,
    m.max_leverage <= 100,
    m.maint_margin_bps > 0,
    m.maint_margin_bps < 10_000,
    fee_ok(m.open_fee_bps),
    fee_ok(m.close_fee_bps),
    fee_ok(m.liq_fee_bps),
    m.max_gain_bps > 0,
    m.max_gain_bps <= 100_000,
    m.max_oi > 0,
    m.max_staleness_ms > 0,
    // 30 min ceiling: room for delayed (~10 min) public feeds on testnet;
    // Pyth Lazer markets use seconds.
    m.max_staleness_ms <= 1_800_000,
    // a position at max leverage must start above its maintenance margin
    m.max_leverage * m.maint_margin_bps < 10_000,
    m.borrow_bps_per_day >= 0,
    m.borrow_bps_per_day <= 1_000,
  }
}

fn own_hash(own_ref: OutputReference, tx: Transaction) -> (Input, PolicyId) {
  expect Some(input) = transaction.find_input(tx.inputs, own_ref)
  expect Script(hash) = input.output.address.payment_credential
  (input, hash)
}

/// The tokens this transaction mints/burns under `policy`.
fn minted(tx: Transaction, policy: PolicyId) -> Assets {
  tokens(tx.mint, policy)
    |> dict.foldl(
        zero,
        fn(name, qty, acc) { merge(acc, from_asset(policy, name, qty)) },
      )
}

/// Paid to `addr` at least `amount` stable, tagged with `tag` (anti double
/// satisfaction). Nothing is required when `amount` is zero.
fn paid_tagged(
  asset: Asset,
  tx: Transaction,
  addr: Address,
  amount: Int,
  tag: OutputReference,
) -> Bool {
  amount == 0 || list.any(
    tx.outputs,
    fn(o) {
      o.address == addr && o.datum == InlineDatum(tag) && stable_of(
        asset,
        o.value,
      ) >= amount
    },
  )
}

fn paid_to_key_tagged(
  asset: Asset,
  tx: Transaction,
  key: VerificationKeyHash,
  amount: Int,
  tag: OutputReference,
) -> Bool {
  amount == 0 || list.any(
    tx.outputs,
    fn(o) {
      o.address.payment_credential == VerificationKey(key) && o.datum == InlineDatum(
        tag,
      ) && stable_of(asset, o.value) >= amount
    },
  )
}

fn find_market(cfg: PraetorConfig, feed_id: Int) -> Market {
  expect Some(m) = list.find(cfg.markets, fn(m) { m.feed_id == feed_id })
  m
}

/// Moves one side of a market's open interest by `delta`. A live trade also
/// makes the new skew the market's anchor (spec §15).
fn bump_oi(
  oi: List<OpenInterest>,
  feed_id: Int,
  side: Side,
  delta: Int,
  live: Bool,
) -> List<OpenInterest> {
  let bump = fn(e: OpenInterest) {
    let e =
      when side is {
        Long -> OpenInterest { ..e, long: e.long + delta }
        Short -> OpenInterest { ..e, short: e.short + delta }
      }
    if live {
      OpenInterest { ..e, anchor: e.long - e.short }
    } else {
      e
    }
  }
  if list.any(oi, fn(e) { e.feed_id == feed_id }) {
    list.map(
      oi,
      fn(e) {
        if e.feed_id == feed_id {
          bump(e)
        } else {
          e
        }
      },
    )
  } else {
    list.concat(
      oi,
      [bump(OpenInterest { feed_id, long: 0, short: 0, anchor: 0 })],
    )
  }
}

/// Price and fee rate of a trade that moves the skew by `delta`. Live: the
/// quote and the market's fee. Closed exchange: the last close moved by the
/// skew from the anchor, and the after-hours fee (spec §15).
fn terms(
  q: Quote,
  market: Market,
  e: OpenInterest,
  delta: Int,
  buy: Bool,
  fee_bps: Int,
) -> (Price, Int) {
  if q.closed {
    let s0 = e.long - e.short
    (
      math.skew_price(
        q.price,
        s0,
        s0 + delta,
        e.anchor,
        market.max_leverage,
        market.max_oi,
        buy,
      ),
      math.closed_fee_bps(fee_bps, market.max_leverage),
    )
  } else {
    (q.price, fee_bps)
  }
}

fn oi_of(oi: List<OpenInterest>, feed_id: Int) -> OpenInterest {
  when list.find(oi, fn(e) { e.feed_id == feed_id }) is {
    Some(e) -> e
    None -> OpenInterest { feed_id, long: 0, short: 0, anchor: 0 }
  }
}

/// The skew, long minus short, that `delta` of `side` adds.
fn signed(side: Side, delta: Int) -> Int {
  when side is {
    Long -> delta
    Short -> -delta
  }
}

// ------------------------------- SPEND ----------------------------------------

pub fn spend(
  _seed: OutputReference,
  settings_policy: PolicyId,
  oracle: OracleSource,
  stable_asset: Asset,
  datum: Option<PraetorDatum>,
  redeemer: SpendRedeemer,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  let (own_input, own) = own_hash(own_ref, tx)
  when redeemer is {
    PositionSpend -> {
      // A position may only move together with the pool, which runs the rules.
      expect Some(Position(_)) = datum
      expect quantity_of(own_input.output.value, own, pool_nft) == 0
      list.any(
        tx.inputs,
        fn(i) { quantity_of(i.output.value, own, pool_nft) == 1 },
      )
    }
    PoolSpend { action, price } -> {
      expect Some(Pool(pd)) = datum
      expect quantity_of(own_input.output.value, own, pool_nft) == 1
      let cfg = read_config(settings_policy, tx)
      expect valid_config(cfg)
      let own_address = own_input.output.address
      // Other inputs at this script address are positions.
      let others = list.filter(
        tx.inputs,
        fn(i) {
          i.output.address.payment_credential == Script(own) && i.output_reference != own_ref
        },
      )
      expect Some(pool_out) = list.find(
        tx.outputs,
        fn(o) {
          o.address == own_address && quantity_of(o.value, own, pool_nft) == 1
        },
      )
      expect InlineDatum(raw_out) = pool_out.datum
      expect Pool(pd_out): PraetorDatum = raw_out
      let free_in = stable_of(stable_asset, own_input.output.value)
      let nav = free_in + pd.reserved
      // The pool output carries exactly stable + POOL, keeps at least the
      // pool's lovelace, and holds no reference script (fee griefing).
      let pool_out_is = fn(amount: Int) {
        and {
          amount >= 0,
          without_lovelace(pool_out.value) == (
            stable(stable_asset, amount)
              |> merge(from_asset(own, pool_nft, 1))
          ),
          lovelace_of(pool_out.value) >= lovelace_of(own_input.output.value),
          pool_out.reference_script == None,
        }
      }
      when action is {
        Deposit { amount } -> {
          let s = math.shares_for_deposit(amount, pd.shares, nav)
          and {
            others == [],
            amount > 0,
            s > 0,
            pool_out_is(free_in + amount),
            pd_out == PoolDatum { ..pd, shares: pd.shares + s },
            minted(tx, own) == from_asset(own, lp_token, s),
          }
        }
        Withdraw { shares } -> {
          let pay = math.payout_for_shares(shares, pd.shares, nav)
          let left = pd.shares - shares
          and {
            others == [],
            shares > 0,
            left >= 0,
            left > 0 || pd.reserved == 0,
            pay <= free_in,
            pool_out_is(free_in - pay),
            pd_out == PoolDatum { ..pd, shares: left },
            minted(tx, own) == from_asset(own, lp_token, -shares),
          }
        }
        Open { feed_id, side, margin, leverage, owner } -> {
          let market = find_market(cfg, feed_id)
          let notional = margin * leverage
          let reserve = math.bps(notional, market.max_gain_bps)
          let q = read_price(
            oracle,
            tx,
            feed_id,
            market.max_staleness_ms,
            price,
            own_ref,
          )
          // closed exchange: half the leverage, twice the fee, priced by skew
          let max_leverage =
            if q.closed {
              num.max(1, market.max_leverage / 2)
            } else {
              market.max_leverage
            }
          let e = oi_of(pd.oi, feed_id)
          let (entry, fee_bps) =
            terms(
              q,
              market,
              e,
              signed(side, notional),
              side == Long,
              market.open_fee_bps,
            )
          let fee = math.bps(notional, fee_bps)
          let treasury_cut = math.bps(fee, cfg.protocol_fee_share_bps)
          let name = position_name(own_ref)
          let (opened_at, _) = window(tx)
          let expected_position = PositionDatum {
            owner,
            feed_id,
            side,
            entry,
            notional,
            margin,
            reserve,
            maint_margin_bps: market.maint_margin_bps,
            close_fee_bps: market.close_fee_bps,
            liq_fee_bps: market.liq_fee_bps,
            max_staleness_ms: market.max_staleness_ms,
            borrow_bps_per_day: market.borrow_bps_per_day,
            opened_at,
          }
          let oi = bump_oi(pd.oi, feed_id, side, notional, !q.closed)
          and {
            others == [],
            valid_market(market),
            market.enabled,
            leverage >= 1,
            leverage <= max_leverage,
            margin >= cfg.min_margin,
            reserve <= free_in,
            when side is {
              Long -> e.long
              Short -> e.short
            } + notional <= market.max_oi,
            list.has(tx.extra_signatories, owner),
            pool_out_is(free_in - reserve + fee - treasury_cut),
            pd_out == PoolDatum { ..pd, reserved: pd.reserved + reserve, oi },
            minted(tx, own) == from_asset(own, name, 1),
            list.any(
              tx.outputs,
              fn(o) {
                o.address == own_address && without_lovelace(o.value) == (
                  stable(stable_asset, margin + reserve)
                    |> merge(from_asset(own, name, 1))
                ) && o.datum == InlineDatum(Position(expected_position)) && o.reference_script == None
              },
            ),
            paid_tagged(stable_asset, tx, cfg.treasury, treasury_cut, own_ref),
          }
        }
        Close -> {
          expect [pos_input] = others
          let (ps, name) = read_position(pos_input, own)
          let q = read_price(
            oracle,
            tx,
            ps.feed_id,
            ps.max_staleness_ms,
            price,
            own_ref,
          )
          // closed exchange: the exit comes from the skew this close leaves
          // behind, at the after-hours close fee
          let (exit, fee_bps) =
            terms(
              q,
              find_market(cfg, ps.feed_id),
              oi_of(pd.oi, ps.feed_id),
              -signed(ps.side, ps.notional),
              ps.side == Short,
              ps.close_fee_bps,
            )
          let pnl = net_pnl(ps, exit, tx)
          let (to_trader, fee_taken, to_pool) =
            math.settle_close(
              ps.margin,
              ps.reserve,
              pnl,
              math.bps(ps.notional, fee_bps),
            )
          let treasury_cut = math.bps(fee_taken, cfg.protocol_fee_share_bps)
          let tag = pos_input.output_reference
          and {
            list.has(tx.extra_signatories, ps.owner),
            pool_out_is(free_in + to_pool + fee_taken - treasury_cut),
            pd_out == settled(pd, ps, !q.closed),
            minted(tx, own) == from_asset(own, name, -1),
            paid_to_key_tagged(stable_asset, tx, ps.owner, to_trader, tag),
            paid_tagged(stable_asset, tx, cfg.treasury, treasury_cut, tag),
          }
        }
        Liquidate -> {
          expect [pos_input] = others
          let (ps, name) = read_position(pos_input, own)
          let q = read_price(
            oracle,
            tx,
            ps.feed_id,
            ps.max_staleness_ms,
            price,
            own_ref,
          )
          // nobody is liquidated on a price the pool's own skew made
          expect !q.closed
          let exit = q.price
          let pnl = net_pnl(ps, exit, tx)
          let (to_trader, _to_liquidator, to_pool) = math.settle_liquidation(
            ps.margin,
            ps.reserve,
            pnl,
            math.bps(ps.notional, ps.close_fee_bps),
            math.bps(ps.notional, ps.liq_fee_bps),
          )
          and {
            math.is_liquidatable(
              ps.margin,
              pnl,
              ps.notional,
              ps.maint_margin_bps,
            ),
            pool_out_is(free_in + to_pool),
            pd_out == settled(pd, ps, True),
            minted(tx, own) == from_asset(own, name, -1),
            // the owner gets their remainder and the min-ADA they locked in the position
            list.any(
              tx.outputs,
              fn(o) {
                and {
                  o.address.payment_credential == VerificationKey(ps.owner),
                  o.datum == InlineDatum(pos_input.output_reference),
                  stable_of(stable_asset, o.value) >= to_trader,
                  lovelace_of(o.value) >= lovelace_of(pos_input.output.value),
                }
              },
            ),
          }
        }
      }
    }
  }
}

/// Price PnL, capped at the reserve (the most a trader can win), minus the
/// borrow fee accrued from `opened_at` to the transaction's upper bound, which
/// is never earlier than the moment it is included. Capping first means a
/// position far past its max gain still pays its borrow fee.
fn net_pnl(ps: PositionDatum, exit: Price, tx: Transaction) -> Int {
  let (_, upper) = window(tx)
  min(math.pnl(ps.side, ps.notional, ps.entry, exit), ps.reserve) - math.borrow_fee(
    ps.notional,
    ps.borrow_bps_per_day,
    ps.opened_at,
    upper,
  )
}

/// Position datum and NFT name of a position input. The input must hold
/// exactly one token of this policy, quantity 1, that is not POOL, PLP or the
/// PLP reference NFT (all of which could otherwise sit at the script address).
fn read_position(input: Input, own: PolicyId) -> (PositionDatum, AssetName) {
  expect [Pair(name, 1)] = tokens(input.output.value, own) |> dict.to_pairs
  expect name != pool_nft && name != lp_token && name != lp_reference
  expect InlineDatum(raw) = input.output.datum
  expect Position(ps): PraetorDatum = raw
  (ps, name)
}

/// The pool after a position leaves. A live exit re-anchors the market's skew.
fn settled(pd: PoolDatum, ps: PositionDatum, live: Bool) -> PoolDatum {
  PoolDatum {
    ..pd,
    reserved: pd.reserved - ps.reserve,
    oi: bump_oi(pd.oi, ps.feed_id, ps.side, -ps.notional, live),
  }
}

// ------------------------------- MINT -----------------------------------------

pub fn mint(
  seed: OutputReference,
  settings_policy: PolicyId,
  stable_asset: Asset,
  redeemer: MintAction,
  policy_id: PolicyId,
  tx: Transaction,
) -> Bool {
  when redeemer is {
    LaunchPool -> {
      expect valid_config(read_config(settings_policy, tx))
      expect Some(_) = transaction.find_input(tx.inputs, seed)
      let initial = quantity_of(tx.mint, policy_id, lp_token)
      and {
        initial > 0,
        // POOL, the initial LP shares, and the one-time CIP-68 reference NFT
        minted(tx, policy_id) == (
          from_asset(policy_id, pool_nft, 1)
            |> merge(from_asset(policy_id, lp_token, initial))
            |> merge(from_asset(policy_id, lp_reference, 1))
        ),
        list.any(
          tx.outputs,
          fn(o) {
            o.address.payment_credential == Script(policy_id) && without_lovelace(
              o.value,
            ) == (
              stable(stable_asset, initial)
                |> merge(from_asset(policy_id, pool_nft, 1))
            ) && o.datum == InlineDatum(
              Pool(PoolDatum { shares: initial, reserved: 0, oi: [] }),
            ) && o.reference_script == None
          },
        ),
      }
    }
    // Amounts are enforced by the pool spend, which must run in the same tx.
    PoolOp ->
      list.any(
        tx.inputs,
        fn(i) { quantity_of(i.output.value, policy_id, pool_nft) == 1 },
      )
  }
}
