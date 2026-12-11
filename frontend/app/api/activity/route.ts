import { bech32FromHex } from "praetor-off-chain/node";

import { chain, errorJson, getDeployment, json } from "@/lib/server";

export const dynamic = "force-dynamic";

type Amount = { unit: string; quantity: string };
type TxUtxos = { inputs: { address: string; amount: Amount[] }[]; outputs: { address: string; amount: Amount[] }[] };

const cache = new Map<string, { at: number; data: unknown }>();

/**
 * The wallet's latest transactions, each with its tUSD balance change and whether
 * it touched the Praetor pool: /api/activity?address=<hex or bech32>
 */
export async function GET(request: Request) {
  try {
    const raw = new URL(request.url).searchParams.get("address") ?? "";
    if (!raw) throw new Error("Connect a wallet");
    const address = raw.startsWith("addr") ? raw : bech32FromHex(raw);
    const hit = cache.get(address);
    if (hit && Date.now() - hit.at < 30_000) return json(hit.data);

    const d = getDeployment();
    const stableUnit = d.stable.policyId + d.stable.assetName;
    const provider = chain();
    const txs = (await provider.get(`addresses/${address}/transactions?order=desc&count=8`).catch(() => [])) as { tx_hash: string; block_time: number }[];
    const qty = (xs: Amount[], unit: string) => xs.reduce((a, x) => a + (x.unit === unit ? Number(x.quantity) : 0), 0);

    const items = await Promise.all(
      txs.map(async (t) => {
        const u = (await provider.get(`txs/${t.tx_hash}/utxos`)) as TxUtxos;
        const mine = (side: TxUtxos["inputs"]) => side.filter((o) => o.address === address);
        const delta = (unit: string) => qty(mine(u.outputs).flatMap((o) => o.amount), unit) - qty(mine(u.inputs).flatMap((o) => o.amount), unit);
        const praetor = [...u.inputs, ...u.outputs].some((o) => o.address === d.pool.address);
        return { txHash: t.tx_hash, time: t.block_time, praetor, stable: delta(stableUnit) / 1e6, ada: delta("lovelace") / 1e6 };
      }),
    );
    const data = { items };
    cache.set(address, { at: Date.now(), data });
    return json(data);
  } catch (e) {
    return errorJson(e);
  }
}
