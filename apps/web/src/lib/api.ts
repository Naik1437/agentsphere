export type Role = "ORG_OWNER" | "AI_BUILDER" | "WORKFLOW_OPERATOR" | "AUDITOR" | "PLATFORM_ADMIN";
export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4009";
const KEY = "agentsphere.session";
/** Only non-secret UI state lives in the browser. Access/refresh tokens are httpOnly cookies and never reach JavaScript. */
export interface Session { role: Role }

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
const COMMON = { credentials: "include" as const };
async function refresh(): Promise<boolean> {
  refreshing ??= fetch(`${API}/v1/auth/refresh`, { ...COMMON, method: "POST", headers: { "content-type": "application/json", "x-auth-mode": "cookie", "x-csrf-token": "1" }, body: "{}" })
    .then((r) => r.ok).catch(() => false).finally(() => { refreshing = null; });
  return refreshing;
}

/** JSON API client: cookie auth + CSRF header, one transparent refresh on 401, normalized errors. */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}, retried = false): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${API}${path}`, { ...COMMON, method: opts.method ?? (opts.body ? "POST" : "GET"), headers: { "content-type": "application/json", "x-csrf-token": "1", ...opts.headers }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  } catch { throw new ApiError(0, "network", "Cannot reach the server. Check your connection and try again."); }
  if (r.status === 401 && !retried && getSession() && (await refresh())) return api<T>(path, opts, true);
  if (r.status === 401 && getSession()) { setSession(null); if (typeof window !== "undefined") window.location.href = "/"; }
  if (r.status === 204) return undefined as T;
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, b?.error?.code ?? "error", b?.error?.message ?? "Request failed", b?.error?.details);
  return b as T;
}
