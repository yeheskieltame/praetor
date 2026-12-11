import { history, type Range } from "@/lib/history";
import { errorJson, json } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Candles for the chart: /api/history?feed=3153&range=1D|1W|1M */
export async function GET(request: Request) {
  try {
    const q = new URL(request.url).searchParams;
    const feed = Number(q.get("feed"));
    const range = (["1D", "1W", "1M"].includes(q.get("range") ?? "") ? q.get("range") : "1D") as Range;
    if (!Number.isInteger(feed)) throw new Error("Missing market");
    return json({ feed, range, candles: await history(feed, range) });
  } catch (e) {
    return errorJson(e);
  }
}
