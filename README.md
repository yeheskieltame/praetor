<p align="center"><img src="assets/praetor-mark.png" width="96" alt="Praetor logo"></p>

<h1 align="center">Praetor</h1>

<p align="center"><b>Trade the price of coffee, cocoa, wheat, gold, oil and the S&amp;P 500 on Cardano, using a stablecoin.</b></p>

<p align="center">
  <a href="https://praetor-fi.vercel.app"><img src="assets/readme/btn-app.svg?v=2" height="48" alt="Open the live app"></a>
  <a href="pitch/praetor-pitch.pdf"><img src="assets/readme/btn-pitch.svg?v=2" height="48" alt="Read the pitch"></a>
  <a href="mcp/README.md"><img src="assets/readme/btn-agent.svg?v=2" height="48" alt="Add the AI agent"></a>
</p>

<p align="center"><img src="assets/readme/built-with.svg?v=2" height="30" alt="Live on preprod · Aiken · MeshJS · Yaci DevKit · ContractsLibrary · CIP-68 tokens"></p>

<p align="center"><img src="assets/readme/hero.webp" width="100%" alt="Praetor: trade the world from Cardano"></p>

<p align="center">You don't buy the coffee. You take a side on where its price goes next.<br>If you're right, you get paid in stablecoin; if you're wrong, you pay.<br>Every trade settles in a Cardano smart contract against one shared pool,<br>so there's no order book and nobody on the other side to wait for.</p>

<p align="center"><sub>Built for the Cardano DevX Hackathon 2026 with <a href="https://github.com/input-output-hk/cardano-init"><code>cardano-init</code></a> (Aiken, MeshJS, Yaci DevKit) and IOG's <a href="https://github.com/input-output-hk/contracts-library">ContractsLibrary</a>.</sub></p>

<p align="center"><a href="#try-it-on-preprod"><b>Try it</b></a> &nbsp;·&nbsp; <a href="#how-it-works"><b>How it works</b></a> &nbsp;·&nbsp; <a href="#fees-and-revenue"><b>Fees and revenue</b></a> &nbsp;·&nbsp; <a href="#run-it-locally"><b>Run it locally</b></a> &nbsp;·&nbsp; <a href="#preprod-deployment"><b>Addresses</b></a></p>

---

## Why we built it

- **On Cardano you can only trade crypto.** Indigo lists iUSD, iBTC, iETH and iSOL, and that's it. The September 2026 Cardano DeFi ecosystem audit found one perpetuals venue, no options, and listed "hedging inventory on Cardano" as something you simply can't do yet (gap 2.14).
- **Elsewhere, this is where the volume is.** Stocks and commodities make up about 69% of Hyperliquid's non-BTC/ETH volume (Delphi, Nov 2026). Ostium traded $843M of oil in two weeks.
- **The people who grow food don't set its price.** Coffee and cocoa are priced on exchanges in New York and London. Growers in places like Indonesia sell at those prices with no easy way to lock one in.

## Who it's for

| Who | What they do | What they get |
|---|---|---|
| **Traders** (today) | Go long or short on food, energy, indices and crypto with stablecoin margin | Markets Cardano doesn't have anywhere else |
| **Cooperatives and exporters** (next) | Go **short** on a crop to lock in today's selling price, then promise farmers a fixed price | A cushion when prices fall, and steady prices for farmers |
| **Liquidity providers** | Put stablecoin in the pool that takes the other side of every trade | Trading fees, borrow fees and whatever traders lose |
| **Liquidators** | Close trades that ran out of margin, by hand, with a bot, or with an AI agent | The liquidation fee |

## How it works

<p align="center"><img src="assets/readme/money-flow.svg" width="100%" alt="How the money moves: 1 LPs fill the pool, 2 a trader who wins is paid by the pool, 3 a trader who loses leaves it in the pool, 4 a liquidator closes a trade that loses too much and earns a fee, 5 LPs earn the fees and losses"></p>

1. **The pool is the other side of every trade**, the same idea as GMX and Ostium. LPs earn when traders lose and pay when traders win.
2. **Each trade lives in its own UTxO.** It holds the trader's margin plus a reserve the pool sets aside for the biggest possible win, so a winner always gets paid in full.
3. **Open trades pay a small daily borrow fee** to the pool for the money they tie up. Leave a trade open long enough and the fee alone will take it to liquidation.
4. **Anyone can liquidate** a trade once its equity drops to the maintenance margin, and they keep a fee for doing it.
5. **The risk settings live in a ContractsLibrary Settings UTxO.** Any change has to wait out a delay before it applies, so nobody gets surprised. Every trade also keeps the settings it opened with, so a later change can't hurt it.

<p align="center"><img src="assets/readme/architecture.svg" width="100%" alt="On-chain layout: one Position UTxO per trade settles with the shared Pool UTxO, which reads ContractsLibrary Settings and gets a fresh signed price from the oracle"></p>

The **Pool** page in the app walks through one coffee trade step by step, with coins moving between the LP, the pool, the trader and the liquidator, using the real market numbers.

### Why one pool for every market

<p align="center"><img src="assets/readme/one-pool.svg" width="100%" alt="One pool of tUSD in the middle, connected to coffee, cocoa, wheat, live cattle, gold, crude oil, the S&amp;P 500 and Bitcoin"></p>

There's no "USD/coffee pool" because nobody hands over coffee. The markets are synthetic: traders put up tUSD margin and bet on a price the oracle reports. So the pool only ever holds tUSD, and it can back every market at once.

- **LPs are the house.** They earn the fees, the borrow fee and whatever traders lose, and they pay what traders win. Their risk isn't the price of coffee, it's the traders' net result.
- **One pool makes that risk smaller.** Longs and shorts cancel out, and coffee, gold and Bitcoin don't move together. A cooperative going short coffee to lock in its selling price and a speculator going long are matched through the pool, which only carries the difference.
- **A new market is deep from day one.** It plugs into the same liquidity instead of starting with an empty pool of its own.
- **The worst case is known.** Every trade sets aside its maximum payout when it opens, and open interest per market and side is capped. The most the pool can lose right now is the total set aside, and the Pool page shows it, along with the pool's side of each market.

This is the same model as Ostium (one USDC vault for commodities, forex and indices), Gains Network and GMX's GLP.

## Fees and revenue

| Fee | How much | Who pays | Where it goes |
|---|---|---|---|
| Open | 0.10% of the trade size (crypto, gold, indices), 0.15% for food | Trader | **20% to Praetor**, 80% to LPs |
| Close | Same as open | Trader | **20% to Praetor**, 80% to LPs |
| Borrow | 0.05% of the trade size per day, 0.08% for oil and food | Trader | All of it to LPs |
| Liquidation | 1% of the trade size | The trader being liquidated | All of it to the liquidator |

**Praetor keeps 20% of every open and close fee**, so it earns more as people trade more. Say $10M worth of trades open and close in a month: that's about $20,000 in fees, and about $4,000 of it goes to Praetor.

**Adding a market doesn't need a new contract.** It's one new entry in Settings: the oracle feed plus its risk limits. A partner who wants a market (a cocoa cooperative, for example) can ask for it, pay a listing fee, put money in the pool as an LP, and be its first user. The only hard rule is that the oracle has to carry the price.

## Markets

| Market | Max leverage | Price data on preprod |
|---|---|---|
| Bitcoin, Cardano | 5× | Live, around the clock |
| Gold | 10× | Live, around the clock (via PAXG) |
| S&P 500, Nasdaq 100 | 10× | Live while US markets are open |
| Crude oil | 10× | About 10 min behind (testnet only) |
| Coffee, Cocoa, Wheat, Live cattle | 5× | 10 to 20 min behind (testnet only) |

Every price comes from a real market. Until Pyth Lazer is connected, oil and food only have delayed public futures data, so the app marks them **Delayed data** on testnet.

## Try it on preprod

1. Install **Lace** or **Eternl**, switch it to **preprod**, and grab some test ADA from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).
2. Open [the app](https://praetor-fi.vercel.app/app), connect your wallet and press **Get test tUSD** for 1,000 test dollars.
3. On **Trade**, pick a market and go long or short. Before you sign, you'll see the size, where you'd get liquidated, the most you can win, and the open and borrow fees.
4. On **Pool**, follow one trade through the pool step by step, see what the pool is holding right now, and deposit or withdraw as an LP.
5. On **Dashboard**, you'll find your portfolio, your open trades and how close each one is to liquidation, your liquidity, the market and your activity.
6. On **Liquidate**, you'll see every open trade sorted by risk and the fee you'd earn for closing it, plus the URL and prompt to hand the job to an AI agent.

Each transaction shows a status card with a Cardanoscan link until it confirms.

<table>
<tr>
<td width="32%" valign="top"><img src="assets/readme/screen-trade.webp" alt="Trade ticket for a wheat short: margin, leverage, liquidation price, max payout and fees"><br><b>Trade.</b> Everything before you sign.</td>
<td valign="top"><img src="assets/readme/screen-pool.webp" alt="The Pool page plays one coffee trade through LPs, the pool, a trader and a liquidator"><br><b>Pool.</b> One trade, step by step, with real numbers.<br><br><img src="assets/readme/screen-dashboard.webp" alt="Dashboard: portfolio value, where the money sits, nearest liquidation"><br><b>Dashboard.</b> Your money and your risk.<br><br><img src="assets/readme/screen-liquidate.webp" alt="Liquidate: open trades sorted by risk with the fee to earn"><br><b>Liquidate.</b> Riskiest trades first, with the fee you'd earn.<br><br><img src="assets/readme/screen-signin.webp" alt="Sign-in page an AI agent opens: connect your wallet so its fees go to you"><br><b>AI agent sign-in.</b> Your agent liquidates, your wallet earns.</td>
</tr>
</table>

## Run it locally

You'll need `just`, Aiken v1.1.24 (installed with `aikup`, with `~/.aiken/bin` on your `PATH`), Node 22 or newer, and Yaci DevKit. `cardano-init doctor` tells you what's missing.

```bash
just build       # validators → blueprint/plutus.json → off-chain library → MCP server
just test        # Aiken, off-chain and MCP tests, then a full run on a throwaway Yaci devnet
just frontend    # the app on http://localhost:3000, pointed at preprod (needs frontend/.env.local)
```

To deploy your own copy:

```bash
cp off-chain/.env.example off-chain/.env.local   # DEMETER_API_KEY (or BLOCKFROST_PROJECT_ID), MNEMONIC, ORACLE_SIGNER_SEED
just -f off-chain/Justfile deploy                # writes deployments/preprod.json
just -f off-chain/Justfile open 1 long 100 3     # trade from the command line
```

We read the chain through a [Demeter](https://demeter.run) Blockfrost port (`DEMETER_API_KEY`). A plain Blockfrost project id works too.

## Liquidating with a bot or an AI agent

- **Keeper bot:** `just -f off-chain/Justfile keeper 30` checks every 30 seconds and liquidates whatever qualifies.
- **AI agent:** the [liquidator MCP server](mcp/README.md) turns any agent into a liquidator: add `https://praetor-fi.vercel.app/mcp` and tell it to run as a Praetor liquidator. The first time, it asks you to sign in with your Cardano wallet in the browser (a signed message, not a transaction). The agent gets a guide to how Praetor works, a ready-made `liquidator` prompt and five tools (overview, markets, watchlist, liquidate one, liquidate everything that's ready). Praetor's keeper signs and pays the network fee; the liquidation fee goes to the wallet you signed in with. You can also run it yourself and sign with your own wallet.

## Under the hood

### Validator rules

`on-chain/validators/praetor.ak` → `on-chain/lib/praetor/pool.ak`

| Action | What the validator checks |
|---|---|
| Deposit / Withdraw | LP shares are priced on the whole pool (free + reserved); only free money can leave |
| Open | Market is enabled; 1 ≤ leverage ≤ the cap; margin ≥ the minimum; reserve ≤ free liquidity; open interest per side stays under its cap; the owner signs; the price is fresh and authenticated; the position output is exact; the protocol fee goes to the treasury; fees, borrow rate and `opened_at` (the validity lower bound) are saved in the position |
| Close | The owner signs; PnL includes the borrow fee; pays `clamp(margin + pnl, 0, margin + reserve) − fee`; the rest returns to the pool; the position NFT is burned |
| Liquidate | Anyone can, but only when `margin + pnl ≤ notional × maintenance` (PnL includes the borrow fee); the liquidator gets the fee and the owner gets what's left |
| Position spend | Only together with the pool UTxO, which runs all of the above |

- **All the settlement math is whole numbers.** The validator (`math.ak`) and a TypeScript copy (`off-chain/src/math.ts`) are tested on the same examples.
- **The borrow fee can't be dodged.** It counts from the open's lower bound (never later than the real time) to the close's upper bound (never earlier), and it rounds up.
- **Payouts are tagged** with the UTxO they came from, which stops double satisfaction. Pool and position outputs must hold exactly the expected tokens and no reference script.
- **Prices have to be fresh at the latest moment the transaction could land.** The validity window can't be longer than the market's staleness limit, and a signed price is tied to the pool input it's spent with, so it can only be used once.
- **The admin's hands are tied.** The stablecoin is fixed in the validator, not in Settings, and every Settings value has on-chain limits (fee share 0 to 100%, fees 0 to 10%, maintenance margin above 0, leverage 1 to 100, staleness up to 30 min, borrow fee up to 10% a day). The admin can tune markets but can't touch the pool or anyone's money.

### Oracle

`on-chain/lib/praetor/oracle.ak` reads prices from one of two sources, picked when the validator is deployed:

- **Pyth Lazer** is where we're headed. Pyth's own withdraw script verifies the update in the same transaction, and Praetor checks the feed id and freshness. The parser comes from `pyth-lazer-cardano` (Apache-2.0, see `on-chain/lib/pyth_lazer/NOTICE`).
- **A signed fallback** runs this deployment until our Pyth Lazer access comes through. One Ed25519 key signs `"PRAETOR2" ‖ feed ‖ price ‖ expo ‖ source time ‖ pool input`, always with the source's own timestamp. Crypto and gold come from live public trades, indices are live during US hours, and oil and food use delayed futures data (up to 25 minutes old, testnet only). It's a key you have to trust, and the app says so.

### ContractsLibrary

- **Settings** (the reference validator, unchanged, through `@contracts-library/meshjs`) holds `PraetorConfig`: the treasury, fee share, minimum margin and the limits for each market. Praetor reads it as a reference input, checked by the Settings NFT.
- **We looked at the Smart Wallet for fees and chose not to use it.** Its spec (§5.2) makes any output without its NFT unspendable, so fees sent there one trade at a time would get stuck. Fees go to a normal key address for now; sweeping them into a Smart Wallet is on the roadmap.

### Tokens

tUSD and the LP token PLP are CIP-68 fungible tokens (label 333). Each has a reference NFT (label 100) with its name, ticker, 6 decimals and logo, so wallets like Lace show them properly.

## Preprod deployment

[`deployments/preprod.json`](deployments/preprod.json) is v5 (borrow fee, delayed testnet feeds). Older versions are kept as `preprod-v1…v4-superseded.json`, and tUSD uses the same policy in all of them.

| Item | Value |
|---|---|
| Praetor script address (pool + positions) | `addr_test1wr6etluc9kqtx58njuw97ueajqjvmy9vej9xwexffnxpgtst0dvau` |
| Praetor script hash / policy id (POOL, PLP, position NFTs) | `f595ff982d80b350f3971c5f733d9024cd90accc8a6764c94ccc142e` |
| ContractsLibrary Settings policy id | `843f82d4ddbd7ffc4cb42a1c694fde1818db1e38a85b8e77e847e3c2` (address `addr_test1wzzrlqk5mk7hllzvks4pc620mcvp3kc78z59hrnhapr78ssxxzu0p`) |
| Test stablecoin tUSD policy id | `058e02866a870b5be60b6f867a2dddd5f675f0154913f92f36d0a045` |
| Reference script UTxO | `98465b75fd96be5963573b53fb174e6701e4d05b2d8b1fac8b63a6c21fc889ff#0` |
| Oracle | signed fallback, key `07e092ee86aa65953b0b5f6fb572982e0750e5e17d90c7792073de6afc1d318b` |

## Tests

- **109 Aiken checks**, and 55 of them are attacks that must fail: forged Settings, backdated validity windows, replayed prices, admin fee abuse, double satisfaction, a later `opened_at`, a skipped borrow fee, liquidating a healthy trade, and more.
- **Off-chain and MCP unit tests** that use the same settlement examples as the validator, including a devnet check that a keeper can sign a liquidation while the fee goes to someone else.
- **A full run on a throwaway Yaci devnet**: deploy, open a long, close it at +10%, open a short, liquidate it at +15%, and check the pool balance to the last unit, borrow fee included.

## Known limits and what's next

- **Oracle:** the fallback is one key you have to trust, and on testnet oil and food run on delayed data that someone with live prices could exploit. Pyth Lazer fixes both.
- **Throughput:** with one pool UTxO, only one pool transaction fits in each block. Mainnet needs a batcher.
- **LP pricing:** PLP is valued at book value (free + reserved) and ignores open trades' unrealised PnL. v2 will mark to market.
- **Borrow fee:** it's a flat rate per market for now. On mainnet it should rise and fall with how much of the pool is in use.
- **The gap between quote and inclusion:** a trader gets a short free option while their transaction is in flight (at most the staleness window). Pyth Lazer and a batcher shrink it.
- **One pool for everything:** LPs can't pick which markets they back, and a bad day in one market reaches every LP (bounded by the reserves and open-interest caps). The contract already allows more than one pool, since each deployment launches its own pool with its own market list in Settings, so themed pools (a Food pool, a Crypto pool) are a deployment away. We'd add them once there's enough liquidity to split.
- **Keys:** on testnet the admin, the faucet and the hosted MCP keeper share one key. On mainnet, Settings goes behind a multisig and the keeper gets its own wallet with a spending limit.
- **On the way to mainnet:** Pyth Lazer, a real stablecoin (USDCx or USDM), an audit, a batcher, and fee sweeps into a ContractsLibrary Smart Wallet.

## Repository

```
on-chain/     Aiken: praetor validator, settlement math, oracle, vendored Pyth parser, tests
off-chain/    MeshJS: transaction builders, datum codecs, oracle signer, CLI and keeper, devnet test
frontend/     Next.js app: landing page, Trade, Pool, Dashboard, Liquidate, the hosted MCP server (/mcp) and its wallet sign-in (OAuth)
mcp/          MCP server for AI-agent liquidators (tools, guide, prompt; runs hosted or on stdio)
devnet/       Yaci DevKit throwaway chain for integration tests
docs/         design spec and implementation plan
pitch/        the pitch deck (PDF)
deployments/  deployed addresses per network
```

## Team

Team **Praetor**: [@yeheskieltame](https://github.com/yeheskieltame).
