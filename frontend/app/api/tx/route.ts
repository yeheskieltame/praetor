import { bech32FromHex } from "praetor-off-chain/node";

import { errorJson, json, praetorFor, signedPrice } from "@/lib/server";

export const dynamic = "force-dynamic";

const units = (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new Error("Enter an amount greater than zero");
  return BigInt(Math.round(n * 1_000_000));
};

/** Builds an unsigned transaction for the browser wallet to sign. */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const address = String(body.address ?? "");
    if (!address) throw new Error("Connect a wallet first");
    const praetor = await praetorFor(address.startsWith("addr") ? address : bech32FromHex(address));
    const position = async (ref: string) => {
      const p = (await praetor.positions()).find((x) => `${x.utxo.input.txHash}#${x.utxo.input.outputIndex}` === ref);
      if (!p) throw new Error("That position is no longer open");
      return p;
    };
    let built;
    switch (body.action) {
      case "deposit":
        built = await praetor.deposit(units(body.amount));
        break;
      case "withdraw":
        built = await praetor.withdraw(units(body.shares));
        break;
      case "open": {
        const feedId = Number(body.feedId);
        const side = body.side === "short" ? "short" : "long";
        const price = await signedPrice(feedId);
        built = await praetor.open({ feedId, side, margin: units(body.margin), leverage: Number(body.leverage), price });
        break;
      }
      case "close":
      case "liquidate": {
        const p = await position(String(body.ref));
        const price = await signedPrice(p.datum.feedId);
        built = body.action === "close" ? await praetor.close(p.utxo, price) : await praetor.liquidate(p.utxo, price);
        break;
      }
      default:
        throw new Error(`Unknown action ${body.action}`);
    }
    return json({ tx: built.tx, txHash: built.txHash, fee: built.fee });
  } catch (e) {
    return errorJson(e);
  }
}
