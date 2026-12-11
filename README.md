<p><img src="assets/praetor-mark.png" width="72" alt="Praetor"></p>

# Praetor

**Go long or short on coffee, cocoa, wheat, gold, oil and the S&P 500 — with a stablecoin, on Cardano.**

Praetor is an oracle-priced market for real-world prices. You never hold the goods: you take a position on where the price goes, margined in a stablecoin and settled by a Cardano smart contract against a shared liquidity pool. No order book, no counterparty to find.

Built for the Cardano DevX Hackathon 2026 with [`cardano-init`](https://github.com/input-output-hk/cardano-init) (Aiken + MeshJS + Yaci DevKit) and IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library). Live on **preprod**.

[Try it](#try-it-on-preprod) · [How it works](#how-it-works) · [Fees and revenue](#fees-and-revenue) · [Run it locally](#run-it-locally)

---

## Why

- **Cardano has no exposure to anything but crypto.** Indigo lists only iUSD/iBTC/iETH/iSOL, and the September 2026 Cardano DeFi ecosystem audit records one perpetuals venue, no options, and "hedging inventory on Cardano" as not possible (gap 2.14).
- **That is where crypto volume went.** Stocks and commodities are ~69% of Hyperliquid's non-BTC/ETH volume (Delphi, Nov 2026); Ostium traded $843M of oil in two weeks.
- **Commodity prices are set far from the people who grow them.** Coffee and cocoa are priced on exchanges in New York and London; producers in countries like Indonesia sell at those prices with no simple way to lock them in.

## Who it is for

| Who | What they do on Praetor | What they get |
|---|---|---|
| **Traders** (today) | Go long or short on commodities, indices and crypto with stablecoin margin | Exposure Cardano does not offer elsewhere |
| **Cooperatives and exporters** (next) | Go **short** a crop to lock in its selling price, then offer farmers a fixed price | Protection when prices fall; farmers get price certainty |
| **Liquidity providers** | Deposit stablecoin into the pool, which takes the other side of every trade | Trading fees, borrow fees and traders' losses |
| **Liquidators** | Close trades that ran out of margin — by hand, with a bot, or through an AI agent | The liquidation fee |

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

1. **The pool is every trader's counterparty** (the GMX / Ostium model). LPs earn when traders lose and pay when they win.
2. **Every position is its own UTxO** holding the trader's margin plus a *reserve* the pool locks for the maximum gain. A winning trader is always paid in full from money already set aside.
3. **Open positions pay a borrow fee** to the pool for the liquidity they reserve, per day of notional. Hold a position long enough and the fee alone brings it to liquidation.
4. **Anyone can liquidate** a position whose equity fell to its maintenance margin, and earns a fee for it.
5. **Risk parameters live in a ContractsLibrary Settings UTxO.** Changes are proposed, wait a delay, then apply, so traders and LPs get notice. Each position snapshots its parameters when it opens, so a later change can never hurt an open position.

## Fees and revenue

| Fee | Size | Paid by | Goes to |
|---|---|---|---|
| Open | 0.10% of size (crypto, gold, indices) · 0.15% (food) | Trader | **20% Praetor treasury**, 80% LPs |
| Close | Same as open | Trader | **20% Praetor treasury**, 80% LPs |
| Borrow | 0.05% of size per day · 0.08% for oil and food | Trader | 100% LPs |
| Liquidation | 1% of size | Liquidated trader | 100% the liquidator |

**Praetor earns 20% of every open and close fee**, so revenue grows with trading volume. For example, $10M of positions opened and closed in a month pays about $20,000 in fees, of which about $4,000 goes to the treasury.

**New markets are a Settings change, not a new contract**: one entry with the oracle feed and its risk limits. A partner that needs a market — a cocoa cooperative, say — can ask for it, pay a listing fee and seed the pool as an LP, and becomes its first user. A market can only be listed when the oracle carries its price.

## Markets

| Market | Max leverage | Price data on preprod |
|---|---|---|
| Bitcoin, Cardano | 5× | Live, 24/7 |
| Gold | 10× | Live, 24/7 (PAXG) |
| S&P 500, Nasdaq 100 | 10× | Live during US market hours |
| Crude oil | 10× | Delayed ~10 min (testnet only) |
| Coffee, Cocoa, Wheat, Live cattle | 5× | Delayed 10–20 min (testnet only) |

All prices come from real markets. Oil and food only exist as delayed public futures data until [Pyth Lazer](#oracle) is connected, so on testnet they are labelled **Delayed data** in the app.

## Try it on preprod

1. Install **Lace** or **Eternl**, switch it to **preprod**, and get test ADA from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).
2. Open the dApp, connect your wallet and press **Get test tUSD** (1,000 test dollars).
3. **Trade** — pick a market, go long or short. The ticket shows size, liquidation price, max payout, and the open and borrow fees.
4. **Dashboard** — your portfolio, open trades with their distance to liquidation, the liquidity pool (deposit or withdraw), the market and your activity.
5. **Liquidate** — every open trade sorted by risk, with the fee you would earn.

Every transaction shows its status and a Cardanoscan link until it is confirmed.

## Run it locally

Requirements: `just`, Aiken v1.1.24 (via `aikup`, with `~/.aiken/bin` on your `PATH`), Node 22+, Yaci DevKit. `cardano-init doctor` lists anything missing.

```bash
just build       # validators → blueprint/plutus.json → off-chain library → MCP server
just test        # Aiken, off-chain and MCP tests, then a full lifecycle on a throwaway Yaci devnet
just frontend    # the dApp on http://localhost:3000 against preprod (needs frontend/.env.local)
```

Deploy your own instance:

```bash
cp off-chain/.env.example off-chain/.env.local   # DEMETER_API_KEY (or BLOCKFROST_PROJECT_ID), MNEMONIC, ORACLE_SIGNER_SEED
just -f off-chain/Justfile deploy                # writes deployments/preprod.json
just -f off-chain/Justfile open 1 long 100 3     # trade from the CLI
```

Chain access runs on a [Demeter](https://demeter.run) Blockfrost port (`DEMETER_API_KEY`); a Blockfrost project id works too.

## Liquidators: bot and AI agent

- **Keeper bot:** `just -f off-chain/Justfile keeper 30` scans every 30 s and liquidates what qualifies.
- **AI agent:** the [liquidator MCP server](mcp/README.md) gives an always-on agent four tools — overview, watchlist, liquidate one, liquidate everything ready. It signs with its owner's own wallet; the seed phrase never leaves the process.

## Under the hood

### Validator rules

`on-chain/validators/praetor.ak` → `on-chain/lib/praetor/pool.ak`

| Action | Enforced on-chain |
|---|---|
| Deposit / Withdraw | Pro-rata LP shares on pool value (free + reserved); only free liquidity can leave |
| Open | Market enabled; 1 ≤ leverage ≤ cap; margin ≥ minimum; reserve ≤ free liquidity; per-side open-interest cap; owner signs; fresh authenticated price; exact position output; protocol fee to treasury; snapshots fees, borrow rate and `opened_at` (the validity lower bound) |
| Close | Owner signs; PnL net of the borrow fee; pays `clamp(margin + pnl, 0, margin + reserve) − fee`; the rest back to the pool; position NFT burned |
| Liquidate | Anyone, only when `margin + pnl ≤ notional × maintenance` (PnL net of the borrow fee); liquidator gets the fee, owner the remaining equity |
| Position spend | Only together with the pool UTxO, which runs all the rules above |

- **Settlement is exact integer math**, shared by the validator (`math.ak`) and a TypeScript mirror (`off-chain/src/math.ts`) tested on the same numbers.
- **The borrow fee cannot be dodged:** it runs from the open's lower bound (never later than inclusion) to the close's upper bound (never earlier), rounded up.
- **Payouts are tagged** with the spent UTxO's reference (double-satisfaction guard). Pool and position outputs must hold exactly the expected tokens and no reference script.
- **Prices must be fresh at the window's upper bound**, the window may not exceed the market's staleness limit, and signed prices commit to the pool input being spent, so each signature is single-use.
- **Admin limits:** the stablecoin is a validator parameter, not a Settings field, and Settings values are bounded on-chain (fee share 0–100%, fees 0–10%, maintenance margin > 0, leverage 1–100, staleness ≤ 30 min, borrow fee ≤ 10%/day). The admin can tune markets but has no path to pool or trader funds.

### Oracle

`on-chain/lib/praetor/oracle.ak` reads a price from one of two sources, chosen as a validator parameter:

- **Pyth Lazer** — the target. The update is verified by Pyth's own withdraw script in the same transaction; Praetor checks feed id and freshness. Parser vendored from `pyth-lazer-cardano` (Apache-2.0, see `on-chain/lib/pyth_lazer/NOTICE`).
- **Signed fallback** — used by this deployment until our Pyth Lazer access is granted. One Ed25519 key signs `"PRAETOR2" ‖ feed ‖ price ‖ expo ‖ source time ‖ pool input`, always with the source's own timestamp. Crypto and gold come from real-time public trades; indices are real-time in US hours; oil and food use delayed futures data (accepted up to 25 min old, testnet only). It is a trusted key and the app says so.

### ContractsLibrary

- **Settings** (the unchanged reference validator, via `@contracts-library/meshjs`) holds the `PraetorConfig`: treasury, fee share, minimum margin and per-market limits. Praetor reads it as a reference input authenticated by the Settings NFT.
- **Smart Wallet — evaluated, deliberately not used for fees.** Its spec (§5.2) makes any NFT-less output at the wallet's address unspendable, so per-trade fees sent there would be locked. Fees go to a key address; sweeping them into a Smart Wallet is on the roadmap.

### Tokens

tUSD and the LP token PLP are CIP-68 fungible tokens (label 333) with reference NFTs (label 100) carrying name, ticker, 6 decimals and logo, so wallets such as Lace display them properly.

## Preprod deployment

[`deployments/preprod.json`](deployments/preprod.json) — v5 (borrow fee, delayed testnet feeds). Earlier versions are kept as `preprod-v1…v4-superseded.json`; tUSD keeps the same policy across all of them.

| Item | Value |
|---|---|
| Praetor script address (pool + positions) | `addr_test1wr6etluc9kqtx58njuw97ueajqjvmy9vej9xwexffnxpgtst0dvau` |
| Praetor script hash / policy id (POOL, PLP, position NFTs) | `f595ff982d80b350f3971c5f733d9024cd90accc8a6764c94ccc142e` |
| ContractsLibrary Settings policy id | `843f82d4ddbd7ffc4cb42a1c694fde1818db1e38a85b8e77e847e3c2` (address `addr_test1wzzrlqk5mk7hllzvks4pc620mcvp3kc78z59hrnhapr78ssxxzu0p`) |
| Test stablecoin tUSD policy id | `058e02866a870b5be60b6f867a2dddd5f675f0154913f92f36d0a045` |
| Reference script UTxO | `98465b75fd96be5963573b53fb174e6701e4d05b2d8b1fac8b63a6c21fc889ff#0` |
| Oracle | signed fallback, key `07e092ee86aa65953b0b5f6fb572982e0750e5e17d90c7792073de6afc1d318b` |

## Tests

- **109 Aiken checks**, 55 of them must-fail: forged Settings, backdated validity windows, replayed prices, admin fee abuse, double satisfaction, a later `opened_at`, a skipped borrow fee, liquidating a healthy position, and more.
- **Off-chain and MCP unit tests** on the same settlement vectors as the validator.
- **A full lifecycle on a throwaway Yaci devnet**: deploy → open long → close at +10% → open short → liquidate at +15%, checking pool balances to the unit, borrow fee included.

## Known limits and roadmap

- **Oracle:** the fallback is a single trusted key, and oil and food use delayed data on testnet that a trader with live data could exploit. Pyth Lazer removes both.
- **Throughput:** one pool UTxO means one pool transaction per block. Mainnet needs a batcher.
- **LP pricing:** PLP is valued at book value (free + reserved) and ignores unrealised PnL. v2 marks to market.
- **Borrow fee:** a flat rate per market. Mainnet would tie it to pool utilisation.
- **Quote-to-inclusion window:** a trader holds a short free option between quoting and inclusion (at most the staleness window). Pyth Lazer and a batcher shrink it.
- **Keys:** admin and faucet share one testnet key. Mainnet puts Settings behind a multisig.
- **Path to mainnet:** Pyth Lazer, a real stablecoin (USDCx / USDM), an audit, a batcher, and fee sweeps into a ContractsLibrary Smart Wallet.

## Repository

```
on-chain/     Aiken: praetor validator, settlement math, oracle, vendored Pyth parser, tests
off-chain/    MeshJS: transaction builders, datum codecs, oracle signer, CLI and keeper, devnet test
frontend/     Next.js dApp: landing page, Trade, Dashboard, Liquidate
mcp/          MCP server for AI-agent liquidators
devnet/       Yaci DevKit throwaway chain for integration tests
docs/         design spec and implementation plan
deployments/  deployed addresses per network
```

## Team

Team **Praetor**: [@yeheskieltame](https://github.com/yeheskieltame).
