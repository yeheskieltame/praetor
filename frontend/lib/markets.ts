// What a person sees for each Pyth Lazer feed id listed in the Praetor config.

export type Group = "Food" | "Energy & metals" | "Indices" | "Crypto";

export type MarketInfo = {
  name: string;
  group: Group;
  /** How the quoted price reads, e.g. "US¢ per lb" */
  unit: string;
  /** When the market trades */
  hours: "24/7" | "Exchange hours";
  /** Decimals shown for the price */
  digits: number;
  /** Producers who sell it and can hedge by going short (food markets only) */
  hedge?: string;
  /** Round market logo (TradingView symbol logos, self-hosted under /markets) */
  icon: string;
};

/** Painted scene for a market (public/art), named like its logo. */
export const artOf = (m: MarketInfo) => m.icon.replace("/markets/", "/art/").replace(".svg", ".webp");

export const MARKETS: Record<number, MarketInfo> = {
  3967: { icon: "/markets/coffee.svg", name: "Coffee", group: "Food", unit: "US¢ per lb, arabica", hours: "Exchange hours", digits: 2, hedge: "Coffee cooperatives and exporters" },
  3979: { icon: "/markets/wheat.svg", name: "Wheat", group: "Food", unit: "US¢ per bushel", hours: "Exchange hours", digits: 2, hedge: "Grain growers and cooperatives" },
  3977: { icon: "/markets/cocoa.svg", name: "Cocoa", group: "Food", unit: "US$ per tonne", hours: "Exchange hours", digits: 0, hedge: "Cocoa cooperatives and exporters" },
  3981: { icon: "/markets/cattle.svg", name: "Live cattle", group: "Food", unit: "US¢ per lb", hours: "Exchange hours", digits: 2, hedge: "Cattle ranchers" },
  3153: { icon: "/markets/gold.svg", name: "Gold", group: "Energy & metals", unit: "US$ per troy oz", hours: "24/7", digits: 2 },
  3063: { icon: "/markets/oil.svg", name: "Crude oil", group: "Energy & metals", unit: "US$ per barrel", hours: "Exchange hours", digits: 2 },
  3290: { icon: "/markets/sp500.svg", name: "S&P 500", group: "Indices", unit: "index points", hours: "Exchange hours", digits: 2 },
  3291: { icon: "/markets/nasdaq100.svg", name: "Nasdaq 100", group: "Indices", unit: "index points", hours: "Exchange hours", digits: 2 },
  1: { icon: "/markets/btc.svg", name: "Bitcoin", group: "Crypto", unit: "US$", hours: "24/7", digits: 0 },
  16: { icon: "/markets/ada.svg", name: "Cardano", group: "Crypto", unit: "US$", hours: "24/7", digits: 4 },
};

export const GROUPS: Group[] = ["Food", "Energy & metals", "Indices", "Crypto"];
