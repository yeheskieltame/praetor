# Praetor

**Oracle-priced long/short markets for coffee, wheat, cocoa, cattle, gold, oil and stock indices, margined in a stablecoin and settled on Cardano.**

Built for the Cardano DevX Hackathon 2026 with [`cardano-init`](https://github.com/input-output-hk/cardano-init) (Aiken + MeshJS + Yaci DevKit) and IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library).

## Why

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
- **Settlement is exact integer math** shared by the validator (`on-chain/lib/praetor/math.ak`) and a TypeScript mirror (`off-chain/src/math.ts`) tested against the same numbers.
- **Risk parameters live in a ContractsLibrary Settings UTxO.** A change is proposed, waits `apply_delay`, then is applied, so traders and LPs always get notice. Each position snapshots its fees, maintenance margin and staleness limit at open, so a later Settings change can never liquidate an existing position.
- **Anyone can liquidate** a position whose equity is at or below its maintenance margin, and earns the liquidation fee (`just -f off-chain/Justfile keeper`).

### Validator rules (`on-chain/validators/praetor.ak` → `on-chain/lib/praetor/pool.ak`)

| Action | Enforced on-chain |
|---|---|
| Deposit / Withdraw | Pro-rata LP shares on pool value (free + reserved); only free liquidity can leave |
| Open | Market enabled; 1 ≤ leverage ≤ cap; margin ≥ minimum; reserve ≤ free liquidity; per-side open-interest cap; owner signs; fresh authenticated price; exact position output (value + datum + NFT); protocol fee to treasury |
| Close | Owner signs; pays `clamp(margin + pnl, 0, margin + reserve) − fee`; remainder back to the pool; NFT burned |
| Liquidate | Anyone; only when `margin + pnl ≤ notional × maint`; owner gets residual equity |
| Position spend | Only together with the pool UTxO, which runs all the rules above |

Payouts carry the spent UTxO's `OutputReference` as inline datum (double-satisfaction guard); pool and position outputs must hold exactly the expected non-ADA value (no token dust); prices must be newer than the market's staleness limit at the transaction's validity lower bound.

### ContractsLibrary usage

- **Settings** (unchanged reference validator via `@contracts-library/meshjs` `settingsScript`/`launchParts`): holds the `PraetorConfig` (stablecoin, treasury, fee share, minimum margin, per-market limits). Praetor reads it as a reference input authenticated by the Settings NFT and decodes `current` (`contracts_library/settings/types.SettingsDatum` from `contracts-library-aiken` v0.2.0).
- **Smart Wallet — evaluated, deliberately not used for fees.** Its spec (§5.2) makes any NFT-less output at the wallet's address unspendable forever, so sending per-trade fees there would lock them. Fees go to a key address; sweeping them into a Smart Wallet through `Deposit` is on the roadmap.

### Oracle

`on-chain/lib/praetor/oracle.ak` reads a price from one of two sources, chosen as a validator parameter:
- **Pyth Lazer** (preprod policy `c7d51d89…7e45`): the update is verified by Pyth's own withdraw script in the same transaction; Praetor checks feed id and freshness. Parser vendored from `pyth-lazer-cardano` (Apache-2.0, see `on-chain/lib/pyth_lazer/NOTICE`).
- **Signed fallback** (used by this deployment until a Pyth Lazer access key is granted): one Ed25519 key signs `"PRAETOR1" ‖ feed ‖ price ‖ expo ‖ time`. The signer uses public market data, which is ~10 min delayed for futures, so it stamps the signing time and **refuses to sign when the source is older than 30 minutes** (market closed). This is a trusted key and is disclosed as such in the app.

## Markets

| Market | Pyth Lazer feed | Hours | Max leverage |
|---|---|---|---|
| Coffee, Wheat, Cocoa, Live cattle | 3967, 3979, 3977, 3981 | Exchange hours | 5× |
| Gold, Crude oil | 3153, 3063 | Exchange hours | 10× |
| S&P 500, Nasdaq 100 | 3290, 3291 | Exchange hours | 10× |
| Bitcoin, Cardano | 1, 16 | 24/7 | 5× |

## Run it

Requirements: `just`, Aiken v1.1.24, Node 22+, Yaci DevKit (`cardano-init doctor` lists anything missing).

```bash
just build              # validators → blueprint/plutus.json → off-chain library
just test               # Aiken unit + adversarial tests, off-chain tests, Yaci devnet end-to-end
just frontend           # dApp on http://localhost:3000 against preprod (needs frontend/.env.local)
```

`just test` runs the full lifecycle on a throwaway Yaci devnet: deploy (test stablecoin, Settings, reference script, pool) → open long → close at +10% → open short → liquidate at +15%, asserting pool balances to the unit.

### Try it on preprod

1. Install Lace or Eternl, switch it to **preprod**, get test ADA from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).
2. Open the dApp, connect, press **Get 1,000 test tUSD**.
3. Pick a market, go long or short, close it later; or deposit tUSD into the pool as an LP.

### Deploy your own

```bash
cp off-chain/.env.example off-chain/.env.local     # BLOCKFROST_PROJECT_ID, MNEMONIC, ORACLE_SIGNER_SEED
just -f off-chain/Justfile deploy                  # writes deployments/preprod.json
just -f off-chain/Justfile open 1 long 100 3        # CLI trading, see off-chain/Justfile
```

## Preprod deployment

See [`deployments/preprod.json`](deployments/preprod.json). First trades on preprod: open long BTC `de0909155190eae4511e2a16a1c8e34daba418b201f4c6fa46dd06410205bd35`, close `7f9a60a75c49a9397c532319b0dafda21957c4164a75a25d4b97ff97e5dc5f53`.

| Item | Value |
|---|---|
| Praetor script address (pool + positions) | `addr_test1wpzy0lhty60cqeskv2hgcmz64ffn3tlvtfdjd7jhj9mzv3g0tr4rf` |
| Praetor script hash / policy id (POOL, PLP, position NFTs) | `4447feeb269f80661662ae8c6c5aaa5338afec5a5b26fa5791762645` |
| ContractsLibrary Settings policy id | `d122caa5655580d7d423353752031438d32b4b09c3929996e38a45e7` (address `addr_test1wrgj9j49v42cp475yv6nw5srzsudx26tp8pe9xvkuw9ytecvl4k2l`) |
| Test stablecoin tUSD policy id | `058e02866a870b5be60b6f867a2dddd5f675f0154913f92f36d0a045` |
| Reference script UTxO (locked forever) | `cd7c959a11ecab07580dd5de80679d1f7474a601a031f97e35a23f559abdb1ab#0` |
| Oracle | signed fallback, key `07e092ee86aa65953b0b5f6fb572982e0750e5e17d90c7792073de6afc1d318b` |

## Business model

- **Revenue:** open and close fees (0.10–0.15% of notional) and liquidation fees; 20% to the protocol treasury, 80% to LPs.
- **LPs:** earn fees plus net trader losses on stablecoins that earn nothing on Cardano today (audit gap 2.12).
- **Users:** Cardano holders seeking non-crypto exposure in a bear market; SEA food businesses hedging input costs.
- **Path to mainnet:** Pyth Lazer oracle (key requested via the Intersect offer), real USDCx/USDM, an audit, a batcher for pool concurrency, and fee sweeps into a ContractsLibrary Smart Wallet. See [`docs/pitch.pdf`](docs/pitch.pdf).

## Known limits

- One pool UTxO → one pool transaction per block. Fine for a testnet demo; mainnet needs a batcher.
- LP share value is book value (free + reserved) and ignores unrealised PnL; withdrawal timing can be gamed. v2 marks to market.
- The fallback oracle is a single trusted key; Pyth Lazer removes that trust.
- Commodity and index markets close outside exchange hours (opens, closes and liquidations wait for the next fresh price).

## Repository

```
on-chain/    Aiken: praetor validator, settlement math, oracle, vendored Pyth parser, tests
off-chain/   MeshJS: builders, datum codecs, oracle signer, CLI, devnet e2e test
frontend/    Next.js dApp (server-built transactions, CIP-30 signing)
devnet/      Yaci DevKit throwaway chain for integration tests
docs/        design spec, implementation plan, pitch
deployments/ deployed addresses per network
```

## Team

Team **Praetor**: [@yeheskieltame](https://github.com/yeheskieltame).
