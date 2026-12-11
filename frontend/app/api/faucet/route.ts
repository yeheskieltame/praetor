import { bech32FromHex } from "praetor-off-chain/node";

import { drip, errorJson, FAUCET_AMOUNT, json } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Sends 1,000 test tUSD to the connected wallet. */
export async function POST(request: Request) {
  try {
    const { address } = await request.json();
    const bech = String(address).startsWith("addr") ? String(address) : bech32FromHex(String(address));
    return json({ txHash: await drip(bech), amount: FAUCET_AMOUNT });
  } catch (e) {
    return errorJson(e);
  }
}
