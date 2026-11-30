import crypto from "node:crypto";
import { config } from "../config";

/** Integrity-protected internal request: HMAC-SHA256 over method, path, timestamp, nonce and the SHA-256 of the exact body
 *  (the body carries the tenant id, so it cannot be altered or replayed). Verified by the AI service. */
export function signedHeaders(method: string, url: string, body = ""): Record<string, string> {
  const ts = Math.floor(Date.now() / 1000).toString();
  const nonce = crypto.randomUUID();
  const path = new URL(url).pathname;
  const canon = [method.toUpperCase(), path, ts, nonce, crypto.createHash("sha256").update(body).digest("hex")].join("\n");
  const sig = crypto.createHmac("sha256", config.INTERNAL_SIGNING_KEY).update(canon).digest("hex");
  return { "x-internal-ts": ts, "x-internal-nonce": nonce, "x-internal-sig": sig };
}
