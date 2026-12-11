import { bech32FromHex, DELAYED_FEEDS, maxSourceAgeMs } from "praetor-off-chain/node";

import { change24h, sparkline } from "@/lib/history";
import { MARKETS } from "@/lib/markets";
import { chain, errorJson, getDeployment, json, marketPrice, praetorFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Pool, positions, live prices and (with ?address=) the wallet's balances. */
export async function GET(request: Request) {
  try {
    const d = getDeployment();
    const raw = new URL(request.url).searchParams.get("address") ?? "";
    const address = raw ? (raw.startsWith("addr") ? raw : bech32FromHex(raw)) : "";
    const praetor = await praetorFor(address || d.config.treasury);
    const [pool, positions, prices, changes, sparks] = await Promise.all([
      praetor.readPool(),
      praetor.positions(),
      Promise.all(d.config.markets.map((m) => marketPrice(m.feedId))),
      Promise.all(d.config.markets.map((m) => change24h(m.feedId))),
      Promise.all(d.config.markets.map((m) => sparkline(m.feedId))),
    ]);
    let wallet = null;
    if (address) {
      const utxos = await chain().fetchAddressUTxOs(address);
      const sum = (unit: string) =>
        utxos.reduce((acc, u) => acc + BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0"), 0n);
      wallet = { address, lovelace: sum("lovelace"), stable: sum(praetor.stableUnit), shares: sum(praetor.lpUnit), owner: await praetor.ownerKeyHash() };
    }
    return json({
      network: "preprod",
      poolAddress: d.pool.address,
      settingsPolicy: d.settings.policyId,
      oracle: d.oracle.kind,
      treasury: d.config.treasury,
      protocolFeeShareBps: d.config.protocolFeeShareBps,
      minMargin: d.config.minMargin,
      pool: { stable: pool.stable, ...pool.datum, utxo: `${pool.utxo.input.txHash}#${pool.utxo.input.outputIndex}` },
      positions: positions.map((p) => ({ ref: `${p.utxo.input.txHash}#${p.utxo.input.outputIndex}`, ...p.datum })),
      markets: d.config.markets.map((m, i) => ({ ...m, info: MARKETS[m.feedId] ?? null, quote: prices[i], change24h: changes[i], spark: sparks[i], delayed: DELAYED_FEEDS.has(m.feedId), maxAgeMs: maxSourceAgeMs(m.feedId) })),
      wallet,
    });
  } catch (e) {
    return errorJson(e, 500);
  }
}
