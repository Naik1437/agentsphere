export type Role = "ORG_OWNER" | "AI_BUILDER" | "WORKFLOW_OPERATOR" | "AUDITOR" | "PLATFORM_ADMIN";
export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4009";
const KEY = "agentsphere.session";
export interface Session { accessToken: string; refreshToken: string; role: Role }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: { path: string; message: string }[]) { super(message); }
}
export function getSession(): Session | null {
  if (typeof window === "undefined") return null;
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; }
}
export function setSession(s: Session | null) {
  if (typeof window === "undefined") return;
  if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
}

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  const s = getSession();
  if (!s) return false;
  refreshing ??= fetch(`${API}/v1/auth/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: s.refreshToken }) })
    .then(async (r) => { if (!r.ok) return false; const b = await r.json(); setSession({ ...s, accessToken: b.accessToken, refreshToken: b.refreshToken }); return true; })
    .catch(() => false).finally(() => { refreshing = null; });
  return refreshing;
}

/** JSON API client: bearer auth, one transparent refresh on 401, normalized errors. */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}, retried = false): Promise<T> {
  const s = getSession();
  let r: Response;
  try {
    r = await fetch(`${API}${path}`, { method: opts.method ?? (opts.body ? "POST" : "GET"), headers: { "content-type": "application/json", ...(s ? { authorization: `Bearer ${s.accessToken}` } : {}), ...opts.headers }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  } catch { throw new ApiError(0, "network", "Cannot reach the server. Check your connection and try again."); }
  if (r.status === 401 && !retried && s && (await refresh())) return api<T>(path, opts, true);
  if (r.status === 401 && s) { setSession(null); if (typeof window !== "undefined") window.location.href = "/"; }
  if (r.status === 204) return undefined as T;
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, b?.error?.code ?? "error", b?.error?.message ?? "Request failed", b?.error?.details);
  return b as T;
}
