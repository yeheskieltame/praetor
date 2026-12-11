// Liquidation math over the Praetor app's /api/state, mirroring the validator:
//   liquidatable  ⇔ margin + pnl ≤ notional × maint_bps
//   liquidator fee = min(notional × liq_fee_bps, clamp(margin + pnl, 0, margin + reserve))
// (on-chain/lib/praetor/math.ak: is_liquidatable, settle_liquidation)

type Price = { mantissa: string; expo: number };
export type ApiPosition = { ref: string; owner: string; feedId: number; side: "long" | "short"; entry: Price; notional: string; margin: string; reserve: string; maintMarginBps: number };
export type ApiMarket = { feedId: number; liqFeeBps: number; info: { name: string } | null; quote: { price: (Price & { timestampMs: string }) | null } };

const TUSD = 1_000_000;
const priceOf = (p: Price) => Number(p.mantissa) * 10 ** p.expo;
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export type Assessment = {
  ref: string;
  market: string;
  side: "long" | "short";
  owner: string;
  sizeTusd: number;
  marginTusd: number;
  entry: number;
  mark: number | null;
  pnlTusd: number | null;
  /** Share of the margin cushion left before liquidation: 1 = untouched, 0 = liquidatable. */
  health: number;
  liquidationPrice: number;
  /** How far the price still has to move to reach liquidation, as a fraction of the mark. */
  distance: number | null;
  liquidatable: boolean;
  /** tUSD the liquidator would receive at the current mark. */
  feeTusd: number;
};

export function assess(p: ApiPosition, markets: ApiMarket[]): Assessment {
  const m = markets.find((x) => x.feedId === p.feedId);
  const notional = Number(p.notional) / TUSD;
  const margin = Number(p.margin) / TUSD;
  const reserve = Number(p.reserve) / TUSD;
  const entry = priceOf(p.entry);
  const mark = m?.quote.price ? priceOf(m.quote.price) : null;
  const maint = (notional * p.maintMarginBps) / 10_000;
  const raw = mark === null ? null : ((p.side === "long" ? mark - entry : entry - mark) / entry) * notional;
  const equity = raw === null ? null : Math.max(0, Math.min(margin + raw, margin + reserve));
  const room = (margin - maint) / notional;
  const liquidationPrice = p.side === "long" ? entry * (1 - room) : entry * (1 + room);
  const liquidatable = raw !== null && margin + raw <= maint;
  const health = equity === null ? 1 : Math.max(0, Math.min(1, (equity - maint) / (margin - maint)));
  const fee = (notional * (m?.liqFeeBps ?? 0)) / 10_000;
  return {
    ref: p.ref,
    market: m?.info?.name ?? `feed ${p.feedId}`,
    side: p.side,
    owner: p.owner,
    sizeTusd: round(notional),
    marginTusd: round(margin),
    entry: round(entry, 6),
    mark: mark === null ? null : round(mark, 6),
    pnlTusd: raw === null ? null : round(Math.max(-margin, Math.min(raw, reserve))),
    health: round(health, 4),
    liquidationPrice: round(liquidationPrice, 6),
    distance: mark === null ? null : round(Math.abs(liquidationPrice - mark) / mark, 4),
    liquidatable,
    feeTusd: round(equity === null ? 0 : Math.min(fee, equity)),
  };
}

/** Every open position, the closest to liquidation first. */
export function rank(positions: ApiPosition[], markets: ApiMarket[]): Assessment[] {
  return positions.map((p) => assess(p, markets)).sort((a, b) => a.health - b.health);
}
