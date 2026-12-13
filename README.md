<p align="center"><img src="assets/praetor-mark.png" width="96" alt="Praetor logo"></p>

<h1 align="center">Praetor</h1>

<p align="center"><b>Trade the price of coffee, cocoa, wheat, gold, oil and the S&amp;P 500 on Cardano, using a stablecoin.</b></p>

<p align="center">
  <a href="https://praetor-fi.vercel.app"><img src="assets/readme/btn-app.svg?v=3" height="48" alt="Open the live app"></a>
  <a href="pitch/praetor-pitch.pdf"><img src="assets/readme/btn-pitch.svg?v=3" height="48" alt="Read the pitch"></a>
  <a href="mcp/README.md"><img src="assets/readme/btn-agent.svg?v=3" height="48" alt="Add the AI agent"></a>
</p>

<p align="center"><img src="assets/readme/built-with.svg?v=3" height="30" alt="Live on preprod · Aiken · MeshJS · Yaci DevKit · ContractsLibrary · CIP-68 tokens"></p>

<p align="center"><img src="assets/readme/hero.webp" width="100%" alt="Praetor: trade the world from Cardano"></p>

<p align="center">You don't buy the coffee. You take a side on where its price goes next.<br>If you're right, you get paid in stablecoin; if you're wrong, you pay.<br>Every trade settles in a Cardano smart contract against one shared pool,<br>so there's no order book and nobody on the other side to wait for.</p>

<p align="center"><b>Watch the 1 minute demo</b></p>

https://github.com/user-attachments/assets/d92d0717-f8e3-40ff-bf4b-7b0bab95b33b

<p align="center"><sub>Built for the Cardano DevX Hackathon 2026 with <a href="https://github.com/input-output-hk/cardano-init"><code>cardano-init</code></a> (Aiken, MeshJS, Yaci DevKit) and IOG's <a href="https://github.com/input-output-hk/contracts-library">ContractsLibrary</a>.</sub></p>

<p align="center"><a href="#try-it-on-preprod"><b>Try it</b></a> &nbsp;·&nbsp; <a href="#how-it-works"><b>How it works</b></a> &nbsp;·&nbsp; <a href="#why-it-has-to-be-cardano"><b>Why Cardano</b></a> &nbsp;·&nbsp; <a href="#fees-and-revenue"><b>Fees and revenue</b></a> &nbsp;·&nbsp; <a href="#run-it-locally"><b>Run it locally</b></a> &nbsp;·&nbsp; <a href="#security"><b>Security</b></a> &nbsp;·&nbsp; <a href="#preprod-deployment"><b>Addresses</b></a></p>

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

## Why it has to be Cardano

Praetor makes five promises to the people who use it. Each one is kept by a feature of Cardano itself, not by our code being careful.

1. **A winner is always paid in full.** Every trade is its own UTxO, holding the trader's margin plus the most the trade can win, set aside when it opens. Only that trade's close or liquidation can spend it. LPs withdrawing, other trades and even the admin can't touch it. On an account-based chain that money would be a number in one shared balance.
2. **Your terms can't change after you sign.** A Cardano transaction names the exact pool UTxO it spends, the signed price and every output. If someone else's trade lands first, the ledger rejects yours, it costs you nothing, and you sign again at a fresh price. It never runs on different terms than the ones you saw, and the fee in your wallet is the fee you pay.
3. **A price can't be old, and time can't be bent.** The ledger only includes a transaction inside its validity window. The validator reads that window to check the price is fresh, that the signed quote hasn't expired (2 minutes), and how much borrow fee a trade owes. There's no block timestamp for anyone to nudge.
4. **Nothing can drain your wallet through an approval.** tUSD, the LP token PLP and every position NFT are native Cardano tokens (with CIP-68 metadata). There's no token contract and no allowance to abuse: each transfer needs your signature in that transaction. Your AI agent signs in with a message from your wallet (CIP-30 and CIP-8), never holds your key, and the validator decides where every payout goes.
5. **The rules can't change overnight.** Market settings live in IOG's ContractsLibrary Settings and are read as a reference input (CIP-31): trades read them without spending them, so nobody can slip a change into the middle of a trade, and any change waits out a delay. Each trade also keeps the terms it opened with.

And it's the right time: Cardano has no market for food, metals or stocks yet ("hedging inventory" is gap 2.14 in the September 2026 ecosystem audit), and the pieces Praetor needs on mainnet, Pyth Lazer prices and a dollar stablecoin such as USDM or USDCx, are coming to Cardano.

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

### Markets never sleep

Coffee, wheat and the S&P 500 trade on exchanges that close at night and on weekends. Praetor doesn't. While an exchange is shut, the market shows **After hours** and still trades:

- **The price is the last close, moved by the pool.** Longs opened after hours push it up, shorts push it down, never more than one max-leverage step (10% at most) from the close. The validator computes it from the pool's open interest, so nobody can make it up.
- **Trades from before the close pay their own impact.** The pool remembers its balance at the last live trade and measures from there, so a position opened at the live price can't close after hours on the premium it created itself.
- **Splitting a trade or going round trip gains nothing.** The price uses the pool's balance before and after your trade, and the after-hours fee is set high enough to cover any edge from the order of trades.
- **Safer limits.** Half the usual leverage, at least double the fees (0.34% per side today), and a cap on how far the pool can lean until the exchange reopens.
- **Nobody gets liquidated after hours.** Liquidations wait for the first real price, so a thin weekend can't wipe out a trader.

Crypto and gold never close. If their price source stalls, trading pauses instead.

## Try it on preprod

1. Install **Lace** or **Eternl**, switch it to **preprod**, and grab some test ADA from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).
2. Open [the app](https://praetor-fi.vercel.app/app), connect your wallet and press **Get test tUSD** for 1,000 test dollars.
3. On **Trade**, pick a market and go long or short. Before you sign, you'll see the size, where you'd get liquidated, the most you can win, and the open and borrow fees.
4. On **Pool**, follow one trade through the pool step by step, see what the pool is holding right now, and deposit or withdraw as an LP (10%, 20%, 50%, 75% or Max fills the amount for you).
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
| Open | Market is enabled; 1 ≤ leverage ≤ the cap (half of it after hours); margin ≥ the minimum; reserve ≤ free liquidity; open interest per side stays under its cap; the owner signs; the price is fresh and authenticated; the position output is exact; the protocol fee goes to the treasury; fees, borrow rate and `opened_at` (the validity lower bound) are saved in the position |
| Close | The owner signs; after hours the exit price comes from the pool's skew and the fee doubles; PnL is capped at the reserve, then the borrow fee comes off; pays `clamp(margin + pnl, 0, margin + reserve) − fee`; the rest returns to the pool; the position NFT is burned |
| Liquidate | Never after hours. Anyone can, but only when `margin + pnl ≤ notional × maintenance` (same PnL as a close); the close fee goes to the pool first, then the liquidator's fee, and the owner gets what's left plus the position's ADA |
| Position spend | Only together with the pool UTxO, which runs all of the above |

- **All the settlement math is whole numbers.** The validator (`math.ak`) and a TypeScript copy (`off-chain/src/math.ts`) are tested on the same examples.
- **The borrow fee can't be dodged.** It counts from the open's lower bound (never later than the real time) to the close's upper bound (never earlier), and it rounds up.
- **Payouts are tagged** with the UTxO they came from, which stops double satisfaction. Pool and position outputs must hold exactly the expected tokens and no reference script.
- **Prices have to be fresh at the latest moment the transaction could land.** The validity window can't be longer than the market's staleness limit, a signed price is tied to the pool input it's spent with, so it can only be used once, and it expires two minutes after it's signed, so nobody can sit on a quote and wait for the market to move.
- **The admin's hands are tied.** The stablecoin is fixed in the validator, not in Settings, and every Settings value has on-chain limits (fee share 0 to 100%, fees 0 to 10%, maintenance margin above 0, leverage 1 to 100, staleness up to 30 min, borrow fee up to 10% a day). The admin can tune markets but can't touch the pool or anyone's money.

### Oracle

`on-chain/lib/praetor/oracle.ak` reads prices from one of two sources, picked when the validator is deployed:

- **Pyth Lazer** is where we're headed. Pyth's own withdraw script verifies the update in the same transaction, and Praetor checks the feed id and freshness. The parser comes from `pyth-lazer-cardano` (Apache-2.0, see `on-chain/lib/pyth_lazer/NOTICE`).
- **A signed fallback** runs this deployment until our Pyth Lazer access comes through. One Ed25519 key signs `"PRAETOR4" ‖ feed ‖ price ‖ expo ‖ source time ‖ expiry ‖ closed ‖ pool input`, always with the source's own timestamp and an expiry two minutes after signing. Crypto and gold come from live public trades, indices are live during US hours, and oil and food use delayed futures data (up to 25 minutes old, testnet only). It's a key you have to trust, and the app says so.

### ContractsLibrary

- **Settings** (the reference validator, unchanged, through `@contracts-library/meshjs`) holds `PraetorConfig`: the treasury, fee share, minimum margin and the limits for each market. Praetor reads it as a reference input, checked by the Settings NFT.
- **We looked at the Smart Wallet for fees and chose not to use it.** Its spec (§5.2) makes any output without its NFT unspendable, so fees sent there one trade at a time would get stuck. Fees go to a normal key address for now; sweeping them into a Smart Wallet is on the roadmap.

### Tokens

tUSD and the LP token PLP are CIP-68 fungible tokens (label 333). Each has a reference NFT (label 100) with its name, ticker, 6 decimals and logo, so wallets like Lace show them properly.

## Security

<p align="center"><img src="assets/readme/audit.svg?v=1" width="100%" alt="Nine attacker agents found 14 issues: 12 fixed or mitigated, 2 kept as known testnet limits"></p>

We attacked Praetor before shipping it. Nine AI attacker agents went through the validator and the app, each told to break one thing and bring a working transaction as proof.

- <img src="assets/readme/logo-pashov.webp" width="20" height="20" alt=""> **The validator** was audited with our Cardano port of [Pashov Audit Group's `solidity-auditor`](https://github.com/pashov/skills). Pashov's skill hunts Solidity bugs, so we kept its method (attacker agents, proof or it doesn't count, four judging gates) and rewrote the attacks for eUTxO: double satisfaction, validity windows, datum hijacking, token smuggling.
- <img src="assets/readme/logo-cloudflare.webp" width="20" height="20" alt=""> **The app, the API and the MCP sign-in** were audited with [Cloudflare's `security-audit`](https://github.com/cloudflare/security-audit-skill) method: one reviewer per part, following every input to where it's used.

What they found, and what we did:

- **The worst one:** a signed price stayed usable for up to 30 minutes, so a trader could hold it and only use it once the market had moved their way. Signed prices now expire two minutes after signing, enforced by the validator.
- **Two more validator fixes:** the borrow fee can't vanish on a trade far in profit, and a liquidation charges the close fee and returns the trader's ADA, so liquidating yourself never beats closing.
- **Seven app fixes,** the biggest being that one junk UTxO sent to the pool address could take the app down for everyone.
- **Two known limits we kept** and wrote down: LP pricing at book value, and delayed oil and food data on testnet.

All of it shipped as validator **v6**, redeployed on preprod, with a test for every fix that fails on the old code. Full report with each finding before and after: [`docs/security/AUDIT.md`](docs/security/AUDIT.md). It's an AI-assisted audit; a third-party one comes before mainnet.

**v7's after-hours pricing went through three more attack rounds before it shipped.** The first found that a long opened at the live price right before the close could cash in the skew it created itself, after hours. The second found that a big trade across the edge of the price range got a better fill than it should. Both are fixed (the anchor, and a cap on how far the pool can lean), each with a test that fails on the broken code. The third round found nothing it could exploit. Details in the [audit report](docs/security/AUDIT.md#v7-after-hours-pricing).

## Preprod deployment

[`deployments/preprod.json`](deployments/preprod.json) is v7 (markets that never sleep: after-hours trading priced from the pool's skew), on top of v6's [security audit](docs/security/AUDIT.md) fixes. Older versions are kept as `preprod-v1…v6-superseded.json`, and tUSD uses the same policy in all of them.

| Item | Value |
|---|---|
| Praetor script address (pool + positions) | `addr_test1wql5uy6489s3yd5gdzs0d5nhj4hjmpjkucklkw8ev9sln0cvnuz7v` |
| Praetor script hash / policy id (POOL, PLP, position NFTs) | `3f4e1355396112368868a0f6d277956f2d8656e62dfb38f96161f9bf` |
| ContractsLibrary Settings policy id | `ae9dba7456927e945e0338df21622c3933ff3331765b62b2d0b5a711` (address `addr_test1wzhfmwn526f8a9z7qvud7gtz9sun8lenx9m9kc4j6z66wygdyrldr`) |
| Test stablecoin tUSD policy id | `058e02866a870b5be60b6f867a2dddd5f675f0154913f92f36d0a045` |
| Reference script UTxO | `18587ae33fbedc96f838e7dc4ae4598377071c4fc9fd795f5f9d00ebae770a07#0` |
| Oracle | signed fallback, key `07e092ee86aa65953b0b5f6fb572982e0750e5e17d90c7792073de6afc1d318b` |

## Tests

- **145 Aiken checks**, and 73 of them are attacks that must fail: forged Settings, backdated validity windows, replayed or expired prices, admin fee abuse, double satisfaction, a later `opened_at`, a skipped borrow fee, liquidating a healthy trade, self-liquidating to skip the close fee, opening after hours at the bare close or at full leverage, closing after hours on the skew your own live open created, liquidating while the exchange is closed, and more.
- **Off-chain and MCP unit tests** that use the same settlement examples as the validator, including a devnet check that a keeper can sign a liquidation while the fee goes to someone else.
- **A full run on a throwaway Yaci devnet**: deploy, open a long, close it at +10%, open a short, liquidate it at +15%, then trade after hours (skew price, half leverage, no liquidation), and check the pool balance to the last unit, borrow fee included.

## Known limits and what's next

- **Oracle:** the fallback is one key you have to trust, and on testnet oil and food run on delayed data that someone with live prices could exploit. Pyth Lazer fixes both.
- **Throughput:** with one pool UTxO, only one pool transaction fits in each block. Mainnet needs a batcher.
- **LP pricing:** PLP is valued at book value (free + reserved) and ignores open trades, so someone can deposit just before a liquidation and withdraw right after. v2 will mark to market or delay LP exits.
- **Borrow fee:** it's a flat rate per market for now. On mainnet it should rise and fall with how much of the pool is in use.
- **After-hours limits:** a trade that would push the pool more than its open-interest cap away from where it stood at the close waits for the reopen. Someone can pay about 5% impact plus fees to fill that room and hold other closes on that side until the reopen. That delays, it never locks funds: margin plus reserve still caps every loss.
- **After-hours gaps:** when an exchange reopens far from its last close, positions opened after hours settle at the real price, and the pool takes that gap. Half leverage, double fees, the open-interest caps and the reserve clamp bound it; a mainnet version would also pull in a 24/7 reference (Pyth's session data or index perps) to steer the after-hours price.
- **The gap between quote and inclusion:** a signed quote lives for two minutes, so a trader still has a small free option while their transaction is in flight. Two-step orders with a batcher close it.
- **One pool for everything:** LPs can't pick which markets they back, and a bad day in one market reaches every LP (bounded by the reserves and open-interest caps). The contract already allows more than one pool, since each deployment launches its own pool with its own market list in Settings, so themed pools (a Food pool, a Crypto pool) are a deployment away. We'd add them once there's enough liquidity to split.
- **Keys:** on testnet the admin, the faucet and the hosted MCP keeper share one key. On mainnet, Settings goes behind a multisig and the keeper gets its own wallet with a spending limit.
- **On the way to mainnet:** Pyth Lazer, a real stablecoin (USDCx or USDM), a third-party audit, a batcher, and fee sweeps into a ContractsLibrary Smart Wallet.

## Repository

```
on-chain/     Aiken: praetor validator, settlement math, oracle, vendored Pyth parser, tests
off-chain/    MeshJS: transaction builders, datum codecs, oracle signer, CLI and keeper, devnet test
frontend/     Next.js app: landing page, Trade, Pool, Dashboard, Liquidate, the hosted MCP server (/mcp) and its wallet sign-in (OAuth)
mcp/          MCP server for AI-agent liquidators (tools, guide, prompt; runs hosted or on stdio)
devnet/       Yaci DevKit throwaway chain for integration tests
docs/         design spec, implementation plan and the security audit
pitch/        the pitch deck (PDF)
deployments/  deployed addresses per network
```

## License

[Business Source License 1.1](LICENSE). You can read, copy and change the code, and run it on testnets, for research or for an audit. Running it on mainnet, or anywhere it handles real money, needs our permission until 13 December 2029, when it becomes GPL-2.0-or-later. Third-party code keeps its own license (the Pyth parser in `on-chain/lib/pyth_lazer` is Apache-2.0).

## Team

Team **Praetor**: [@yeheskieltame](https://github.com/yeheskieltame).
