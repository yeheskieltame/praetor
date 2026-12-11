// Prints a deterministic Ed25519 test vector for the on-chain oracle tests.
// The message layout must match `praetor/oracle.price_message` exactly:
//   "PRAETOR2" ‖ u32(feed_id) ‖ u64(mantissa + 2^63) ‖ u8(expo + 128) ‖ u64(timestamp_ms)
//             ‖ nonce tx id (32 bytes) ‖ u16(nonce output index)
// The nonce is the pool input the price is signed for, so a signature is single-use.
// Usage: node scripts/sign-vector.mjs feed_id mantissa expo timestamp_ms nonce_tx_hex nonce_ix
import { createPrivateKey, createPublicKey, sign } from "node:crypto";

export function priceMessage(feedId, mantissa, expo, timestampMs, nonceTx, nonceIx) {
  const buf = Buffer.alloc(8 + 4 + 8 + 1 + 8 + 32 + 2);
  buf.write("PRAETOR2", 0, "ascii");
  buf.writeUInt32BE(feedId, 8);
  buf.writeBigUInt64BE(BigInt(mantissa) + (1n << 63n), 12);
  buf.writeUInt8(expo + 128, 20);
  buf.writeBigUInt64BE(BigInt(timestampMs), 21);
  Buffer.from(nonceTx, "hex").copy(buf, 29);
  buf.writeUInt16BE(nonceIx, 61);
  return buf;
}

const PKCS8_ED25519_PREFIX = "302e020100300506032b657004220420";

export function keyFromSeed(seedHex) {
  const key = createPrivateKey({ key: Buffer.from(PKCS8_ED25519_PREFIX + seedHex, "hex"), format: "der", type: "pkcs8" });
  const vk = createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32);
  return { key, vk: vk.toString("hex") };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [feedId, mantissa, expo, ts, nonceTx, nonceIx] = process.argv.slice(2);
  const msg = priceMessage(Number(feedId), BigInt(mantissa), Number(expo), BigInt(ts), nonceTx, Number(nonceIx));
  const { key, vk } = keyFromSeed("01".repeat(32));
  console.log(JSON.stringify({ vk, msg: msg.toString("hex"), sig: sign(null, msg, key).toString("hex") }, null, 2));
}
