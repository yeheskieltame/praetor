// Prints a deterministic Ed25519 test vector for the on-chain oracle tests.
// The message layout must match `praetor/oracle.price_message` exactly:
//   "PRAETOR1" ‖ u32(feed_id) ‖ u64(mantissa + 2^63) ‖ u8(expo + 128) ‖ u64(timestamp_ms)
// Usage: node scripts/sign-vector.mjs [feed_id mantissa expo timestamp_ms]
import { createPrivateKey, createPublicKey, sign } from "node:crypto";

export function priceMessage(feedId, mantissa, expo, timestampMs) {
  const buf = Buffer.alloc(8 + 4 + 8 + 1 + 8);
  buf.write("PRAETOR1", 0, "ascii");
  buf.writeUInt32BE(feedId, 8);
  buf.writeBigUInt64BE(BigInt(mantissa) + (1n << 63n), 12);
  buf.writeUInt8(expo + 128, 20);
  buf.writeBigUInt64BE(BigInt(timestampMs), 21);
  return buf;
}

const PKCS8_ED25519_PREFIX = "302e020100300506032b657004220420";

export function keyFromSeed(seedHex) {
  const key = createPrivateKey({
    key: Buffer.from(PKCS8_ED25519_PREFIX + seedHex, "hex"),
    format: "der",
    type: "pkcs8",
  });
  const vk = createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32);
  return { key, vk: vk.toString("hex") };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [feedId, mantissa, expo, ts] = process.argv.slice(2).map(Number);
  const msg = priceMessage(feedId || 3153, mantissa || 412345, expo || -2, ts || 1_765_400_000_000);
  const { key, vk } = keyFromSeed("01".repeat(32));
  console.log(JSON.stringify({ vk, msg: msg.toString("hex"), sig: sign(null, msg, key).toString("hex") }, null, 2));
}
