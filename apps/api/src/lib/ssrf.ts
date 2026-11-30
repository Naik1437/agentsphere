import dns from "node:dns/promises";
import net from "node:net";

/** Hosts that are intentionally internal (sandbox services on the private Docker network). Comma-separated env. */
export const internalHosts = () => (process.env.INTERNAL_TOOL_HOSTS ?? "ai,api").split(",").map((s) => s.trim()).filter(Boolean);

export class SsrfError extends Error {}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
}

/** Syntax-only check (used when a tool is registered). */
export function checkUrlSyntax(raw: string, allowedHosts: string[]): URL {
  let u: URL;
  try { u = new URL(raw.replace(/\{[a-zA-Z0-9_]+\}/g, "x")); } catch { throw new SsrfError("invalid url"); }
  if (!["http:", "https:"].includes(u.protocol)) throw new SsrfError("only http(s) allowed");
  if (u.username || u.password) throw new SsrfError("credentials in url not allowed");
  if (!allowedHosts.includes(u.hostname)) throw new SsrfError("host not in tool allowlist");
  return u;
}

/** Full check before every outbound call: syntax, allowlist, then DNS resolution must not hit private space
 *  unless the host is explicitly an internal sandbox host. Callers must also disable redirects. */
export async function assertSafeUrl(raw: string, allowedHosts: string[]): Promise<URL> {
  const u = checkUrlSyntax(raw, allowedHosts);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (internalHosts().includes(host)) return u;
  if (host === "localhost") throw new SsrfError("private address blocked");
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => { throw new SsrfError("dns resolution failed"); });
  if (addrs.length === 0 || addrs.some((a) => isPrivateIp(a.address))) throw new SsrfError("private address blocked");
  return u;
}
