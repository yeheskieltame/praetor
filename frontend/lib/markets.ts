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
  /** Who uses it as a hedge (food markets only) */
  hedge?: string;
  /** Small pictogram shown next to the name */
  icon: string;
};

export const MARKETS: Record<number, MarketInfo> = {
  3967: { icon: "☕", name: "Coffee", group: "Food", unit: "US¢ per lb, arabica", hours: "Exchange hours", digits: 2, hedge: "Cafés and roasters" },
  3979: { icon: "🌾", name: "Wheat", group: "Food", unit: "US¢ per bushel", hours: "Exchange hours", digits: 2, hedge: "Bakeries and noodle makers" },
  3977: { icon: "🍫", name: "Cocoa", group: "Food", unit: "US$ per tonne", hours: "Exchange hours", digits: 0, hedge: "Chocolate and snack makers" },
  3981: { icon: "🐂", name: "Live cattle", group: "Food", unit: "US¢ per lb", hours: "Exchange hours", digits: 2, hedge: "Restaurants and butchers" },
  3153: { icon: "🪙", name: "Gold", group: "Energy & metals", unit: "US$ per troy oz", hours: "24/7", digits: 2 },
  3063: { icon: "🛢️", name: "Crude oil", group: "Energy & metals", unit: "US$ per barrel", hours: "Exchange hours", digits: 2 },
  3290: { icon: "🇺🇸", name: "S&P 500", group: "Indices", unit: "index points", hours: "Exchange hours", digits: 2 },
  3291: { icon: "📈", name: "Nasdaq 100", group: "Indices", unit: "index points", hours: "Exchange hours", digits: 2 },
  1: { icon: "₿", name: "Bitcoin", group: "Crypto", unit: "US$", hours: "24/7", digits: 0 },
  16: { icon: "₳", name: "Cardano", group: "Crypto", unit: "US$", hours: "24/7", digits: 4 },
};

export const GROUPS: Group[] = ["Food", "Energy & metals", "Indices", "Crypto"];
