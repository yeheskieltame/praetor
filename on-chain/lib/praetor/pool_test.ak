//// Scenario tests for the pool/position validator logic (`praetor/pool`).
//// Numbers (base units, 6 decimals):
////   pool 1_000 tUSD / 1_000 shares; trader margin 100 × 5 = 500 notional;
////   reserve 50% of notional = 250; open/close fee 10 bps = 0.5;
////   protocol share 20% of fees; liquidation fee 1% = 5; maintenance 5% = 25.
////   Gold entry 4000.00, exits 4400 (+10%), 3600 (−10%), 3400 (−15%), 6400 (+60%).

use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Address, from_script, from_verification_key}
use cardano/assets.{Assets, PolicyId, from_asset, from_lovelace, merge, zero}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/settings/types.{SettingsDatum} as settings
use praetor/oracle.{Signed, SignedPrice}
use praetor/pool.{
  PoolSpend, PositionSpend, lp_reference, lp_token, pool_nft, position_name,
  settings_nft, valid_market,
}
use praetor/types.{
  Asset, Close, Deposit, LaunchPool, Liquidate, Long, Market, Open, OpenInterest,
  Pool, PoolAction, PoolDatum, PoolOp, Position, PositionDatum, PraetorConfig,
  Price, Withdraw,
}

// ------------------------------- FIXTURES -------------------------------------

const own: PolicyId =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const settings_policy: PolicyId =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const stable_policy: PolicyId =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const stable_name = "tUSD"

const owner: VerificationKeyHash =
  #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"

const treasury_vkh: VerificationKeyHash =
  #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const oracle_vk =
  #"8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c"

const t0 = 1_765_400_000_000

const t1 = 1_765_403_600_000

const gold = 3153

fn ref(byte: ByteArray, ix: Int) -> OutputReference {
  let b4 = bytearray.concat(
    bytearray.concat(byte, byte),
    bytearray.concat(byte, byte),
  )
  let b16 = bytearray.concat(bytearray.concat(b4, b4), bytearray.concat(b4, b4))
  OutputReference {
    transaction_id: bytearray.concat(b16, b16),
    output_index: ix,
  }
}

const seed_ref_byte = #"11"

const pool_ref_byte = #"33"

const pos_ref_byte = #"44"

fn seed_ref() -> OutputReference {
  ref(seed_ref_byte, 0)
}

fn pool_ref() -> OutputReference {
  ref(pool_ref_byte, 0)
}

fn pos_ref() -> OutputReference {
  ref(pos_ref_byte, 1)
}

fn opened_at_ref() -> OutputReference {
  ref(#"55", 0)
}

fn stable_asset() -> Asset {
  Asset { policy: stable_policy, name: stable_name }
}

fn gold_market() -> Market {
  Market {
    feed_id: gold,
    max_leverage: 10,
    maint_margin_bps: 500,
    open_fee_bps: 10,
    close_fee_bps: 10,
    liq_fee_bps: 100,
    max_gain_bps: 5000,
    max_oi: 2_000_000_000,
    max_staleness_ms: 60_000,
    borrow_bps_per_day: 0,
    enabled: True,
  }
}

fn config_with(markets: List<Market>) -> PraetorConfig {
  PraetorConfig {
    treasury: from_verification_key(treasury_vkh),
    protocol_fee_share_bps: 2000,
    min_margin: 10_000_000,
    markets,
  }
}

fn settings_input_with(policy: PolicyId, cfg: PraetorConfig) -> Input {
  let current: Data = cfg
  Input {
    output_reference: ref(#"22", 0),
    output: Output {
      address: from_script(policy),
      value: from_lovelace(2_000_000)
        |> merge(from_asset(policy, settings_nft, 1)),
      datum: InlineDatum(
        SettingsDatum { current, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  }
}

fn settings_input() -> Input {
  settings_input_with(settings_policy, config_with([gold_market()]))
}

fn stable(n: Int) -> Assets {
  from_asset(stable_policy, stable_name, n)
}

fn pool_output(amount: Int, pd: PoolDatum) -> Output {
  Output {
    address: from_script(own),
    value: from_lovelace(5_000_000)
      |> merge(stable(amount))
      |> merge(from_asset(own, pool_nft, 1)),
    datum: InlineDatum(Pool(pd)),
    reference_script: None,
  }
}

fn pool_input(amount: Int, pd: PoolDatum) -> Input {
  Input { output_reference: pool_ref(), output: pool_output(amount, pd) }
}

fn long_position(entry: Int) -> PositionDatum {
  PositionDatum {
    owner,
    feed_id: gold,
    side: Long,
    entry: Price(entry, -2),
    notional: 500_000_000,
    margin: 100_000_000,
    reserve: 250_000_000,
    maint_margin_bps: 500,
    close_fee_bps: 10,
    liq_fee_bps: 100,
    max_staleness_ms: 60_000,
    borrow_bps_per_day: 0,
    opened_at: t0,
  }
}

fn position_output(name: ByteArray, ps: PositionDatum) -> Output {
  Output {
    address: from_script(own),
    value: from_lovelace(2_000_000)
      |> merge(stable(ps.margin + ps.reserve))
      |> merge(from_asset(own, name, 1)),
    datum: InlineDatum(Position(ps)),
    reference_script: None,
  }
}

fn position_input() -> Input {
  Input {
    output_reference: pos_ref(),
    output: position_output(
      position_name(opened_at_ref()),
      long_position(400000),
    ),
  }
}

fn tagged(addr: Address, amount: Int, tag: OutputReference) -> Output {
  Output {
    address: addr,
    value: from_lovelace(1_500_000) |> merge(stable(amount)),
    datum: InlineDatum(tag),
    reference_script: None,
  }
}

fn owner_out(amount: Int) -> Output {
  tagged(from_verification_key(owner), amount, pos_ref())
}

/// A liquidated owner's output: their remainder plus the position's 2 ADA.
fn owner_back(amount: Int) -> Output {
  Output {
    ..owner_out(amount),
    value: from_lovelace(2_000_000) |> merge(stable(amount)),
  }
}

fn treasury_out(amount: Int, tag: OutputReference) -> Output {
  tagged(from_verification_key(treasury_vkh), amount, tag)
}

fn signed(mantissa: Int, ts: Int, signature: ByteArray) -> Option<SignedPrice> {
  Some(
    SignedPrice {
      feed_id: gold,
      mantissa,
      expo: -2,
      timestamp_ms: ts,
      valid_until_ms: ts + 120_000,
      closed: False,
      signature,
    },
  )
}

fn p4000() -> Option<SignedPrice> {
  signed(
    400000,
    t0,
    #"596e30aa77b4a01730323e090eaf3b41b348902e1bd1bb2b67cd19268a72634413424a990adc5d524e7a887a4198eab7d50d1a33c928b4621a873d197333800e",
  )
}

fn p4400() -> Option<SignedPrice> {
  signed(
    440000,
    t1,
    #"a4f61517c2f529f9efa1d73a13e5df4a35f564a6b60770a7200860246d9093db96d8ef765beeec171396038efd9d453bf9c30a070d774743cad7fd1f695bb005",
  )
}

fn p3400() -> Option<SignedPrice> {
  signed(
    340000,
    t1,
    #"a12c7aed4988876494e02b09e5a181630b1d03ae1e22eac9eb419470b95630d77394d49980c54794a1793af2cc5abbeb873328e17a6072bbd2d1ecb57c036c05",
  )
}

fn p3600() -> Option<SignedPrice> {
  signed(
    360000,
    t1,
    #"b7a3965fbb526657a5ab7ae9c2abeacf5fe753cf33c9856ddb747077ade706272473e425dc551899f70daf911e9f5d70e02da3cf0081a0c4f2b87114b9ed7304",
  )
}

fn p6400() -> Option<SignedPrice> {
  signed(
    640000,
    t1,
    #"fc84bab47c2a897ff785a782eec744d7a7304ce414686fafdfd1556b5d8672ab2bb63f1366ba389ce2d82220f5154a2c4e69bd8a3f436dca5d43c48635dd9e06",
  )
}

fn p2000() -> Option<SignedPrice> {
  signed(
    200000,
    t1,
    #"7ff66909732e384a830a33acfcfe60254cfb27c49dae3794e61cec37f0aa562e009c0e33addd5afc2286d247227c24312cd6ade6877010028c738dc33255fd0e",
  )
}

/// 4400.0000 quoted with exponent -4 (entry was 4000.00 with exponent -2).
fn p4400_expo4() -> Option<SignedPrice> {
  Some(
    SignedPrice {
      feed_id: gold,
      mantissa: 44000000,
      expo: -4,
      timestamp_ms: t1,
      valid_until_ms: t1 + 120_000,
      closed: False,
      signature: #"d56186148037275edf71f3a3e7c332c1944e130e4e089a96cd133a3098fb35e5f0a52b76e750e0f7b564ad6c703d9cc8046c6cc121e2850ec8f08ea98cc4db05",
    },
  )
}

fn run_pool(
  pd: PoolDatum,
  action: PoolAction,
  price: Option<SignedPrice>,
  tx: Transaction,
) -> Bool {
  pool.spend(
    seed_ref(),
    settings_policy,
    Signed(oracle_vk),
    stable_asset(),
    Some(Pool(pd)),
    PoolSpend { action, price },
    pool_ref(),
    tx,
  )
}

fn base_pd() -> PoolDatum {
  PoolDatum { shares: 1_000_000_000, reserved: 0, oi: [] }
}

// after a live open the skew (500 long) is also the anchor
fn open_pd() -> PoolDatum {
  PoolDatum {
    shares: 1_000_000_000,
    reserved: 250_000_000,
    oi: [OpenInterest(gold, 500_000_000, 0, 500_000_000)],
  }
}

// the same long opened while the exchange was closed: the anchor stays put
fn closed_open_pd() -> PoolDatum {
  PoolDatum { ..open_pd(), oi: [OpenInterest(gold, 500_000_000, 0, 0)] }
}

fn closed_pd() -> PoolDatum {
  PoolDatum {
    shares: 1_000_000_000,
    reserved: 0,
    oi: [OpenInterest(gold, 0, 0, 0)],
  }
}

// ------------------------------- DEPOSIT / WITHDRAW ---------------------------

fn deposit_tx(minted: Int, out_shares: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [pool_input(1_000_000_000, base_pd())],
    reference_inputs: [settings_input()],
    outputs: [
      pool_output(1_500_000_000, PoolDatum { ..base_pd(), shares: out_shares }),
    ],
    mint: from_asset(own, lp_token, minted),
  }
}

test deposit_mints_pro_rata() {
  run_pool(
    base_pd(),
    Deposit(500_000_000),
    None,
    deposit_tx(500_000_000, 1_500_000_000),
  )
}

test deposit_overmint_fails() fail {
  run_pool(
    base_pd(),
    Deposit(500_000_000),
    None,
    deposit_tx(600_000_000, 1_600_000_000),
  )
}

test deposit_extra_pool_nft_fails() fail {
  run_pool(
    base_pd(),
    Deposit(500_000_000),
    None,
    Transaction {
      ..deposit_tx(500_000_000, 1_500_000_000),
      mint: from_asset(own, lp_token, 500_000_000)
        |> merge(from_asset(own, pool_nft, 1)),
    },
  )
}

test deposit_with_position_input_fails() fail {
  let tx = deposit_tx(500_000_000, 1_500_000_000)
  run_pool(
    base_pd(),
    Deposit(500_000_000),
    None,
    Transaction {
      ..tx,
      inputs: [pool_input(1_000_000_000, base_pd()), position_input()],
    },
  )
}

fn withdraw_tx(burn: Int, out_amount: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      pool_input(750_000_000, PoolDatum { ..base_pd(), reserved: 250_000_000 }),
    ],
    reference_inputs: [settings_input()],
    outputs: [
      pool_output(
        out_amount,
        PoolDatum {
          shares: 1_000_000_000 - burn,
          reserved: 250_000_000,
          oi: [],
        },
      ),
    ],
    mint: from_asset(own, lp_token, -burn),
  }
}

test withdraw_burns_and_pays() {
  run_pool(
    PoolDatum { ..base_pd(), reserved: 250_000_000 },
    Withdraw(100_000_000),
    None,
    withdraw_tx(100_000_000, 650_000_000),
  )
}

test withdraw_reserved_funds_fails() fail {
  run_pool(
    PoolDatum { ..base_pd(), reserved: 250_000_000 },
    Withdraw(800_000_000),
    None,
    withdraw_tx(800_000_000, -50_000_000),
  )
}

test withdraw_overpay_fails() fail {
  run_pool(
    PoolDatum { ..base_pd(), reserved: 250_000_000 },
    Withdraw(100_000_000),
    None,
    withdraw_tx(100_000_000, 640_000_000),
  )
}

// ------------------------------- OPEN -----------------------------------------

fn open_tx(lower: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [pool_input(1_000_000_000, base_pd())],
    reference_inputs: [settings_input()],
    outputs: [
      pool_output(750_400_000, open_pd()),
      position_output(position_name(pool_ref()), long_position(400000)),
      treasury_out(100_000, pool_ref()),
    ],
    mint: from_asset(own, position_name(pool_ref()), 1),
    extra_signatories: [owner],
    validity_range: interval.between(lower, lower + 30_000),
  }
}

fn open_action(margin: Int, leverage: Int) -> PoolAction {
  Open { feed_id: gold, side: Long, margin, leverage, owner }
}

test open_long_ok() {
  run_pool(base_pd(), open_action(100_000_000, 5), p4000(), open_tx(t0))
}

test open_leverage_above_cap_fails() fail {
  run_pool(base_pd(), open_action(50_000_000, 11), p4000(), open_tx(t0))
}

test open_margin_below_min_fails() fail {
  run_pool(base_pd(), open_action(5_000_000, 100), p4000(), open_tx(t0))
}

test open_stale_price_fails() fail {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    open_tx(t0 + 50_000),
  )
}

test open_backdated_window_fails() fail {
  // lower bound backdated to the price, upper bound an hour later
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      validity_range: interval.between(t0, t0 + 3_600_000),
    },
  )
}

test open_unbounded_window_fails() fail {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction { ..open_tx(t0), validity_range: interval.after(t0) },
  )
}

test open_without_owner_signature_fails() fail {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction { ..open_tx(t0), extra_signatories: [] },
  )
}

test open_reserve_above_free_fails() fail {
  let pd = PoolDatum { ..base_pd(), reserved: 800_000_000 }
  run_pool(
    pd,
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      inputs: [pool_input(200_000_000, pd)],
      outputs: [
        pool_output(
          -49_600_000,
          PoolDatum { ..open_pd(), reserved: 1_050_000_000 },
        ),
        position_output(position_name(pool_ref()), long_position(400000)),
        treasury_out(100_000, pool_ref()),
      ],
    },
  )
}

test open_oi_cap_fails() fail {
  let pd = PoolDatum { ..base_pd(), oi: [OpenInterest(gold, 1_800_000_000, 0, 0)] }
  run_pool(
    pd,
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      inputs: [pool_input(1_000_000_000, pd)],
      outputs: [
        pool_output(
          750_400_000,
          PoolDatum { ..open_pd(), oi: [OpenInterest(gold, 2_300_000_000, 0, 2_300_000_000)] },
        ),
        position_output(position_name(pool_ref()), long_position(400000)),
        treasury_out(100_000, pool_ref()),
      ],
    },
  )
}

test open_disabled_market_fails() fail {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      reference_inputs: [
        settings_input_with(
          settings_policy,
          config_with([Market { ..gold_market(), enabled: False }]),
        ),
      ],
    },
  )
}

test open_fake_settings_fails() fail {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      reference_inputs: [settings_input_with(own, config_with([gold_market()]))],
    },
  )
}

test open_missing_treasury_fee_fails() fail {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      outputs: [
        pool_output(750_400_000, open_pd()),
        position_output(position_name(pool_ref()), long_position(400000)),
      ],
    },
  )
}

test open_wrong_entry_price_fails() fail {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      outputs: [
        pool_output(750_400_000, open_pd()),
        position_output(position_name(pool_ref()), long_position(300000)),
        treasury_out(100_000, pool_ref()),
      ],
    },
  )
}

// ------------------------------- CLOSE / LIQUIDATE ----------------------------

fn settle_tx(
  pool_out: Int,
  outs: List<Output>,
  signers: List<VerificationKeyHash>,
) -> Transaction {
  settle_from(open_pd(), closed_pd(), pool_out, outs, signers)
}

fn settle_from(
  pd_in: PoolDatum,
  pd_out: PoolDatum,
  pool_out: Int,
  outs: List<Output>,
  signers: List<VerificationKeyHash>,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [pool_input(750_400_000, pd_in), position_input()],
    reference_inputs: [settings_input()],
    outputs: [pool_output(pool_out, pd_out), ..outs],
    mint: from_asset(own, position_name(opened_at_ref()), -1),
    extra_signatories: signers,
    validity_range: interval.between(t1, t1 + 30_000),
  }
}

test close_profit_ok() {
  run_pool(
    open_pd(),
    Close,
    p4400(),
    settle_tx(
      950_800_000,
      [owner_out(149_500_000), treasury_out(100_000, pos_ref())],
      [owner],
    ),
  )
}

test close_loss_ok() {
  run_pool(
    open_pd(),
    Close,
    p3600(),
    settle_tx(
      1_050_800_000,
      [owner_out(49_500_000), treasury_out(100_000, pos_ref())],
      [owner],
    ),
  )
}

test close_profit_capped_at_reserve() {
  run_pool(
    open_pd(),
    Close,
    p6400(),
    settle_tx(
      750_800_000,
      [owner_out(349_500_000), treasury_out(100_000, pos_ref())],
      [owner],
    ),
  )
}

test close_loss_beyond_margin_ok() {
  // gold halves: pnl −250 > margin 100, so the trader gets nothing and the pool
  // gets margin + reserve back (350); no fee is left to take
  run_pool(open_pd(), Close, p2000(), settle_tx(1_100_400_000, [], [owner]))
}

test close_rescales_exit_expo() {
  run_pool(
    open_pd(),
    Close,
    p4400_expo4(),
    settle_tx(
      950_800_000,
      [owner_out(149_500_000), treasury_out(100_000, pos_ref())],
      [owner],
    ),
  )
}

test close_stale_price_fails() fail {
  let tx = settle_tx(
    950_800_000,
    [owner_out(149_500_000), treasury_out(100_000, pos_ref())],
    [owner],
  )
  run_pool(
    open_pd(),
    Close,
    p4400(),
    Transaction {
      ..tx,
      validity_range: interval.between(t1 + 50_000, t1 + 70_000),
    },
  )
}

test close_by_non_owner_fails() fail {
  run_pool(
    open_pd(),
    Close,
    p4400(),
    settle_tx(
      950_800_000,
      [owner_out(149_500_000), treasury_out(100_000, pos_ref())],
      [],
    ),
  )
}

test close_pool_shortchanged_fails() fail {
  run_pool(
    open_pd(),
    Close,
    p4400(),
    settle_tx(
      949_800_000,
      [owner_out(150_500_000), treasury_out(100_000, pos_ref())],
      [owner],
    ),
  )
}

test close_untagged_payout_fails() fail {
  run_pool(
    open_pd(),
    Close,
    p4400(),
    settle_tx(
      950_800_000,
      [
        Output { ..owner_out(149_500_000), datum: NoDatum },
        treasury_out(100_000, pos_ref()),
      ],
      [owner],
    ),
  )
}

test close_two_positions_fails() fail {
  let tx = settle_tx(
    950_800_000,
    [owner_out(149_500_000), treasury_out(100_000, pos_ref())],
    [owner],
  )
  run_pool(
    open_pd(),
    Close,
    p4400(),
    Transaction {
      ..tx,
      inputs: [
        pool_input(750_400_000, open_pd()),
        position_input(),
        Input { ..position_input(), output_reference: ref(#"66", 0) },
      ],
    },
  )
}

test liquidate_ok() {
  // gold −15%: equity 25 ≤ maintenance 25. Close fee 0.5 to the pool, liquidator 5,
  // the owner gets 19.5 and the position's 2 ADA back
  run_pool(
    open_pd(),
    Liquidate,
    p3400(),
    settle_tx(1_075_900_000, [owner_back(19_500_000)], []),
  )
}

test liquidate_skipping_close_fee_fails() fail {
  // the v5 split: no close fee, so self-liquidating was cheaper than closing
  run_pool(
    open_pd(),
    Liquidate,
    p3400(),
    settle_tx(1_075_400_000, [owner_back(20_000_000)], []),
  )
}

test liquidate_keeping_position_ada_fails() fail {
  // the liquidator pockets the 2 ADA the owner locked in the position
  run_pool(
    open_pd(),
    Liquidate,
    p3400(),
    settle_tx(1_075_900_000, [owner_out(19_500_000)], []),
  )
}

test liquidate_healthy_fails() fail {
  run_pool(
    open_pd(),
    Liquidate,
    p3600(),
    settle_tx(1_050_000_000, [owner_out(45_000_000)], []),
  )
}

// ------------------------------- POSITION SPEND / MINT ------------------------

test position_spend_with_pool_ok() {
  pool.spend(
    seed_ref(),
    settings_policy,
    Signed(oracle_vk),
    stable_asset(),
    Some(Position(long_position(400000))),
    PositionSpend,
    pos_ref(),
    settle_tx(950_800_000, [], [owner]),
  )
}

test position_spend_without_pool_fails() fail {
  pool.spend(
    seed_ref(),
    settings_policy,
    Signed(oracle_vk),
    stable_asset(),
    Some(Position(long_position(400000))),
    PositionSpend,
    pos_ref(),
    Transaction { ..placeholder, inputs: [position_input()] },
  )
}

test pool_spent_as_position_fails() fail {
  pool.spend(
    seed_ref(),
    settings_policy,
    Signed(oracle_vk),
    stable_asset(),
    Some(Pool(base_pd())),
    PositionSpend,
    pool_ref(),
    Transaction {
      ..placeholder,
      inputs: [pool_input(1_000_000_000, base_pd())],
    },
  )
}

fn launch_tx(inputs: List<Input>) -> Transaction {
  Transaction {
    ..placeholder,
    inputs,
    reference_inputs: [settings_input()],
    outputs: [pool_output(1_000_000_000, base_pd())],
    mint: from_asset(own, pool_nft, 1)
      |> merge(from_asset(own, lp_token, 1_000_000_000))
      |> merge(from_asset(own, lp_reference, 1)),
  }
}

fn seed_input() -> Input {
  Input {
    output_reference: seed_ref(),
    output: Output {
      address: from_verification_key(owner),
      value: zero,
      datum: NoDatum,
      reference_script: None,
    },
  }
}

test launch_ok() {
  pool.mint(
    seed_ref(),
    settings_policy,
    stable_asset(),
    LaunchPool,
    own,
    launch_tx([seed_input()]),
  )
}

test lp_token_names_follow_cip68() {
  lp_token == #"0014df10504c50" && lp_reference == #"000643b0504c50"
}

test launch_without_lp_reference_fails() fail {
  let tx = launch_tx([seed_input()])
  pool.mint(
    seed_ref(),
    settings_policy,
    stable_asset(),
    LaunchPool,
    own,
    Transaction {
      ..tx,
      mint: from_asset(own, pool_nft, 1)
        |> merge(from_asset(own, lp_token, 1_000_000_000)),
    },
  )
}

test forged_position_holding_lp_reference_fails() fail {
  // the LP reference NFT sent to the script with a fake Position datum must
  // never pass as a position
  let forged = Input {
    output_reference: pos_ref(),
    output: position_output(lp_reference, long_position(400000)),
  }
  let tx = settle_tx(
    950_800_000,
    [owner_out(149_500_000), treasury_out(100_000, pos_ref())],
    [owner],
  )
  run_pool(
    open_pd(),
    Close,
    p4400(),
    Transaction {
      ..tx,
      inputs: [pool_input(750_400_000, open_pd()), forged],
      mint: from_asset(own, lp_reference, -1),
    },
  )
}

test launch_without_seed_fails() fail {
  pool.mint(
    seed_ref(),
    settings_policy,
    stable_asset(),
    LaunchPool,
    own,
    launch_tx([]),
  )
}

test pool_op_mint_without_pool_fails() fail {
  pool.mint(
    seed_ref(),
    settings_policy,
    stable_asset(),
    PoolOp,
    own,
    Transaction { ..placeholder, mint: from_asset(own, lp_token, 1) },
  )
}

// ------------------------------- ADMIN BOUNDS / OUTPUT HYGIENE ----------------

test open_fee_share_above_100pct_fails() fail {
  // a Settings change to a 200% protocol share would route pool funds to the treasury
  let cfg = PraetorConfig {
    ..config_with([gold_market()]),
    protocol_fee_share_bps: 20_000,
  }
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      reference_inputs: [settings_input_with(settings_policy, cfg)],
      outputs: [
        pool_output(749_500_000, open_pd()),
        position_output(position_name(pool_ref()), long_position(400000)),
        treasury_out(1_000_000, pool_ref()),
      ],
    },
  )
}

test open_market_without_maintenance_margin_fails() fail {
  let cfg = config_with([Market { ..gold_market(), maint_margin_bps: 0 }])
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      reference_inputs: [settings_input_with(settings_policy, cfg)],
      outputs: [
        pool_output(750_400_000, open_pd()),
        position_output(
          position_name(pool_ref()),
          PositionDatum { ..long_position(400000), maint_margin_bps: 0 },
        ),
        treasury_out(100_000, pool_ref()),
      ],
    },
  )
}

test deposit_pool_output_with_reference_script_fails() fail {
  let tx = deposit_tx(500_000_000, 1_500_000_000)
  expect [out] = tx.outputs
  run_pool(
    base_pd(),
    Deposit(500_000_000),
    None,
    Transaction {
      ..tx,
      outputs: [
        Output {
          ..out,
          reference_script: Some(
            #"0000000000000000000000000000000000000000000000000000000000",
          ),
        },
      ],
    },
  )
}

test deposit_strips_pool_lovelace_fails() fail {
  let tx = deposit_tx(500_000_000, 1_500_000_000)
  run_pool(
    base_pd(),
    Deposit(500_000_000),
    None,
    Transaction {
      ..tx,
      outputs: [
        Output {
          ..pool_output(
            1_500_000_000,
            PoolDatum { ..base_pd(), shares: 1_500_000_000 },
          ),
          value: from_lovelace(1_000_000)
            |> merge(stable(1_500_000_000))
            |> merge(from_asset(own, pool_nft, 1)),
        },
      ],
    },
  )
}

test open_position_with_reference_script_fails() fail {
  let pos = position_output(position_name(pool_ref()), long_position(400000))
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      outputs: [
        pool_output(750_400_000, open_pd()),
        Output {
          ..pos,
          reference_script: Some(
            #"0000000000000000000000000000000000000000000000000000000000",
          ),
        },
        treasury_out(100_000, pool_ref()),
      ],
    },
  )
}

// ------------------------------- BORROW FEE -----------------------------------

fn borrow_market(rate: Int) -> Market {
  Market { ..gold_market(), borrow_bps_per_day: rate }
}

fn open_tx_with(market: Market, ps: PositionDatum) -> Transaction {
  Transaction {
    ..open_tx(t0),
    reference_inputs: [
      settings_input_with(settings_policy, config_with([market])),
    ],
    outputs: [
      pool_output(750_400_000, open_pd()),
      position_output(position_name(pool_ref()), ps),
      treasury_out(100_000, pool_ref()),
    ],
  }
}

fn borrowing(rate: Int, opened_at: Int) -> PositionDatum {
  PositionDatum { ..long_position(400000), borrow_bps_per_day: rate, opened_at }
}

test open_snapshots_borrow_rate_and_time() {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    open_tx_with(borrow_market(100), borrowing(100, t0)),
  )
}

test open_with_later_opened_at_fails() fail {
  // opened_at after the lower bound would under-count the borrow fee
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    open_tx_with(borrow_market(100), borrowing(100, t0 + 30_000)),
  )
}

test open_without_borrow_snapshot_fails() fail {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    open_tx_with(borrow_market(100), borrowing(0, t0)),
  )
}

test open_borrow_rate_above_cap_fails() fail {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    open_tx_with(borrow_market(1_001), borrowing(1_001, t0)),
  )
}

fn settle_borrowing(
  ps: PositionDatum,
  pool_out: Int,
  outs: List<Output>,
  signers: List<VerificationKeyHash>,
) -> Transaction {
  Transaction {
    ..settle_tx(pool_out, outs, signers),
    inputs: [
      pool_input(750_400_000, open_pd()),
      Input {
        output_reference: pos_ref(),
        output: position_output(position_name(opened_at_ref()), ps),
      },
    ],
  }
}

test close_pays_borrow_fee_to_pool() {
  // 1%/day on 500 from t0 to the upper bound t1 + 30 s (3,630 s):
  // ceil(500e6 · 100 · 3,630,000 / 8.64e11) = 210,070 more to the pool
  run_pool(
    open_pd(),
    Close,
    p4400(),
    settle_borrowing(
      borrowing(100, t0),
      951_010_070,
      [owner_out(149_289_930), treasury_out(100_000, pos_ref())],
      [owner],
    ),
  )
}

test close_past_max_gain_pays_borrow_fee() {
  // gold +60%: pnl 300 is capped at the reserve (250) before the borrow fee
  // (210,070) comes off, so the pool still earns it
  run_pool(
    open_pd(),
    Close,
    p6400(),
    settle_borrowing(
      borrowing(100, t0),
      751_010_070,
      [owner_out(349_289_930), treasury_out(100_000, pos_ref())],
      [owner],
    ),
  )
}

test close_past_max_gain_skipping_borrow_fee_fails() fail {
  // v5: the max-gain clamp swallowed the borrow fee
  run_pool(
    open_pd(),
    Close,
    p6400(),
    settle_borrowing(
      borrowing(100, t0),
      750_800_000,
      [owner_out(349_500_000), treasury_out(100_000, pos_ref())],
      [owner],
    ),
  )
}

test close_skipping_borrow_fee_fails() fail {
  run_pool(
    open_pd(),
    Close,
    p4400(),
    settle_borrowing(
      borrowing(100, t0),
      950_800_000,
      [owner_out(149_500_000), treasury_out(100_000, pos_ref())],
      [owner],
    ),
  )
}

test liquidate_when_borrow_eats_margin() {
  // gold −10% (pnl −50) is healthy alone, but 6 days at 1%/day adds
  // ceil(500e6 · 100 · 518,430,000 / 8.64e11) = 30,001,737 of borrow fee:
  // equity 19,998,263 ≤ maintenance 25,000,000. Close fee 0.5 to the pool,
  // liquidator 5, trader the rest.
  run_pool(
    open_pd(),
    Liquidate,
    p3600(),
    settle_borrowing(
      borrowing(100, t1 - 6 * 86_400_000),
      1_080_901_737,
      [owner_back(14_498_263)],
      [],
    ),
  )
}

test liquidate_young_borrowing_position_fails() fail {
  // same price after 1 day: equity 45 > 25, not liquidatable
  run_pool(
    open_pd(),
    Liquidate,
    p3600(),
    settle_borrowing(
      borrowing(100, t1 - 86_400_000),
      1_055_400_000,
      [owner_out(40_000_000)],
      [],
    ),
  )
}

// ------------------------------- MARKET BOUNDS --------------------------------

test market_bounds_ok() {
  valid_market(gold_market())
}

test market_liquidatable_at_open_rejected() {
  // 20x with a 5% maintenance margin: a max-leverage position opens already liquidatable
  !valid_market(Market { ..gold_market(), max_leverage: 20 })
}

// ------------------------------- CLOSED EXCHANGE (spec §15) -------------------
// Gold at 10x: the band is 10%, max_oi 2,000 tUSD. Quotes carry the last close
// (stamped a day earlier) and `closed: True`.

fn closed_quote(mantissa: Int, t: Int, signature: ByteArray) -> Option<SignedPrice> {
  Some(
    SignedPrice {
      feed_id: gold,
      mantissa,
      expo: -2,
      timestamp_ms: t - 86_400_000,
      valid_until_ms: t + 120_000,
      closed: True,
      signature,
    },
  )
}

fn c4000() -> Option<SignedPrice> {
  closed_quote(
    400000,
    t0,
    #"d20b28d30cc23a769d117dd3e043ab9a8877af0342f5a56637de1169e6d238b62c6c3396ee2568df354a4ada207edc202de9c6c0e8a5a3cff0396c7df569150b",
  )
}

fn c4400() -> Option<SignedPrice> {
  closed_quote(
    440000,
    t1,
    #"f372eed4a2fb07696a1de1ca6655e4c627e18144aa7fa2591212c904d7acf256d23241e507ebe913ae1f6337677483e18159609d6b3d479ab5bf5db1101c540f",
  )
}

fn c3400() -> Option<SignedPrice> {
  closed_quote(
    340000,
    t1,
    #"72088c930ea9f708215fda2bb46aa5c8edb2fb9a425f6169e769bc909a2deaea00d46cf1e24d29b6c8226c9b4af184584fee82c26ce229cf41448890acecd800",
  )
}

// 100 x 5 long on an empty book: skew 0 -> 500 of 2,000, average 250, so the
// entry is the 4,000.00 close plus 1.25% = 4,050.00; the after-hours fee is
// 34 bps, 1.7 tUSD (0.34 to the treasury)
fn closed_open_tx(entry: Price, pool_out: Int, treasury: Int) -> Transaction {
  Transaction {
    ..open_tx(t0),
    outputs: [
      pool_output(pool_out, closed_open_pd()),
      position_output(
        position_name(pool_ref()),
        PositionDatum { ..long_position(400000), entry },
      ),
      treasury_out(treasury, pool_ref()),
    ],
  }
}

test closed_open_priced_by_skew_ok() {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    c4000(),
    closed_open_tx(Price(4_050_000_000, -6), 751_360_000, 340_000),
  )
}

test closed_open_at_the_close_fails() fail {
  // entering at the bare close would hand a weekend long the skew premium
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    c4000(),
    closed_open_tx(Price(400000, -2), 751_360_000, 340_000),
  )
}

test closed_open_single_fee_fails() fail {
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    c4000(),
    closed_open_tx(Price(4_050_000_000, -6), 750_400_000, 100_000),
  )
}

// 50 x 10: same notional, margin 50; passes live, refused closed (cap 5x)
fn ten_x_tx(entry: Price, pool_out: Int, treasury: Int) -> Transaction {
  Transaction {
    ..open_tx(t0),
    inputs: [pool_input(1_000_000_000, base_pd())],
    outputs: [
      pool_output(pool_out, open_pd()),
      position_output(
        position_name(pool_ref()),
        PositionDatum { ..long_position(400000), entry, margin: 50_000_000 },
      ),
      treasury_out(treasury, pool_ref()),
    ],
  }
}

test live_open_full_leverage_ok() {
  run_pool(
    base_pd(),
    open_action(50_000_000, 10),
    p4000(),
    ten_x_tx(Price(400000, -2), 750_400_000, 100_000),
  )
}

test closed_open_full_leverage_fails() fail {
  run_pool(
    base_pd(),
    open_action(50_000_000, 10),
    c4000(),
    ten_x_tx(Price(4_050_000_000, -6), 751_360_000, 340_000),
  )
}

// closing that after-hours long while still closed, at a 4,400.00 close:
// skew 500 -> 0 against an anchor of 0, average 250, so it sells at 4,455.00.
// pnl 56.875, fee 1.7, trader 155.175
test closed_close_priced_by_skew_ok() {
  run_pool(
    closed_open_pd(),
    Close,
    c4400(),
    settle_from(
      closed_open_pd(),
      closed_pd(),
      944_885_000,
      [owner_out(155_175_000), treasury_out(340_000, pos_ref())],
      [owner],
    ),
  )
}

// a long opened live left the anchor at 500. Closing it after hours takes the
// skew 500 -> 0, average -250 from the anchor: it sells at 4,345.00, paying
// for its own impact. pnl 43.125, fee 1.7, trader 141.425. The anchor stays.
fn live_opened_closed_pd() -> PoolDatum {
  PoolDatum { ..closed_pd(), oi: [OpenInterest(gold, 0, 0, 500_000_000)] }
}

test closed_close_of_a_live_open_pays_its_impact_ok() {
  run_pool(
    open_pd(),
    Close,
    c4400(),
    settle_from(
      open_pd(),
      live_opened_closed_pd(),
      958_635_000,
      [owner_out(141_425_000), treasury_out(340_000, pos_ref())],
      [owner],
    ),
  )
}

test closed_close_of_a_live_open_collecting_its_own_skew_fails() fail {
  // the audit's attack: open at the live close right before the exchange
  // shuts, close after hours and be paid the premium your own long created
  run_pool(
    open_pd(),
    Close,
    c4400(),
    settle_from(
      open_pd(),
      live_opened_closed_pd(),
      944_885_000,
      [owner_out(155_175_000), treasury_out(340_000, pos_ref())],
      [owner],
    ),
  )
}

test closed_close_resetting_the_anchor_fails() fail {
  // a close after hours may not move the anchor
  run_pool(
    open_pd(),
    Close,
    c4400(),
    settle_from(
      open_pd(),
      closed_pd(),
      958_635_000,
      [owner_out(141_425_000), treasury_out(340_000, pos_ref())],
      [owner],
    ),
  )
}

test live_open_without_re_anchoring_fails() fail {
  // a live open must set the anchor to the new skew
  run_pool(
    base_pd(),
    open_action(100_000_000, 5),
    p4000(),
    Transaction {
      ..open_tx(t0),
      outputs: [
        pool_output(750_400_000, closed_open_pd()),
        position_output(position_name(pool_ref()), long_position(400000)),
        treasury_out(100_000, pool_ref()),
      ],
    },
  )
}

test closed_close_at_the_bare_close_fails() fail {
  // the live-price payout (exit 4,400, single fee) is refused when closed
  run_pool(
    closed_open_pd(),
    Close,
    c4400(),
    settle_from(
      closed_open_pd(),
      closed_pd(),
      950_800_000,
      [owner_out(149_500_000), treasury_out(100_000, pos_ref())],
      [owner],
    ),
  )
}

test closed_liquidation_fails() fail {
  // the same liquidation that passes on a live 3,400 is refused on a closed one
  run_pool(
    open_pd(),
    Liquidate,
    c3400(),
    settle_tx(1_075_900_000, [owner_back(19_500_000)], []),
  )
}
