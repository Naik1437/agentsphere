import { config } from "../config";
import { signedHeaders } from "./internal-auth";
import { assertSafeUrl, internalHosts } from "./ssrf";

type Schema = { type?: string; properties?: Record<string, any>; required?: string[] };

/** Minimal JSON-schema validator: object with typed properties, additionalProperties always false. */
export function validateArgs(schema: Schema, args: unknown): string | null {
  if (typeof args !== "object" || args === null || Array.isArray(args)) return "args must be an object";
  const props = schema.properties ?? {};
  const a = args as Record<string, unknown>;
  for (const k of Object.keys(a)) if (!(k in props)) return `unexpected argument: ${k}`;
  for (const r of schema.required ?? []) if (!(r in a)) return `missing argument: ${r}`;
  for (const [k, def] of Object.entries<any>(props)) {
    if (!(k in a)) continue;
    const v = a[k];
    if (def.type === "string") {
      if (typeof v !== "string") return `${k} must be a string`;
      if (def.maxLength && v.length > def.maxLength) return `${k} too long`;
      if (def.pattern && !new RegExp(def.pattern).test(v)) return `${k} has invalid format`;
      if (def.enum && !def.enum.includes(v)) return `${k} not allowed`;
    } else if (def.type === "number" || def.type === "integer") {
      if (typeof v !== "number" || (def.type === "integer" && !Number.isInteger(v))) return `${k} must be a ${def.type}`;
      if (def.minimum !== undefined && v < def.minimum) return `${k} too small`;
      if (def.maximum !== undefined && v > def.maximum) return `${k} too large`;
    } else if (def.type === "boolean") {
      if (typeof v !== "boolean") return `${k} must be a boolean`;
    } else return `${k}: unsupported schema type`;
  }
  return null;
}

export interface HttpToolConfig { kind: "http"; method: "GET" | "POST"; urlTemplate: string; allowedHosts: string[] }

/** Real outbound HTTP call with SSRF guard, timeout, bounded retry (only when safe) and idempotency key. */
export async function callHttpTool(cfg: HttpToolConfig, args: Record<string, unknown>, idemKey: string, opts: { signal?: AbortSignal; tenantId?: string } = {}): Promise<unknown> {
  const path = cfg.urlTemplate.replace(/\{(\w+)\}/g, (_m, k) => encodeURIComponent(String(args[k] ?? "")));
  const url = await assertSafeUrl(path, cfg.allowedHosts);
  const internal = internalHosts().includes(url.hostname);
  const retriable = cfg.method === "GET" || true; // POST is safe to retry because we always send the same Idempotency-Key
  let last: unknown;
  for (let attempt = 0; attempt < (retriable ? 3 : 1); attempt++) {
    try {
      const r = await fetch(url, {
        method: cfg.method,
        redirect: "error", // a redirect could bypass the allowlist
        signal: opts.signal ? AbortSignal.any([AbortSignal.timeout(5000), opts.signal]) : AbortSignal.timeout(5000), // deadline/cancel of the execution aborts the in-flight request
        headers: { "content-type": "application/json", "idempotency-key": idemKey, ...(internal ? signedHeaders(cfg.method, url.toString(), cfg.method === "POST" ? JSON.stringify(args) : "", opts.tenantId) : {}) },
        body: cfg.method === "POST" ? JSON.stringify(args) : undefined,
      });
      const text = (await r.text()).slice(0, 100_000);
      if (r.status >= 500) throw new Error(`upstream ${r.status}`);
      if (!r.ok) return { error: `upstream_${r.status}` };
      return JSON.parse(text);
    } catch (e) {
      if (opts.signal?.aborted) throw new Error("aborted"); // never retry a cancelled/expired call
      last = e;
      await new Promise((res) => setTimeout(res, 150 * (attempt + 1)));
    }
  }
  throw new Error(`tool call failed: ${(last as Error)?.message ?? "unknown"}`);
}
