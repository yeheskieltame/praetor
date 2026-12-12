import { canonicalAddress } from "praetor-off-chain/node";

import { drip, errorJson, FAUCET_AMOUNT, json } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Sends 1,000 test tUSD to the connected wallet. */
export async function POST(request: Request) {
  try {
    const { address } = await request.json();
    const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0] ?? "local";
    return json({ txHash: await drip(canonicalAddress(String(address)), ip.trim()), amount: FAUCET_AMOUNT });
  } catch (e) {
    return errorJson(e);
  }
}
