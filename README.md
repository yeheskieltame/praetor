<p><img src="assets/praetor-mark.png" width="72" alt="Praetor"></p>

# Praetor

**Oracle-priced long/short markets for coffee, wheat, cocoa, cattle, gold, oil and stock indices, margined in a stablecoin and settled on Cardano.**

Built for the Cardano DevX Hackathon 2026 with [`cardano-init`](https://github.com/input-output-hk/cardano-init) (Aiken + MeshJS + Yaci DevKit) and IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library).

## What is Praetor

Praetor lets anyone take a long or short position on the price of real-world goods (coffee, wheat, cocoa, cattle, gold, oil), US stock indices and BTC/ADA, using a stablecoin and without ever holding the goods. Prices come from an oracle; every trade is settled on Cardano against a shared liquidity pool, so there is no order book and no counterparty to find.

It is built for two kinds of people: **businesses that want to hedge** what they buy (a café going long coffee, a bakery going long wheat) and **traders** who want exposure to markets that do not exist on Cardano today.

## Three roles

| Role | What they do | What they earn | Where |
|---|---|---|---|
| **Trader / hedger** | Opens a long or short with tUSD margin and up to the market's leverage cap | Price gains, capped at the reserve locked for the trade | **Trade** page |
| **Liquidity provider** | Deposits tUSD into the pool and gets PLP | Trading fees and traders' losses; pays traders' gains | **Dashboard** → Liquidity |
| **Liquidator** | Closes trades whose equity fell to their maintenance margin | The market's liquidation fee | **Liquidate** page, the keeper bot `just -f off-chain/Justfile keeper`, or an always-on AI agent through the [liquidator MCP server](mcp/README.md) |

## Why commodities

- Cardano has **no synthetic or derivative exposure to commodities or equities**: Indigo lists only iUSD/iBTC/iETH/iSOL, and the September 2026 Cardano DeFi ecosystem audit records one perpetuals venue, no options, and "hedging inventory on Cardano" as not possible (gap 2.14).
- Elsewhere this is where crypto volume went in the bear market: stocks and commodities are ~69% of Hyperliquid's non-BTC/ETH volume (Delphi, Nov 2026); Ostium traded $843M of oil in two weeks.
- Food costs bite in Southeast Asia (Indonesia food inflation 5.61% y/y, Oct 2026), and small food businesses have no access to futures. A bakery can go **long wheat** so that when wheat rises, the gain offsets what it pays its miller.

## How it works

```
 LP ──deposit tUSD──▶ ┌──────────────┐ ──reserve──▶ ┌─────────────────────┐ ◀── trader margin
                      │  POOL UTxO   │              │  POSITION UTxO      │
 LP ◀──withdraw────── │  (POOL NFT)  │ ◀──settle─── │ margin + reserve    │ ──payout──▶ trader
                      └──────────────┘              │ + position NFT      │
        reads (reference input)                     └─────────────────────┘
   ContractsLibrary Settings UTxO: markets, leverage caps, fees (changes are delayed)
   Oracle: Pyth Lazer (verified on-chain) or the fallback signer key
```

- **The pool is every trader's counterparty** (the Ostium/GMX model): no order book and no DEX needed. LPs earn fees and traders' losses, and pay traders' gains.
- **Every position is its own UTxO** holding the trader's margin plus the pool's *reserve* for the maximum gain (`max_gain_bps` of notional). A winning trader is always paid in full, from funds already locked when the position opened.
- **Positions pay a borrow fee to the pool** (`borrow_bps_per_day` of notional, accrued from the open's validity lower bound to the close's upper bound), so liquidity reserved for a trade is paid for for as long as it is held. A position held long enough is liquidated even at a flat price.
- **Settlement is exact integer math** shared by the validator (`on-chain/lib/praetor/math.ak`) and a TypeScript mirror (`off-chain/src/math.ts`) tested against the same numbers.
- **Risk parameters live in a ContractsLibrary Settings UTxO.** A change is proposed, waits `apply_delay`, then is applied, so traders and LPs always get notice. Each position snapshots its fees, maintenance margin and staleness limit at open, so a later Settings change can never liquidate an existing position.
- **Anyone can liquidate** a position whose equity is at or below its maintenance margin, and earns the liquidation fee (`just -f off-chain/Justfile keeper`).

### Validator rules (`on-chain/validators/praetor.ak` → `on-chain/lib/praetor/pool.ak`)

| Action | Enforced on-chain |
|---|---|
| Deposit / Withdraw | Pro-rata LP shares on pool value (free + reserved); only free liquidity can leave |
| Open | Market enabled; 1 ≤ leverage ≤ cap; margin ≥ minimum; reserve ≤ free liquidity; per-side open-interest cap; owner signs; fresh authenticated price; exact position output (value + datum + NFT); protocol fee to treasury; snapshots fees, borrow rate and `opened_at` (= validity lower bound) |
| Close | Owner signs; `pnl` is net of the borrow fee; pays `clamp(margin + pnl, 0, margin + reserve) − fee`; remainder back to the pool; NFT burned |
| Liquidate | Anyone; only when `margin + pnl ≤ notional × maint` (pnl net of the borrow fee); liquidator gets the fee, owner the residual equity |
| Position spend | Only together with the pool UTxO, which runs all the rules above |

Payouts carry the spent UTxO's `OutputReference` as inline datum (double-satisfaction guard). Pool and position outputs must hold exactly the expected non-ADA value (no token dust), carry no reference script, and the pool keeps at least its lovelace.

**Prices.** Both validity bounds must be finite, the window may not exceed the market's staleness limit, and the price must still be fresh at the window's *upper* bound — the latest moment the transaction can land — so a submitter cannot backdate the lower bound to settle at an old price. Signed prices commit to the pool input being spent, so each signature is single-use.

**Admin limits.** The stablecoin is a validator parameter (not a Settings field), and Settings values are bounded on-chain (protocol fee share 0–100%, fees 0–10%, maintenance margin > 0, leverage 1–100, staleness ≤ 30 min, borrow fee ≤ 10% a day). The admin can tune markets but has no path to pool or trader funds.

### ContractsLibrary usage

- **Settings** (unchanged reference validator via `@contracts-library/meshjs` `settingsScript`/`launchParts`): holds the `PraetorConfig` (stablecoin, treasury, fee share, minimum margin, per-market limits). Praetor reads it as a reference input authenticated by the Settings NFT and decodes `current` (`contracts_library/settings/types.SettingsDatum` from `contracts-library-aiken` v0.2.0).
- **Smart Wallet — evaluated, deliberately not used for fees.** Its spec (§5.2) makes any NFT-less output at the wallet's address unspendable forever, so sending per-trade fees there would lock them. Fees go to a key address; sweeping them into a Smart Wallet through `Deposit` is on the roadmap.

### Tokens (CIP-68)

tUSD and the LP share token (PLP, "Praetor LP") are CIP-68 fungible tokens (label 333). Each has a reference NFT (label 100) whose datum carries name, ticker, 6 decimals and logo, locked at the unspendable reference address, so wallets such as Lace show `tUSD` / `PLP` with proper decimals and icons. The PLP reference NFT is minted once by `LaunchPool`, and the validator refuses it as a position input.

### Oracle

`on-chain/lib/praetor/oracle.ak` reads a price from one of two sources, chosen as a validator parameter:
- **Pyth Lazer** (preprod policy `c7d51d89…7e45`): the update is verified by Pyth's own withdraw script in the same transaction; Praetor checks feed id and freshness. Parser vendored from `pyth-lazer-cardano` (Apache-2.0, see `on-chain/lib/pyth_lazer/NOTICE`).
- **Signed fallback** (used by this deployment until a Pyth Lazer access key is granted): one Ed25519 key signs `"PRAETOR2" ‖ feed ‖ price ‖ expo ‖ source time ‖ pool input`. It always signs the source's own timestamp, never the signing time. Bitcoin, Cardano and gold (via PAXG, a token backed by one troy ounce) come from real-time public trades and are live around the clock; S&P 500 and Nasdaq 100 are real-time during US market hours (2 min age limit). Oil and food only exist as delayed public futures data (CME ~10 min, ICE ~20 min), so on **testnet** they are signed up to 25 min old, their markets allow 30 min staleness, and the app labels them **"Delayed data"**. A trader with live data could exploit that delay, which is acceptable with test tokens and is exactly what Pyth Lazer removes. This is a trusted key and is disclosed as such in the app.

## Markets

| Market | Pyth Lazer feed | Hours | Max leverage |
|---|---|---|---|
| Coffee, Wheat, Cocoa, Live cattle | 3967, 3979, 3977, 3981 | Exchange hours | 5× |
| Gold | 3153 | 24/7 (PAXG under the fallback oracle) | 10× |
| Crude oil | 3063 | Exchange hours | 10× |
| S&P 500, Nasdaq 100 | 3290, 3291 | Exchange hours | 10× |
| Bitcoin, Cardano | 1, 16 | 24/7 | 5× |

## Run it

Requirements: `just`, Aiken v1.1.24 (via `aikup`; make sure `~/.aiken/bin` is on your `PATH`), Node 22+, Yaci DevKit (`cardano-init doctor` lists anything missing).

```bash
just build              # validators → blueprint/plutus.json → off-chain library
just test               # Aiken unit + adversarial tests, off-chain tests, Yaci devnet end-to-end
just frontend           # dApp on http://localhost:3000 against preprod (needs frontend/.env.local)
```

`just test` runs 109 Aiken checks (55 of them must-fail: forged Settings, backdated validity, replayed prices, admin fee abuse, double satisfaction, an `opened_at` later than the window, skipping the borrow fee, …), the off-chain and MCP unit tests, and the full lifecycle on a throwaway Yaci devnet: deploy (test stablecoin, Settings, reference script, pool) → open long → close at +10% → open short → liquidate at +15%, asserting pool balances to the unit including the borrow fee.

### Try it on preprod

1. Install Lace or Eternl, switch it to **preprod**, get test ADA from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).
2. Open the dApp, connect, press **Get 1,000 test tUSD**.
3. **Trade**: pick a market, go long or short. The ticket shows size, liquidation price, max payout, opening and borrow fees.
4. **Dashboard**: your portfolio, open trades (PnL net of the borrow fee, distance to liquidation, close), liquidity (deposit / withdraw tUSD as an LP), the market and your activity.
5. **Liquidate**: every open trade by risk, with the fee you would earn; liquidate the ones that qualify.

### Deploy your own

```bash
cp off-chain/.env.example off-chain/.env.local     # DEMETER_API_KEY (or BLOCKFROST_PROJECT_ID), MNEMONIC, ORACLE_SIGNER_SEED
just -f off-chain/Justfile deploy                  # writes deployments/preprod.json
just -f off-chain/Justfile open 1 long 100 3        # CLI trading, see off-chain/Justfile
```

Chain access runs on a [Demeter](https://demeter.run) Blockfrost port (`DEMETER_API_KEY`); a plain Blockfrost project id works too. Both the CLI and the dApp server prefer Demeter when its key is set.

## Preprod deployment

See [`deployments/preprod.json`](deployments/preprod.json) (v5: borrow fee, testnet staleness for delayed feeds). Superseded deployments are kept as `preprod-v1…v4-superseded.json`; tUSD keeps the same policy across them.

| Item | Value |
|---|---|
| Praetor script address (pool + positions) | `addr_test1wr6etluc9kqtx58njuw97ueajqjvmy9vej9xwexffnxpgtst0dvau` |
| Praetor script hash / policy id (POOL, PLP, position NFTs) | `f595ff982d80b350f3971c5f733d9024cd90accc8a6764c94ccc142e` |
| ContractsLibrary Settings policy id | `843f82d4ddbd7ffc4cb42a1c694fde1818db1e38a85b8e77e847e3c2` (address `addr_test1wzzrlqk5mk7hllzvks4pc620mcvp3kc78z59hrnhapr78ssxxzu0p`) |
| Test stablecoin tUSD policy id (validator parameter) | `058e02866a870b5be60b6f867a2dddd5f675f0154913f92f36d0a045` |
| Reference script UTxO (at an unspendable native-script address) | `98465b75fd96be5963573b53fb174e6701e4d05b2d8b1fac8b63a6c21fc889ff#0` |
| Oracle | signed fallback, key `07e092ee86aa65953b0b5f6fb572982e0750e5e17d90c7792073de6afc1d318b` |

## Business model

- **Revenue:** open and close fees (0.10–0.15% of notional), a borrow fee on open positions (0.05–0.08% of notional a day, all to LPs) and liquidation fees (to liquidators); 20% of open/close fees to the protocol treasury, 80% to LPs.
- **LPs:** earn fees plus net trader losses on stablecoins that earn nothing on Cardano today (audit gap 2.12).
- **Users:** Cardano holders seeking non-crypto exposure in a bear market; SEA food businesses hedging input costs.
- **Path to mainnet:** Pyth Lazer oracle (key requested via the Intersect offer), real USDCx/USDM, an audit, a batcher for pool concurrency, and fee sweeps into a ContractsLibrary Smart Wallet. See [`docs/pitch.pdf`](docs/pitch.pdf).

## Known limits

- One pool UTxO → one pool transaction per block. Fine for a testnet demo; mainnet needs a batcher.
- LP share value is book value (free + reserved) and ignores unrealised PnL; withdrawal timing can be gamed. v2 marks to market.
- The fallback oracle is a single trusted key; Pyth Lazer removes that trust. Until then oil and food quote delayed (10–20 min) data on testnet (labelled in the app), which a trader with live data could exploit.
- The borrow fee is a flat per-market rate; mainnet would make it depend on utilisation, as GMX does.
- A trader holds a short free option between quoting and inclusion (at most the 300 s staleness window); Pyth Lazer's sub-second updates and a batcher shrink it.
- The admin and faucet keys are one testnet key; mainnet separates them (Settings authority as a multisig).

## Repository

```
on-chain/    Aiken: praetor validator, settlement math, oracle, vendored Pyth parser, tests
off-chain/   MeshJS: builders, datum codecs, oracle signer, CLI, devnet e2e test
frontend/    Next.js dApp (server-built transactions, CIP-30 signing)
mcp/         MCP server: lets an AI agent liquidate, signing with its owner's wallet
devnet/      Yaci DevKit throwaway chain for integration tests
docs/        design spec, implementation plan, pitch
deployments/ deployed addresses per network
```

## Team

Team **Praetor**: [@yeheskieltame](https://github.com/yeheskieltame).
