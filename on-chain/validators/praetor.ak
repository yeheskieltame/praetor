//// Praetor: oracle-priced long/short markets against a stablecoin LP pool.
//// The rules live in `praetor/pool`; see docs/superpowers/specs for the design.

use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use praetor/oracle.{OracleSource}
use praetor/pool.{SpendRedeemer}
use praetor/types.{Asset, MintAction, PraetorDatum}

/// - `seed`: UTxO spent to launch the pool (makes the POOL NFT one-shot).
/// - `settings_policy`: policy of the ContractsLibrary Settings NFT holding
///   the `PraetorConfig`.
/// - `oracle`: Pyth Lazer state policy, or the fallback signer key.
/// - `stable`: the margin and liquidity asset; fixed for the life of the pool.
validator praetor(
  seed: OutputReference,
  settings_policy: PolicyId,
  oracle: OracleSource,
  stable: Asset,
) {
  spend(
    datum: Option<PraetorDatum>,
    redeemer: SpendRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    pool.spend(seed, settings_policy, oracle, stable, datum, redeemer, own_ref, tx)
  }

  mint(redeemer: MintAction, policy_id: PolicyId, tx: Transaction) {
    pool.mint(seed, settings_policy, stable, redeemer, policy_id, tx)
  }

  else(_) {
    fail
  }
}
