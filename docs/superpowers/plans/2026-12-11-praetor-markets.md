# Praetor Markets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Oracle-priced long/short markets on commodities and equity indices, margined in a stablecoin against an LP pool, on Cardano preprod.

**Architecture:** One Aiken multivalidator `praetor` (pool thread UTxO + per-position UTxOs, one mint policy for pool NFT / LP shares / position NFTs), reading risk params from a ContractsLibrary Settings UTxO and prices from an `oracle` module (Pyth Lazer or a signed fallback). MeshJS builders + CLI in `off-chain/`, Next.js dApp in `frontend/`.

**Tech Stack:** Aiken v1.1.24 (stdlib v4.0.0, `input-output-hk/contracts-library-aiken` v0.2.0, vendored `pyth-lazer-cardano` parser), MeshJS 2.0.1, `@contracts-library/meshjs@0.2.0`, Yaci DevKit, Next.js + `@meshsdk/react`, vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-praetor-design.md`

## Global Constraints
- Hackathon: `just build` and `just test` (incl. Yaci devnet e2e) must pass; validators on **preprod**; script addresses/policy ids in README; `just frontend` runs against preprod with an externally supplied Blockfrost key; `.env.example` present; pitch PDF in repo.
- Keep cardano-init golden rules: blueprint at `blueprint/plutus.json` is the only on→off-chain seam; root `.env` is the connection seam; each component Justfile keeps `build`/`test`/`clean`.
- Secrets only in `off-chain/.env.local` / `frontend/.env.local` (gitignored). Never commit keys.
- All amounts are integers in stablecoin base units (6 decimals). bps denominator = 10000.
- No admin path may move pool or position funds.
- Pyth preprod policy: `c7d51d897fdfceb7682f4a1a9ef428a027ec0582cadee158429f7e45`.
- Feeds (Lazer ids): GOLD index 3153, OIL index 3063, US500 3290, US100 3291 (24/7); COFFEE 3967, COCOA 3977, WHEAT 3979, CORN 3978, LIVECATTLE 3981 (exchange hours).

## Review Focus
1. Price with a different `expo` at close than at open → PnL must rescale, not mis-scale (test in Task 1).
2. Trader loses more than margin (price gaps through liquidation) → trader gets 0, pool keeps all of `m + r`, tx still valid (Task 1, Task 3).
3. Pool free balance smaller than required reserve → `Open` rejected (Task 3).
4. Stale price (older than `max_staleness_ms` vs validity lower bound) on close → rejected; the position stays open (Task 2, Task 3).
5. Two positions closed in one tx paying the same owner → rejected (v1 allows one position per tx) (Task 3).

---

### Task 1: On-chain types and settlement math

**Files:**
- Modify: `on-chain/aiken.toml` (add `input-output-hk/contracts-library-aiken` v0.2.0)
- Create: `on-chain/lib/praetor/types.ak`, `on-chain/lib/praetor/math.ak`
- Delete: `on-chain/validators/giftcard.ak` (+ `spec/giftcard.md`; add `spec/praetor.md` = link to design spec)

**Interfaces it produces:**
```aiken
pub type Side { Long  Short }
pub type Price { mantissa: Int, expo: Int }
pub type Market { feed_id: Int, max_leverage: Int, maint_margin_bps: Int, open_fee_bps: Int,
  close_fee_bps: Int, liq_fee_bps: Int, max_gain_bps: Int, max_oi: Int, max_staleness_ms: Int, enabled: Bool }
pub type PraetorConfig { stable_policy: PolicyId, stable_name: AssetName, treasury: Address,
  protocol_fee_share_bps: Int, min_margin: Int, markets: List<Market> }
pub type OpenInterest { feed_id: Int, long: Int, short: Int }
pub type PoolDatum { shares: Int, reserved: Int, oi: List<OpenInterest> }
pub type PositionDatum { owner: VerificationKeyHash, feed_id: Int, side: Side, entry: Price,
  notional: Int, margin: Int, reserve: Int, maint_margin_bps: Int, close_fee_bps: Int, liq_fee_bps: Int }
pub type PraetorDatum { Pool(PoolDatum)  Position(PositionDatum) }
pub type PoolAction { Deposit { amount: Int }  Withdraw { shares: Int }
  Open { feed_id: Int, side: Side, margin: Int, leverage: Int, owner: VerificationKeyHash }
  Close  Liquidate }
pub type MintAction { LaunchPool  PoolOp }

// math.ak
pub fn pnl(side: Side, notional: Int, entry: Price, exit: Price) -> Int
pub fn settle_close(margin: Int, reserve: Int, pnl: Int, fee: Int) -> (Int, Int, Int)  // (to_trader, fee_taken, to_pool)
pub fn is_liquidatable(margin: Int, pnl: Int, notional: Int, maint_bps: Int) -> Bool
pub fn settle_liquidation(margin: Int, reserve: Int, pnl: Int, liq_fee: Int) -> (Int, Int, Int) // (to_trader, to_liquidator, to_pool)
pub fn shares_for_deposit(amount: Int, shares: Int, nav: Int) -> Int
pub fn payout_for_shares(burn: Int, shares: Int, nav: Int) -> Int
pub fn bps(x: Int, b: Int) -> Int   // x * b / 10000, floor
```
Rules: `pnl` rescales both prices to the smaller expo, `pnl = ±notional*(exit-entry)/entry` (floor toward −∞ for the trader). `settle_close`: `gross = clamp(margin+pnl, 0, margin+reserve)`, `fee_taken = min(fee, gross)`, `to_trader = gross - fee_taken`, `to_pool = margin+reserve-gross`. `is_liquidatable`: `margin + pnl <= bps(notional, maint_bps)`. First deposit (`shares == 0`) → `amount`.

- [ ] **Step 1: Write tests in `math.ak`**: `pnl_long_up` (Long, notional 500_000_000, 500→550 expo −2 ⇒ 50_000_000); `pnl_short_up` (⇒ −50_000_000); `pnl_rescales_expo` (entry `{50000,-4}`, exit `{550,-2}` ⇒ 50_000_000); `close_capped_at_reserve` (m 100, r 250, pnl 1000, fee 1 ⇒ (349,1,0)); `close_wipeout` (pnl −500 ⇒ (0,0,350)); `liq_threshold` (m 100, notional 500, maint 500 bps: pnl −75 ⇒ True, −74 ⇒ False); `shares_first_deposit`, `shares_pro_rata` (amount 50, shares 100, nav 200 ⇒ 25), `payout_pro_rata`.
- [ ] **Step 2:** `cd on-chain && aiken check` → FAIL (undefined functions).
- [ ] **Step 3:** Implement types + math; delete giftcard files.
- [ ] **Step 4:** `aiken check` → all pass.
- [ ] **Step 5:** Commit `feat(on-chain): Praetor types and settlement math`.

### Task 2: Oracle module (Pyth Lazer + signed fallback)

**Files:**
- Create: `on-chain/lib/pyth/**` (vendored from `pyth-network/pyth-lazer-cardano` `lib/`, Apache-2.0 header kept, ported to stdlib v4 where needed), `on-chain/lib/praetor/oracle.ak`
- Create: `off-chain/scripts/sign-vector.mjs` (prints a deterministic Ed25519 test vector for the Aiken test)

**Interfaces it produces:**
```aiken
pub type OracleSource { PythLazer { pyth_id: PolicyId }  Signed { vk: VerificationKey } }
pub type SignedPrice { feed_id: Int, mantissa: Int, expo: Int, timestamp_ms: Int, signature: ByteArray }
// message signed = cbor.serialise((feed_id, mantissa, expo, timestamp_ms))
pub fn read_price(source: OracleSource, tx: Transaction, feed_id: Int, max_staleness_ms: Int,
  signed: Option<SignedPrice>) -> Price
```
Freshness: `now` = finite lower bound of `tx.validity_range` (fail if open); require `now - ts <= max_staleness_ms` and `ts <= now + 60_000`. Pyth path: `pyth.get_updates(pyth_id, tx)`, take the first update containing `feed_id` with `Some(Some(price))` and `Some(expo)`; `ts = timestamp_us / 1000`. Signed path: `verify_ed25519_signature(vk, msg, signature)`, `feed_id` must match.
`signed` comes from the redeemer of the spend action (Task 3 passes it through).

- [ ] **Step 1: Tests**: `signed_ok` (vector from `sign-vector.mjs`), `signed_wrong_feed` fail, `signed_bad_sig` fail, `signed_stale` fail (ts older than staleness), `signed_future` fail, `no_lower_bound` fail.
- [ ] **Step 2:** `aiken check -m oracle` → FAIL.
- [ ] **Step 3:** Vendor pyth lib, implement `read_price`.
- [ ] **Step 4:** `aiken check` → pass; `aiken build` compiles with pyth modules.
- [ ] **Step 5:** Commit `feat(on-chain): oracle module with Pyth Lazer and signed fallback`.

### Task 3: `praetor` multivalidator (pool + positions)

**Files:**
- Create: `on-chain/validators/praetor.ak`, `on-chain/lib/praetor/checks.ak` (helpers), tests in `on-chain/lib/praetor/praetor_test.ak`

**Interfaces:**
- Consumes: Task 1 types/math, Task 2 `read_price`, `contracts_library/settings/types.SettingsDatum`.
- Produces: validator `praetor(seed: OutputReference, settings_policy: PolicyId, oracle: OracleSource)` with `spend(datum: Option<PraetorDatum>, redeemer: SpendRedeemer, ...)` and `mint(MintAction, ...)`.
  `pub type SpendRedeemer { PoolSpend { action: PoolAction, price: Option<SignedPrice> }  PositionSpend }`.
  Token names: pool NFT `"POOL"`, LP share `"PLP"`, position NFT = `blake2b_224(cbor.serialise(pool_input_ref))`.

Rules (see spec §4.2 + §9):
- Settings: find reference input holding `(settings_policy, "settings")` NFT; `expect cfg: PraetorConfig = datum.current`.
- Pool continuing output: same address, keeps `POOL` NFT, inline `Pool(PoolDatum)`; stable delta must equal the action's net flow exactly.
- `Deposit`: mint `shares_for_deposit` PLP; `Withdraw`: burn shares, payout ≤ free balance.
- `Open`: market `enabled`; `1 <= leverage <= max_leverage`; `margin >= min_margin`; `notional = margin*leverage`; `reserve = bps(notional, max_gain_bps)` ≤ pool free; OI per side + notional ≤ `max_oi`; open fee `bps(notional, open_fee_bps)` paid by trader: treasury gets `bps(fee, protocol_fee_share_bps)`, pool the rest; mint exactly one position NFT; position output at own script address with `margin+reserve` stable + NFT + datum (entry = oracle price, snapshot fees); `reserved += reserve`; `owner` must sign.
- `Close`: exactly one position input (with NFT) and owner signature; `settle_close`; burn NFT; outputs to owner / treasury tagged with inline datum = position input `OutputReference`; `reserved -= reserve`; OI reduced.
- `Liquidate`: as Close without owner signature, requires `is_liquidatable`; liquidator output unrestricted beyond amount; owner output tagged.
- Position spend (`PositionSpend`): valid iff the pool NFT is spent in the same tx.
- Mint `LaunchPool`: spends `seed`, mints exactly `POOL` ×1 + initial PLP = initial deposit, pool datum `{shares, 0, []}`. `PoolOp`: valid iff pool NFT spent in same tx (pool spend enforces amounts).

- [ ] **Step 1: Tests (happy)**: `deposit_mints_pro_rata`, `withdraw_burns_and_pays`, `open_long_ok`, `close_profit_ok`, `close_loss_ok`, `liquidate_ok`, `launch_ok`.
- [ ] **Step 2: Tests (adversarial, `fail`)**: fake settings NFT; fake pool NFT; leverage > max; margin < min; reserve > free; OI cap; market disabled; stale price; wrong feed; close by non-owner; liquidate healthy; payout above `m+r`; reserve not returned to pool; withdraw reserved funds; two positions in one tx; owner payout missing tag (double satisfaction); position spent without pool; extra mint of POOL.
- [ ] **Step 3:** `aiken check` → FAIL.
- [ ] **Step 4:** Implement validator + helpers.
- [ ] **Step 5:** `aiken check` → pass; `just build` writes `blueprint/plutus.json` with `praetor.praetor.spend` / `.mint`.
- [ ] **Step 6:** Commit `feat(on-chain): praetor pool and position validator`.

### Task 4: Off-chain builders, oracle signer, CLI, devnet e2e

**Files:**
- Replace: `off-chain/src/contract.ts` → `off-chain/src/praetor.ts` (browser-safe), `off-chain/src/oracle.ts`, `off-chain/src/settings.ts`, `off-chain/src/cli.ts`, tests `off-chain/src/praetor.test.ts`, `off-chain/src/praetor.integration.test.ts`
- Modify: `off-chain/package.json` (+ `@contracts-library/meshjs@0.2.0`, `@pythnetwork/pyth-lazer-sdk`), `off-chain/Justfile` (recipes below), `off-chain/.env.example`, `devnet/integration.test.mjs` if it references giftcard.

**Interfaces it produces (TS):**
```ts
export type Market = { feedId: number; symbol: string; maxLeverage: number; maintMarginBps: number;
  openFeeBps: number; closeFeeBps: number; liqFeeBps: number; maxGainBps: number; maxOi: bigint;
  maxStalenessMs: number; enabled: boolean; hours: "24/7" | "exchange" };
export const DEFAULT_MARKETS: Market[];               // feeds from Global Constraints
export function praetorScripts(p: { seed: TxIn; settingsPolicy: string; oracle: OracleSource }): PraetorScripts;
export function launchSettingsTx(...) / launchPoolTx(...) / depositTx(...) / withdrawTx(...)
export function openTx(...) / closeTx(...) / liquidateTx(...)
export async function readPool(fetcher, scripts): Promise<PoolState>;
export async function listPositions(fetcher, scripts, owner?): Promise<PositionState[]>;
// oracle.ts (server only)
export async function fetchPrice(feedId: number): Promise<{ mantissa: bigint; expo: number; tsMs: number; source: "pyth" | "public" }>;
export function signPrice(skeyHex: string, p): SignedPrice;
export async function pythUpdate(feedIds: number[]): Promise<string>; // hex update for PythLazer path
```
Price source without `PYTH_LAZER_TOKEN`: Yahoo chart endpoint (`GC=F`, `CL=F`, `^GSPC`, `^NDX`, `KC=F`, `CC=F`, `ZW=F`, `ZC=F`, `LE=F`), labelled `source: "public"`.
Settings via `@contracts-library/meshjs` `settingsScript`/`launchParts` (`apply_delay` 600_000 ms on preprod).
Justfile recipes: `deploy` (settings + pool on preprod, writes `deployments/preprod.json`), `deposit amount`, `open feed side margin lev`, `close`, `liquidate`, `keeper` (scan + liquidate loop).

- [ ] **Step 1: Unit tests** (`praetor.test.ts`): datum encode/decode round-trip for `PoolDatum`/`PositionDatum`; `signPrice` matches the Aiken test vector; TS `pnl/settleClose` mirror equals Aiken expectations (same numbers as Task 1).
- [ ] **Step 2: Integration test** (devnet, self-skips without `INDEXER_URL`): launch settings (Signed oracle) → launch pool with 1_000 tUSD → open Long gold 100×5 → close at +10% ⇒ trader receives margin+50−fee → open Short → move price → liquidate ⇒ liquidator paid; pool NAV matches.
- [ ] **Step 3:** `npm test` → FAIL.
- [ ] **Step 4:** Implement builders, oracle, CLI; faucet mint for devnet tUSD (devnet-only policy in test helper).
- [ ] **Step 5:** `just test` from repo root → all green including devnet.
- [ ] **Step 6:** Commit `feat(off-chain): Praetor builders, oracle signer, CLI and devnet e2e`.

### Task 5: Preprod deployment

**Files:** `deployments/preprod.json`, `README.md` (addresses), `off-chain/scripts/deploy.ts`
- [ ] **Step 1:** Fund a throwaway preprod wallet (faucet) and get tUSDM (Moneta faucet); record policy in config (fallback: labelled tUSD policy).
- [ ] **Step 2:** `just -f off-chain/Justfile deploy` → Settings NFT, pool NFT on preprod; Smart Wallet treasury via `@contracts-library/meshjs` (cut-order fallback: plain address).
- [ ] **Step 3:** Run open/close/liquidate once on preprod via CLI; save tx hashes to README.
- [ ] **Step 4:** Commit `chore: preprod deployment`.

### Task 6: Frontend

**Files:** `frontend/` (Next.js app router), root `Justfile` recipe `frontend`, `frontend/.env.example` (`NEXT_PUBLIC_NETWORK=preprod`, `BLOCKFROST_PROJECT_ID`, `PYTH_LAZER_TOKEN`, `ORACLE_SIGNER_SKEY`)
- Pages: Markets (price, source label, market open/closed), Trade (side, margin, leverage, liq-price preview, submit via CIP-30), Positions (PnL, close), Pool (NAV, utilisation, deposit/withdraw), faucet links.
- API routes: `/api/price?feed=` (signed price or Pyth update), using `off-chain/src/oracle.ts`.
- [ ] **Step 1:** Smoke test: `npm run build` succeeds; `/api/price?feed=3153` returns a fresh signed price.
- [ ] **Step 2:** Manual e2e on preprod with Lace/Eternl: deposit, open, close.
- [ ] **Step 3:** Commit `feat(frontend): Praetor dApp`.

### Task 7: Submission polish
- README (overview, team, architecture, how to run, addresses, limits from spec §7), `docs/pitch.pdf`, optional Vercel deploy, optional GitHub Actions keeper.
- [ ] Final `just build && just test` green; record final commit SHA.
