import { addWitnesses } from "praetor-off-chain/node";

import { chain, errorJson, json, markSubmitted } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Adds the browser wallet's witness set and submits. */
export async function POST(request: Request) {
  try {
    const { tx, witness } = await request.json();
    const signed = await addWitnesses(String(tx), String(witness));
    const txHash = await chain().submitTx(signed);
    markSubmitted(txHash);
    return json({ txHash });
  } catch (e) {
    return errorJson(e);
  }
}
