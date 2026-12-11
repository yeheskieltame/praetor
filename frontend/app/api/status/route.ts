import { chain, errorJson, json } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Whether a submitted transaction is on-chain yet (its outputs are indexed). */
export async function GET(request: Request) {
  try {
    const hash = new URL(request.url).searchParams.get("tx") ?? "";
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("Missing transaction hash");
    const confirmed = await chain()
      .fetchUTxOs(hash)
      .then((u) => u.length > 0)
      .catch(() => false);
    return json({ confirmed });
  } catch (e) {
    return errorJson(e);
  }
}
