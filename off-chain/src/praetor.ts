// Praetor transaction builders (browser-safe: no Node-only imports).
//
// A deployment is: a test stablecoin (native script, devnet/preprod only), a
// ContractsLibrary Settings instance holding the PraetorConfig, the `praetor`
// validator parameterised by (seed, settings policy, oracle) and published as a
// reference script, and the pool UTxO. Every builder returns an UNSIGNED
// BuiltTx: `await built.sign(); await built.submit()`.
import {
  applyParamsToScript,
  deserializeAddress,
  deserializeDatum,
  guard,
  type IFetcher,
  type ISubmitter,
  mint,
  type NativeScript,
  type NetworkInput,
  output,
  pubKeyAddress,
  referenceInput,
  resolveNativeScriptAddress,
  resolveNativeScriptHash,
  resolveScriptHash,
  serializeAddressObj,
  spend,
  stringToHex,
  TxBuilder,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";
import {
  launchParts,
  SETTINGS_TOKEN_NAME,
  settingsScript,
  settingsScriptAddress,
} from "@contracts-library/meshjs";

import { praetorCode } from "./blueprint.js";
import {
  cip68Datum,
  configToData,
  datumKind,
  launchPoolRedeemer,
  type Market,
  type OracleSource,
  type OutRef,
  outRefToData,
  type PoolAction,
  type PoolDatum,
  poolDatumFromJson,
  poolDatumToData,
  poolOpRedeemer,
  poolSpendRedeemer,
  type PositionDatum,
  positionDatumFromJson,
  positionDatumToData,
  positionSpendRedeemer,
  type PraetorConfig,
} from "./data.js";
import { borrowFee, bps, closedFeeBps, closedLeverage, pnl, type Side, settleClose, settleLiquidation, skewPrice } from "./math.js";
import type { SignedPrice } from "./oracle.js";

/** Signs (or fetches) a price for the pool input the transaction will spend. */
export type Quote = (poolInput: OutRef) => SignedPrice | Promise<SignedPrice>;

export const PLUTUS = "V3" as const;
export const POOL_NFT = stringToHex("POOL");
// CIP-67 labels: 333 fungible token, 100 reference NFT (carries CIP-68 metadata).
const FT_LABEL = "0014df10";
const REF_LABEL = "000643b0";
export const LP_TOKEN = FT_LABEL + stringToHex("PLP");
export const LP_REF = REF_LABEL + stringToHex("PLP");
export const STABLE_NAME = FT_LABEL + stringToHex("tUSD");
export const STABLE_REF = REF_LABEL + stringToHex("tUSD");

const LOGO_BASE = "https://raw.githubusercontent.com/yeheskieltame/praetor/main/assets";
export const STABLE_METADATA = {
  name: "tUSD",
  description: "Praetor test dollar (preprod). Margin and liquidity asset of Praetor Markets.",
  ticker: "tUSD",
  decimals: 6,
  logo: `${LOGO_BASE}/tusd.png`,
  url: "https://github.com/yeheskieltame/praetor",
};
export const LP_METADATA = {
  name: "Praetor LP",
  description: "Share of the Praetor Markets liquidity pool.",
  ticker: "PLP",
  decimals: 6,
  logo: `${LOGO_BASE}/plp.png`,
  url: "https://github.com/yeheskieltame/praetor",
};

/** BTC and ADA trade 24/7 so the app is tryable on weekends; commodity and index feeds trade in exchange hours. */
/**
 * Default markets. Borrow fee: 5 bps/day (crypto, gold, indices), 8 bps/day
 * (oil and food). Oil and food quote delayed (10 to 20 min) public futures data on
 * testnet until Pyth Lazer, so their staleness limit is 30 min.
 */
export const DEFAULT_MARKETS: Market[] = [
  { feedId: 1, maxLeverage: 5, maintMarginBps: 800, openFeeBps: 10, closeFeeBps: 10, liqFeeBps: 100, maxGainBps: 5000, maxOi: 1_000_000_000_000n, maxStalenessMs: 300_000, borrowBpsPerDay: 5, enabled: true },
  { feedId: 16, maxLeverage: 5, maintMarginBps: 800, openFeeBps: 10, closeFeeBps: 10, liqFeeBps: 100, maxGainBps: 5000, maxOi: 500_000_000_000n, maxStalenessMs: 300_000, borrowBpsPerDay: 5, enabled: true },
  { feedId: 3153, maxLeverage: 10, maintMarginBps: 500, openFeeBps: 10, closeFeeBps: 10, liqFeeBps: 100, maxGainBps: 5000, maxOi: 1_000_000_000_000n, maxStalenessMs: 300_000, borrowBpsPerDay: 5, enabled: true },
  { feedId: 3063, maxLeverage: 10, maintMarginBps: 500, openFeeBps: 10, closeFeeBps: 10, liqFeeBps: 100, maxGainBps: 5000, maxOi: 1_000_000_000_000n, maxStalenessMs: 1_800_000, borrowBpsPerDay: 8, enabled: true },
  { feedId: 3290, maxLeverage: 10, maintMarginBps: 500, openFeeBps: 10, closeFeeBps: 10, liqFeeBps: 100, maxGainBps: 5000, maxOi: 1_000_000_000_000n, maxStalenessMs: 300_000, borrowBpsPerDay: 5, enabled: true },
  { feedId: 3291, maxLeverage: 10, maintMarginBps: 500, openFeeBps: 10, closeFeeBps: 10, liqFeeBps: 100, maxGainBps: 5000, maxOi: 1_000_000_000_000n, maxStalenessMs: 300_000, borrowBpsPerDay: 5, enabled: true },
  { feedId: 3967, maxLeverage: 5, maintMarginBps: 800, openFeeBps: 15, closeFeeBps: 15, liqFeeBps: 100, maxGainBps: 5000, maxOi: 500_000_000_000n, maxStalenessMs: 1_800_000, borrowBpsPerDay: 8, enabled: true },
  { feedId: 3979, maxLeverage: 5, maintMarginBps: 800, openFeeBps: 15, closeFeeBps: 15, liqFeeBps: 100, maxGainBps: 5000, maxOi: 500_000_000_000n, maxStalenessMs: 1_800_000, borrowBpsPerDay: 8, enabled: true },
  { feedId: 3977, maxLeverage: 5, maintMarginBps: 800, openFeeBps: 15, closeFeeBps: 15, liqFeeBps: 100, maxGainBps: 5000, maxOi: 500_000_000_000n, maxStalenessMs: 1_800_000, borrowBpsPerDay: 8, enabled: true },
  { feedId: 3981, maxLeverage: 5, maintMarginBps: 800, openFeeBps: 15, closeFeeBps: 15, liqFeeBps: 100, maxGainBps: 5000, maxOi: 500_000_000_000n, maxStalenessMs: 1_800_000, borrowBpsPerDay: 8, enabled: true },
];

/**
 * Validity bounds for a priced transaction at wall-clock `now` (POSIX ms).
 * The validator requires both bounds, (upper − lower) ≤ the market's staleness
 * limit, the price fresh at the upper bound, and the price at most 60 s after the
 * lower bound. Bounds sit on whole seconds (slot starts), so the times the script
 * sees equal these exactly (`opened_at`, the borrow fee); the lower bound keeps
 * 5 s of slack so a price stamped within the current second still passes.
 * Public networks: 100 s for the wallet to sign and the tx to land, inside the
 * 2 min a signed quote stays valid (QUOTE_TTL_MS); a devnet has a short horizon.
 */
export function validityBounds(now: number, publicNetwork: boolean) {
  const s = Math.floor(now / 1000) * 1000;
  return publicNetwork ? { from: s - 55_000, until: s + 100_000 } : { from: s - 25_000, until: s + 60_000 };
}

export type Deployment = {
  networkId: 0 | 1;
  stable: { policyId: string; assetName: string; keyHash: string };
  settings: { policyId: string; address: string };
  pool: { seed: OutRef; policyId: string; address: string; refScript: OutRef };
  oracle: OracleSource;
  config: PraetorConfig;
};

export type PraetorProvider = IFetcher & ISubmitter;

export type PoolState = { utxo: UTxO; datum: PoolDatum; stable: bigint };
export type PositionState = { utxo: UTxO; datum: PositionDatum };

const quantity = (u: UTxO, unit: string): bigint =>
  BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");

const ref = (u: UTxO): OutRef => ({ txHash: u.input.txHash, outputIndex: u.input.outputIndex });

/** Long minus short open interest of one market. */
export function skewOf(oi: PoolDatum["oi"], feedId: number): bigint {
  const e = oi.find((x) => x.feedId === feedId);
  return e ? e.long - e.short : 0n;
}

function bumpOi(pd: PoolDatum, feedId: number, side: Side, delta: bigint): PoolDatum["oi"] {
  const bump = (e: PoolDatum["oi"][number]) =>
    side === "long" ? { ...e, long: e.long + delta } : { ...e, short: e.short + delta };
  return pd.oi.some((e) => e.feedId === feedId)
    ? pd.oi.map((e) => (e.feedId === feedId ? bump(e) : e))
    : [...pd.oi, bump({ feedId, long: 0n, short: 0n, anchor: 0n })];
}

/** The skew a closed market prices from: the skew after its last live trade. */
const anchorOf = (oi: PoolDatum["oi"], feedId: number) => oi.find((e) => e.feedId === feedId)?.anchor ?? 0n;

/** After a live trade the market's skew becomes its anchor. */
const reAnchor = (oi: PoolDatum["oi"], feedId: number) => oi.map((e) => (e.feedId === feedId ? { ...e, anchor: e.long - e.short } : e));

export function praetorScriptCbor(seed: OutRef, settingsPolicy: string, oracle: OracleSource, stable: { policyId: string; assetName: string }): string {
  return applyParamsToScript(
    praetorCode(),
    [outRefToData(seed), settingsPolicy, oracleToParam(oracle), { alternative: 0, fields: [stable.policyId, stable.assetName] }],
    "Mesh",
  );
}

function oracleToParam(o: OracleSource) {
  // Same encoding as data.ts `oracleToData`, inlined to keep params explicit.
  return o.kind === "pyth"
    ? { alternative: 0, fields: [o.policy] }
    : { alternative: 1, fields: [o.vk] };
}

export class Praetor {
  readonly deployment: Deployment;
  private readonly provider: PraetorProvider;
  private readonly wallet: TxWallet;
  private readonly builder: TxBuilder;
  private readonly network: NetworkInput;
  private readonly clock: () => number;
  private readonly isPending: (ref: string) => boolean;
  private readonly pollMs: number;
  private readonly pendingTimeoutMs: number;

  /**
   * `isPending(ref)` marks outputs ("txHash#index") spent by transactions that
   * were submitted but may not be indexed yet: the builder never selects them,
   * and waits for the pool output that replaces a pending one. Chained actions
   * otherwise build on a stale provider view and fail with "inputs are spent".
   */
  constructor(input: {
    provider: PraetorProvider;
    network: NetworkInput;
    wallet: TxWallet;
    deployment: Deployment;
    isPending?: (ref: string) => boolean;
    pollMs?: number;
    pendingTimeoutMs?: number;
    /** Wall clock in POSIX ms (tests pin it to know the exact validity bounds). */
    clock?: () => number;
  }) {
    this.clock = input.clock ?? Date.now;
    this.network = input.network;
    this.isPending = input.isPending ?? (() => false);
    this.pollMs = input.pollMs ?? 3_000;
    this.pendingTimeoutMs = input.pendingTimeoutMs ?? 90_000;
    this.provider = input.provider;
    this.wallet = input.wallet;
    this.deployment = input.deployment;
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
  }

  // ---------------------------------------------------------------- units

  get stableUnit() {
    return this.deployment.stable.policyId + this.deployment.stable.assetName;
  }
  get poolUnit() {
    return this.deployment.pool.policyId + POOL_NFT;
  }
  get lpUnit() {
    return this.deployment.pool.policyId + LP_TOKEN;
  }
  market(feedId: number): Market {
    const m = this.deployment.config.markets.find((x) => x.feedId === feedId);
    if (!m) throw new Error(`feed ${feedId} is not a Praetor market`);
    return m;
  }

  // ---------------------------------------------------------------- reads

  private async scriptUtxos(): Promise<UTxO[]> {
    return this.provider.fetchAddressUTxOs(this.deployment.pool.address);
  }

  async readPool(): Promise<PoolState> {
    const utxo = (await this.scriptUtxos()).find((u) => quantity(u, this.poolUnit) === 1n);
    if (!utxo?.output.plutusData) throw new Error("pool UTxO not found");
    return {
      utxo,
      datum: poolDatumFromJson(deserializeDatum(utxo.output.plutusData)),
      stable: quantity(utxo, this.stableUnit),
    };
  }

  /** The current pool, waiting while the indexed one is spent by a pending transaction. */
  async livePool(): Promise<PoolState> {
    const deadline = Date.now() + this.pendingTimeoutMs;
    for (;;) {
      const pool = await this.readPool();
      if (!this.isPending(`${pool.utxo.input.txHash}#${pool.utxo.input.outputIndex}`)) return pool;
      if (Date.now() > deadline) throw new Error("The pool is still settling the previous transaction. Try again in a few seconds.");
      await new Promise((r) => setTimeout(r, this.pollMs));
    }
  }

  /** Build options shared by every Praetor transaction. */
  private opts() {
    return { payer: this.wallet, canSelect: (u: { txHash: string; outputIndex: number }) => !this.isPending(`${u.txHash}#${u.outputIndex}`) };
  }

  async positions(owner?: string): Promise<PositionState[]> {
    const out: PositionState[] = [];
    for (const u of await this.scriptUtxos()) {
      if (!u.output.plutusData || !this.holdsPositionNft(u)) continue;
      // Anyone can send a UTxO to the script address; a bad datum must not break every read.
      let datum: PositionDatum;
      try {
        const json = deserializeDatum(u.output.plutusData);
        if (datumKind(json) !== "position") continue;
        datum = positionDatumFromJson(json);
      } catch {
        continue;
      }
      if (!owner || datum.owner === owner) out.push({ utxo: u, datum });
    }
    return out;
  }

  /** A real position holds exactly one token of the pool policy: its NFT, named by a 32-byte tx id. */
  private holdsPositionNft(u: UTxO): boolean {
    const own = u.output.amount.filter((a) => a.unit.startsWith(this.deployment.pool.policyId));
    return own.length === 1 && own[0].quantity === "1" && own[0].unit.length === this.deployment.pool.policyId.length + 64;
  }

  private async settingsUtxo(): Promise<UTxO> {
    const unit = this.deployment.settings.policyId + SETTINGS_TOKEN_NAME;
    const utxos = await this.provider.fetchAddressUTxOs(this.deployment.settings.address);
    const u = utxos.find((x) => quantity(x, unit) === 1n);
    if (!u) throw new Error("settings UTxO not found");
    return u;
  }

  private async refScript() {
    const [u] = await this.provider.fetchUTxOs(
      this.deployment.pool.refScript.txHash,
      this.deployment.pool.refScript.outputIndex,
    );
    if (!u) throw new Error("reference script UTxO not found");
    return { reference: u, version: PLUTUS };
  }

  async ownerKeyHash(): Promise<string> {
    return deserializeAddress(await this.wallet.getChangeAddress()).pubKeyHash;
  }

  // ---------------------------------------------------------------- shared parts

  private async poolParts(pool: PoolState, action: PoolAction, price: SignedPrice | null, next: PoolDatum, stableOut: bigint) {
    const script = await this.refScript();
    return [
      spend.plutus({
        utxo: pool.utxo,
        script,
        redeemer: { data: poolSpendRedeemer(action, price) },
        datum: "inline",
        label: "pool-in",
      }),
      referenceInput({ utxo: await this.settingsUtxo() }),
      output({
        address: this.deployment.pool.address,
        // The validator requires the pool to keep at least its lovelace.
        value: { lovelace: quantity(pool.utxo, "lovelace"), [this.stableUnit]: stableOut, [this.poolUnit]: 1n },
        datum: { type: "inline", data: poolDatumToData(next) },
        label: "pool",
      }),
    ];
  }

  private stableOutput(address: string, amount: bigint, tag: OutRef, label: string) {
    return amount > 0n
      ? [output({ address, value: { [this.stableUnit]: amount }, datum: { type: "inline", data: outRefToData(tag) }, label })]
      : [];
  }

  /**
   * Validity window. Public networks get 10 minutes for the tx to propagate and
   * land; a local devnet (a customNetwork object) has a short time horizon.
   */
  /** Validity bounds the next open/close/liquidate is built with. */
  bounds() {
    return validityBounds(this.clock(), typeof this.network === "string");
  }

  // ---------------------------------------------------------------- LP

  async deposit(amount: bigint) {
    const pool = await this.livePool();
    const nav = pool.stable + pool.datum.reserved;
    const shares = pool.datum.shares === 0n ? amount : (amount * pool.datum.shares) / nav;
    const script = await this.refScript();
    return this.builder.build(
      [
        ...(await this.poolParts(pool, { kind: "deposit", amount }, null, { ...pool.datum, shares: pool.datum.shares + shares }, pool.stable + amount)),
        mint.plutus({ script, policyId: this.deployment.pool.policyId, redeemer: { data: poolOpRedeemer() }, assets: { [LP_TOKEN]: shares } }),
      ],
      this.opts(),
    );
  }

  async withdraw(shares: bigint) {
    const pool = await this.livePool();
    const nav = pool.stable + pool.datum.reserved;
    const pay = (shares * nav) / pool.datum.shares;
    const script = await this.refScript();
    return this.builder.build(
      [
        ...(await this.poolParts(pool, { kind: "withdraw", shares }, null, { ...pool.datum, shares: pool.datum.shares - shares }, pool.stable - pay)),
        mint.plutus({ script, policyId: this.deployment.pool.policyId, redeemer: { data: poolOpRedeemer() }, assets: { [LP_TOKEN]: -shares } }),
      ],
      this.opts(),
    );
  }

  // ---------------------------------------------------------------- trading

  async open(p: { feedId: number; side: Side; margin: bigint; leverage: number; quote: Quote }) {
    const market = this.market(p.feedId);
    const cfg = this.deployment.config;
    const pool = await this.livePool();
    const price = await p.quote(ref(pool.utxo));
    if (price.feedId !== p.feedId) throw new Error("quote is for another market");
    if (price.closed && p.leverage > closedLeverage(market.maxLeverage)) {
      throw new Error(`While the exchange is closed, leverage goes up to ${closedLeverage(market.maxLeverage)}x`);
    }
    const owner = await this.ownerKeyHash();
    const notional = p.margin * BigInt(p.leverage);
    const reserve = bps(notional, market.maxGainBps);
    // closed exchange: the after-hours fee, and the entry comes from the pool's skew (spec §15)
    const fee = bps(notional, price.closed ? closedFeeBps(market.openFeeBps, market.maxLeverage) : market.openFeeBps);
    const treasuryCut = bps(fee, cfg.protocolFeeShareBps);
    const window = this.bounds();
    const bumped = bumpOi(pool.datum, p.feedId, p.side, notional);
    const nextOi = price.closed ? bumped : reAnchor(bumped, p.feedId);
    const close = { mantissa: price.mantissa, expo: price.expo };
    const position: PositionDatum = {
      owner,
      feedId: p.feedId,
      side: p.side,
      entry: price.closed ? skewPrice(close, skewOf(pool.datum.oi, p.feedId), skewOf(nextOi, p.feedId), anchorOf(pool.datum.oi, p.feedId), market.maxLeverage, market.maxOi, p.side === "long") : close,
      notional,
      margin: p.margin,
      reserve,
      maintMarginBps: market.maintMarginBps,
      closeFeeBps: market.closeFeeBps,
      liqFeeBps: market.liqFeeBps,
      maxStalenessMs: market.maxStalenessMs,
      borrowBpsPerDay: market.borrowBpsPerDay,
      openedAt: BigInt(window.from),
    };
    const next: PoolDatum = { ...pool.datum, reserved: pool.datum.reserved + reserve, oi: nextOi };
    const positionName = pool.utxo.input.txHash;
    const script = await this.refScript();
    return this.builder.build(
      [
        ...(await this.poolParts(pool, { kind: "open", feedId: p.feedId, side: p.side, margin: p.margin, leverage: p.leverage, owner }, price, next, pool.stable - reserve + fee - treasuryCut)),
        mint.plutus({ script, policyId: this.deployment.pool.policyId, redeemer: { data: poolOpRedeemer() }, assets: { [positionName]: 1n } }),
        output({
          address: this.deployment.pool.address,
          value: { [this.stableUnit]: p.margin + reserve, [this.deployment.pool.policyId + positionName]: 1n },
          datum: { type: "inline", data: positionDatumToData(position) },
          label: "position",
        }),
        ...this.stableOutput(cfg.treasury, treasuryCut, ref(pool.utxo), "treasury"),
        guard.pubKey({ keyHash: owner }),
        validity(window),
      ],
      this.opts(),
    );
  }

  private async settle(position: UTxO, quote: Quote, kind: "close" | "liquidate", payTo?: string) {
    const cfg = this.deployment.config;
    const pool = await this.livePool();
    const ps = positionDatumFromJson(deserializeDatum(position.output.plutusData!));
    const price = await quote(ref(pool.utxo));
    if (price.feedId !== ps.feedId) throw new Error("quote is for another market");
    if (price.closed && kind === "liquidate") throw new Error("The exchange is closed. Liquidations wait for it to reopen.");
    const window = this.bounds();
    const bumped = bumpOi(pool.datum, ps.feedId, ps.side, -ps.notional);
    const settledOi = price.closed ? bumped : reAnchor(bumped, ps.feedId);
    // closed exchange: the exit comes from the skew this close leaves behind, at the after-hours fee (spec §15)
    const close = { mantissa: price.mantissa, expo: price.expo };
    const m = this.market(ps.feedId);
    const exit = price.closed
      ? skewPrice(close, skewOf(pool.datum.oi, ps.feedId), skewOf(settledOi, ps.feedId), anchorOf(pool.datum.oi, ps.feedId), m.maxLeverage, m.maxOi, ps.side === "short")
      : close;
    const closeFeeBps = price.closed ? closedFeeBps(ps.closeFeeBps, m.maxLeverage) : ps.closeFeeBps;
    // price PnL capped at the reserve, minus the borrow fee accrued up to the upper bound, as the validator counts it
    const gain = pnl(ps.side, ps.notional, ps.entry, exit);
    const move = (gain < ps.reserve ? gain : ps.reserve) - borrowFee(ps.notional, ps.borrowBpsPerDay, ps.openedAt, BigInt(window.until));
    const tag = ref(position);
    const ownerAddress = serializeAddressObj(pubKeyAddress(ps.owner), this.deployment.networkId);
    let toPool: bigint;
    let extra: ReturnType<typeof output>[] = [];
    if (kind === "close") {
      const [toTrader, feeTaken, back] = settleClose(ps.margin, ps.reserve, move, bps(ps.notional, closeFeeBps));
      const treasuryCut = bps(feeTaken, cfg.protocolFeeShareBps);
      toPool = back + feeTaken - treasuryCut;
      extra = [
        ...this.stableOutput(await this.wallet.getChangeAddress(), toTrader, tag, "owner"),
        ...this.stableOutput(cfg.treasury, treasuryCut, tag, "treasury"),
      ];
    } else {
      const [toTrader, toLiquidator, back] = settleLiquidation(ps.margin, ps.reserve, move, bps(ps.notional, ps.closeFeeBps), bps(ps.notional, ps.liqFeeBps));
      toPool = back;
      extra = [
        // the trader also gets back the min-ADA they locked in the position (the validator doesn't force this)
        output({
          address: ownerAddress,
          value: { lovelace: quantity(position, "lovelace"), ...(toTrader > 0n ? { [this.stableUnit]: toTrader } : {}) },
          datum: { type: "inline", data: outRefToData(tag) },
          label: "owner",
        }),
        // the liquidator's fee is unconstrained on chain: by default it lands in the change, or goes where asked
        ...(payTo ? this.stableOutput(payTo, toLiquidator, tag, "liquidator") : []),
      ];
    }
    const next: PoolDatum = { ...pool.datum, reserved: pool.datum.reserved - ps.reserve, oi: settledOi };
    const positionName = position.output.amount.find((a) => a.unit.startsWith(this.deployment.pool.policyId))!.unit.slice(56);
    const script = await this.refScript();
    return this.builder.build(
      [
        ...(await this.poolParts(pool, { kind }, price, next, pool.stable + toPool)),
        spend.plutus({ utxo: position, script, redeemer: { data: positionSpendRedeemer() }, datum: "inline", label: "position-in" }),
        mint.plutus({ script, policyId: this.deployment.pool.policyId, redeemer: { data: poolOpRedeemer() }, assets: { [positionName]: -1n } }),
        ...extra,
        ...(kind === "close" ? [guard.pubKey({ keyHash: ps.owner })] : []),
        validity(window),
      ],
      this.opts(),
    );
  }

  close(position: UTxO, quote: Quote) {
    return this.settle(position, quote, "close");
  }

  /** `payTo` sends the liquidator fee to another address (a keeper signs and pays, someone else earns). */
  liquidate(position: UTxO, quote: Quote, payTo?: string) {
    return this.settle(position, quote, "liquidate", payTo);
  }

  /** Mint test stablecoin to `to` (deployer wallet only: the policy is its key). */
  async faucet(amount: bigint, to: string) {
    return this.builder.build(
      [
        mint.native({ script: stableScript(this.deployment.stable.keyHash), assets: { [this.deployment.stable.assetName]: amount } }),
        output({ address: to, value: { [this.stableUnit]: amount } }),
      ],
      this.opts(),
    );
  }

  // ---------------------------------------------------------------- deploy

  static async deploy(o: {
    provider: PraetorProvider;
    network: NetworkInput;
    wallet: TxWallet;
    oracle: OracleSource;
    markets: Market[];
    initialLiquidity: bigint;
    faucetSupply: bigint;
    applyDelayMs: number;
    networkId?: 0 | 1;
    treasury?: string;
    onTx: (txHash: string) => Promise<unknown>;
  }): Promise<Deployment> {
    const networkId = o.networkId ?? 0;
    const builder = new TxBuilder({ network: o.network, provider: o.provider });
    const me = await o.wallet.getChangeAddress();
    const keyHash = deserializeAddress(me).pubKeyHash;
    const send = async (built: { sign(): Promise<unknown>; submit(): Promise<unknown>; txHash: string }) => {
      await built.sign();
      await built.submit();
      await o.onTx(built.txHash);
      return built.txHash;
    };

    // 1. Test stablecoin minted to the deployer, plus two pure-ADA outputs that
    //    become the one-shot seeds of the Settings NFT and of the pool.
    const stablePolicy = resolveNativeScriptHash(stableScript(keyHash));
    const seedLovelace = 5_000_000n;
    const mintTx = await send(
      await builder.build(
        [
          mint.native({ script: stableScript(keyHash), assets: { [STABLE_NAME]: o.faucetSupply, [STABLE_REF]: 1n } }),
          output({ address: me, value: { [stablePolicy + STABLE_NAME]: o.faucetSupply } }),
          // CIP-68 reference NFT, locked forever: wallets read name/ticker/decimals/logo from it
          output({
            address: refLockAddress(networkId),
            value: { [stablePolicy + STABLE_REF]: 1n },
            datum: { type: "inline", data: cip68Datum(STABLE_METADATA) },
          }),
          output({ address: me, value: { lovelace: seedLovelace }, label: "settings-seed" }),
          output({ address: me, value: { lovelace: seedLovelace }, label: "pool-seed" }),
        ],
        { payer: o.wallet },
      ),
    );

    // 2. ContractsLibrary Settings instance holding the PraetorConfig.
    const config: PraetorConfig = {
      treasury: o.treasury ?? me,
      protocolFeeShareBps: 2000,
      minMargin: 10_000_000n,
      markets: o.markets,
    };
    const seeds = (await o.provider.fetchUTxOs(mintTx)).filter(
      (u) => u.output.amount.length === 1 && BigInt(u.output.amount[0].quantity) === seedLovelace,
    );
    if (seeds.length < 2) throw new Error("seed outputs of the first deploy transaction not found");
    const [settingsSeed, poolSeed] = seeds;
    const auth = { kind: "key" as const, hash: keyHash };
    const sScript = settingsScript({ seedUtxo: settingsSeed.input, proposeAuth: auth, applyAuth: auth, applyDelay: o.applyDelayMs, settingsTokenName: SETTINGS_TOKEN_NAME });
    await send(
      await builder.build(
        launchParts({ script: sScript, seedUtxo: settingsSeed, datum: { current: configToData(config), next: null, nextApply: null }, applyAuth: auth, networkId, minUtxoLovelace: 5_000_000n }),
        { payer: o.wallet, canSelect: (u) => !(u.txHash === poolSeed.input.txHash && u.outputIndex === poolSeed.input.outputIndex) },
      ),
    );
    const settingsPolicy = resolveScriptHash(sScript.code, sScript.version);

    // 3. The parameterised praetor validator, published as a reference script.
    const seed = ref(poolSeed);
    const code = praetorScriptCbor(seed, settingsPolicy, o.oracle, { policyId: stablePolicy, assetName: STABLE_NAME });
    const policyId = resolveScriptHash(code, PLUTUS);
    const poolAddress = builder.scriptAddress({ code, version: PLUTUS });
    // a clean 100 ADA input for it: the script nearly fills the 16 KB limit, so the change can't carry the wallet's other tokens
    const notSeed = (u: { txHash: string; outputIndex: number }) => !(u.txHash === seed.txHash && u.outputIndex === seed.outputIndex);
    await send(await builder.build([output({ address: await o.wallet.getChangeAddress(), value: { lovelace: 100_000_000n } })], { payer: o.wallet, canSelect: notSeed }));
    const refTx = await send(
      await builder.build([output({ address: refLockAddress(networkId), value: {}, scriptRef: { code, version: PLUTUS }, label: "ref" })], {
        payer: o.wallet,
        canSelect: (u) => notSeed(u) && Object.keys(u.value).every((unit) => unit === "lovelace"),
      }),
    );
    const refOutputs = await o.provider.fetchUTxOs(refTx);
    const refUtxo = refOutputs.find((u) => u.output.scriptRef);
    if (!refUtxo) throw new Error("reference script output not found");

    const deployment: Deployment = {
      networkId,
      stable: { policyId: stablePolicy, assetName: STABLE_NAME, keyHash },
      settings: { policyId: settingsPolicy, address: settingsScriptAddress(sScript, networkId) },
      pool: { seed, policyId, address: poolAddress, refScript: ref(refUtxo) },
      oracle: o.oracle,
      config,
    };

    // 4. Launch the pool: spend the seed, mint POOL + initial LP shares.
    const praetor = new Praetor({ provider: o.provider, network: o.network, wallet: o.wallet, deployment });
    const settingsUtxo = await praetor.settingsUtxo();
    await send(
      await builder.build(
        [
          spend.pubKey({ utxo: poolSeed }),
          referenceInput({ utxo: settingsUtxo }),
          mint.plutus({
            script: { reference: refUtxo, version: PLUTUS },
            policyId,
            redeemer: { data: launchPoolRedeemer() },
            assets: { [POOL_NFT]: 1n, [LP_TOKEN]: o.initialLiquidity, [LP_REF]: 1n },
          }),
          output({
            address: refLockAddress(networkId),
            value: { [policyId + LP_REF]: 1n },
            datum: { type: "inline", data: cip68Datum(LP_METADATA) },
          }),
          output({
            address: poolAddress,
            // 5 ADA so the pool datum can grow (open-interest entries) without
            // ever needing more lovelace than it holds.
            value: { lovelace: 5_000_000n, [stablePolicy + STABLE_NAME]: o.initialLiquidity, [policyId + POOL_NFT]: 1n },
            datum: { type: "inline", data: poolDatumToData({ shares: o.initialLiquidity, reserved: 0n, oi: [] }) },
          }),
        ],
        { payer: o.wallet },
      ),
    );
    return deployment;
  }
}

/**
 * Where the reference script lives: a native script that is only valid before
 * slot 0, so nobody (not even the deployer) can ever spend the reference UTxO.
 */
export const REF_LOCK: NativeScript = { type: "before", slot: "0" };

export function refLockAddress(networkId: 0 | 1 = 0): string {
  return resolveNativeScriptAddress(REF_LOCK, networkId);
}

/** Publish the praetor reference script again (to the unspendable lock address). */
export async function publishReference(o: { builder: TxBuilder; wallet: TxWallet; deployment: Deployment }) {
  const code = praetorScriptCbor(o.deployment.pool.seed, o.deployment.settings.policyId, o.deployment.oracle, o.deployment.stable);
  if (resolveScriptHash(code, PLUTUS) !== o.deployment.pool.policyId) throw new Error("script does not match the deployment");
  return o.builder.build([output({ address: refLockAddress(o.deployment.networkId), value: {}, scriptRef: { code, version: PLUTUS } })], { payer: o.wallet });
}

export function stableScript(keyHash: string): NativeScript {
  return { type: "sig", keyHash };
}

/** JSON-safe form of a deployment (bigints as strings), and back. */
export function deploymentToJson(d: Deployment): string {
  return JSON.stringify(d, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2);
}

export function deploymentFromJson(s: string): Deployment {
  const d = JSON.parse(s);
  d.config.minMargin = BigInt(d.config.minMargin);
  for (const m of d.config.markets) m.maxOi = BigInt(m.maxOi);
  return d as Deployment;
}
