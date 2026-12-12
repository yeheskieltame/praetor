import { bech32FromHex } from "praetor-off-chain/node";

import { errorJson, json, praetorFor, quoteFor, rememberBuilt } from "@/lib/server";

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
        if (!Number.isInteger(Number(body.leverage)) || Number(body.leverage) < 1) throw new Error("Leverage must be a whole number from 1");
        built = await praetor.open({ feedId, side, margin: units(body.margin), leverage: Number(body.leverage), quote: quoteFor(feedId) });
        break;
      }
      case "close":
      case "liquidate": {
        const p = await position(String(body.ref));
        const quote = quoteFor(p.datum.feedId);
        const payTo = body.payTo ? String(body.payTo) : undefined;
        if (payTo && !/^addr_test1[0-9a-z]{50,}$/.test(payTo)) throw new Error("payTo must be a preprod address (addr_test1...)");
        built = body.action === "close" ? await praetor.close(p.utxo, quote) : await praetor.liquidate(p.utxo, quote, payTo);
        break;
      }
      default:
        throw new Error(`Unknown action ${body.action}`);
    }
    rememberBuilt(built.txHash, built.inputs);
    return json({ tx: built.tx, txHash: built.txHash, fee: built.fee });
  } catch (e) {
    return errorJson(e);
  }
}
