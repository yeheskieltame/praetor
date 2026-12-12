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
      signature,
    },
  )
}

fn p4000() -> Option<SignedPrice> {
  signed(
    400000,
    t0,
    #"92bdad7866be07432cf08cc5aa0921f9ef0e5ee5bfeadd54afd98a337f406927a1037d4b536734eb518aceb6a7d3c9fca22970ab4f1b54d609d4b0bfb4c0a601",
  )
}

fn p4400() -> Option<SignedPrice> {
  signed(
    440000,
    t1,
    #"cdeb99c7a3f9d0f6ed60d3aec037346ff3cd92111401f5be23fd6822ad18a8e448f28b4ac92f346f1ededd5050c48eb61a83dca829277574e100508262474d0e",
  )
}

fn p3400() -> Option<SignedPrice> {
  signed(
    340000,
    t1,
    #"094b632cfa22c6bad2307cd130655165b06d73b157a0c34a990dee5eec9a5a212314cdd93e3b85fcce5d8ca80b641088a53789594138c7241096f727e0486000",
  )
}

fn p3600() -> Option<SignedPrice> {
  signed(
    360000,
    t1,
    #"9357113be8d9740906ee5647fd09f88640d651e57fd332108839eb9907ffab3e809aff132774a3a2104b03edf3f2d0c11a65abd1d4e229edf2d14c0855cff301",
  )
}

fn p6400() -> Option<SignedPrice> {
  signed(
    640000,
    t1,
    #"20b4f85fc7a020fe8280f35c44cd563e1b9211ccfe9293e71e205c3ab899fd2f01eb2fdca3db51a921857e4e73290635ac4e048e649e12ed803103e7b436ef09",
  )
}

fn p2000() -> Option<SignedPrice> {
  signed(
    200000,
    t1,
    #"11131176f652a33521149e6b30acbee633a9de0e10ba5bd27c965ddf606d394a68b0229e319f54b251364b78b1006f9bc9662def34d62808c50f4e7ac8c00b00",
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
      signature: #"47ed86844e260d39ccc3dfc190534ac557b4962bd71566c3b4cbad787a382f0a036999356e2c779cad90fe91f046ea9c2c1a338f6b71ae6646945131454e3209",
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

fn open_pd() -> PoolDatum {
  PoolDatum {
    shares: 1_000_000_000,
    reserved: 250_000_000,
    oi: [OpenInterest(gold, 500_000_000, 0)],
  }
}

fn closed_pd() -> PoolDatum {
  PoolDatum {
    shares: 1_000_000_000,
    reserved: 0,
    oi: [OpenInterest(gold, 0, 0)],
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
  let pd = PoolDatum { ..base_pd(), oi: [OpenInterest(gold, 1_800_000_000, 0)] }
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
          PoolDatum { ..open_pd(), oi: [OpenInterest(gold, 2_300_000_000, 0)] },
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
  Transaction {
    ..placeholder,
    inputs: [pool_input(750_400_000, open_pd()), position_input()],
    reference_inputs: [settings_input()],
    outputs: [pool_output(pool_out, closed_pd()), ..outs],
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
