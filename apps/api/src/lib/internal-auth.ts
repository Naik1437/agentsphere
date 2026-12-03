import crypto from "node:crypto";
import { config } from "../config";

export const kidOf = (key: string) => crypto.createHash("sha256").update(key).digest("hex").slice(0, 8);
const hex = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const canonical = (method: string, path: string, ts: string, nonce: string, tenant: string, body: string) => [method.toUpperCase(), path, ts, nonce, tenant, hex(body)].join("\n");

/** Integrity-protected internal request: HMAC-SHA256 over method, path, timestamp, nonce, the TENANT the request acts for and the SHA-256 of
 *  the exact body. The receiver additionally requires the tenant header to equal any tenant id inside the body. */
// Service bindings can rewrite a routing prefix; sign the logical receiver path when explicitly provided.
export function signedHeaders(method: string, url: string, body = "", tenantId = "-", servicePath?: string): Record<string, string> {
  const ts = Math.floor(Date.now() / 1000).toString();
  const nonce = crypto.randomUUID();
  const sig = crypto.createHmac("sha256", config.INTERNAL_SIGNING_KEY).update(canonical(method, servicePath ?? new URL(url).pathname, ts, nonce, tenantId, body)).digest("hex");
  return { "x-internal-ts": ts, "x-internal-nonce": nonce, "x-internal-sig": sig, "x-internal-tenant": tenantId, "x-internal-kid": kidOf(config.INTERNAL_SIGNING_KEY) };
}

const seen = new Map<string, number>();
/** Verifies an inbound internal request (used by the API's own sandbox receiver). Returns the signed tenant id or null. Accepts the current and previous key. */
export function verifyInternal(headers: Record<string, string | string[] | undefined>, method: string, path: string, rawBody: string): string | null {
  const h = (k: string) => String(headers[k] ?? "");
  const ts = h("x-internal-ts"), nonce = h("x-internal-nonce"), sig = h("x-internal-sig"), tenant = h("x-internal-tenant"), kid = h("x-internal-kid");
  if (!/^\d+$/.test(ts) || nonce.length < 8 || sig.length !== 64 || !tenant) return null;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 60) return null;
  const keys = [config.INTERNAL_SIGNING_KEY, ...(process.env.INTERNAL_SIGNING_KEY_PREVIOUS ? process.env.INTERNAL_SIGNING_KEY_PREVIOUS.split(",") : [])].filter((k) => !kid || kidOf(k) === kid);
  const ok = keys.some((k) => { const exp = crypto.createHmac("sha256", k).update(canonical(method, path, ts, nonce, tenant, rawBody)).digest("hex"); return crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(sig)); });
  if (!ok) return null;
  const now = Date.now();
  for (const [n, t] of seen) if (t < now - 120_000) seen.delete(n);
  if (seen.has(nonce)) return null; // replay
  seen.set(nonce, now);
  return tenant;
}
