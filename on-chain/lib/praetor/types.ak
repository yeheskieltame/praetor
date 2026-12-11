//// Praetor data types: protocol configuration (stored in a ContractsLibrary
//// Settings UTxO), pool and position datums, and redeemers.

use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}

pub type Side {
  Long
  Short
}

/// An oracle price: `mantissa * 10^expo`.
pub type Price {
  mantissa: Int,
  expo: Int,
}

/// Risk parameters of one market (one oracle feed).
pub type Market {
  feed_id: Int,
  max_leverage: Int,
  maint_margin_bps: Int,
  open_fee_bps: Int,
  close_fee_bps: Int,
  liq_fee_bps: Int,
  max_gain_bps: Int,
  max_oi: Int,
  max_staleness_ms: Int,
  enabled: Bool,
}

/// A native asset class (policy + name).
pub type Asset {
  policy: PolicyId,
  name: AssetName,
}

/// The `current` value of the Praetor Settings UTxO. The stablecoin is not
/// here: it is a validator parameter, so no Settings change can redirect it.
pub type PraetorConfig {
  treasury: Address,
  protocol_fee_share_bps: Int,
  min_margin: Int,
  markets: List<Market>,
}

pub type OpenInterest {
  feed_id: Int,
  long: Int,
  short: Int,
}

pub type PoolDatum {
  shares: Int,
  reserved: Int,
  oi: List<OpenInterest>,
}

/// A trader's position. Fee and margin parameters are snapshotted at open so
/// later Settings changes cannot affect an existing position.
pub type PositionDatum {
  owner: VerificationKeyHash,
  feed_id: Int,
  side: Side,
  entry: Price,
  notional: Int,
  margin: Int,
  reserve: Int,
  maint_margin_bps: Int,
  close_fee_bps: Int,
  liq_fee_bps: Int,
  max_staleness_ms: Int,
}

pub type PraetorDatum {
  Pool(PoolDatum)
  Position(PositionDatum)
}

pub type PoolAction {
  Deposit { amount: Int }
  Withdraw { shares: Int }
  Open {
    feed_id: Int,
    side: Side,
    margin: Int,
    leverage: Int,
    owner: VerificationKeyHash,
  }
  Close
  Liquidate
}

pub type MintAction {
  LaunchPool
  PoolOp
}
