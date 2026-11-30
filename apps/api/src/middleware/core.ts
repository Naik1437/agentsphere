import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { ZodError, ZodSchema } from "zod";
import { config } from "../config";
import { runInTenant, log, prisma, redis, sha256, system } from "../lib/infra";

export type Role = "ORG_OWNER" | "AI_BUILDER" | "WORKFLOW_OPERATOR" | "AUDITOR" | "PLATFORM_ADMIN";
export interface Principal {
  kind: "user" | "apikey";
  tenantId: string;
  userId?: string;
  role?: Role;
  scopes?: string[];
}
declare module "express-serve-static-core" {
  interface Request { id: string; principal?: Principal }
}

export const httpCounts = new Map<string, number>();
export const durationBuckets = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
export const duration = { counts: new Array(durationBuckets.length + 1).fill(0) as number[], sum: 0, n: 0 };
export const readCookie = (req: Request, name: string) => (req.headers.cookie ?? "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === name)?.slice(1).join("=");

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export function requestId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header("x-request-id");
  req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader("x-request-id", req.id);
  const start = Date.now();
  res.on("finish", () => { httpCounts.set(String(res.statusCode), (httpCounts.get(String(res.statusCode)) ?? 0) + 1);
    const sec = (Date.now() - start) / 1000; const bi = durationBuckets.findIndex((b) => sec <= b); duration.sum += sec; duration.n++; duration.counts[bi === -1 ? durationBuckets.length : bi]++;
    log("info", "request", { requestId: req.id, method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - start }); });
  next();
}

/** Fixed-window limiter in Redis, keyed by IP + bucket. Fails open if Redis is down (logged). */
export function rateLimit(bucket: string, perMin: number) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const k = `rl:${bucket}:${req.ip}:${Math.floor(Date.now() / 60000)}`;
      const n = await redis.incr(k);
      if (n === 1) await redis.expire(k, 70);
      res.setHeader("x-ratelimit-limit", String(perMin));
      res.setHeader("x-ratelimit-remaining", String(Math.max(0, perMin - n)));
      if (n > perMin) return next(new HttpError(429, "rate_limited", "Too many requests"));
    } catch (e) {
      log("error", "rate limiter unavailable", { requestId: req.id });
    }
    next();
  };
}

export const validate = <T>(schema: ZodSchema<T>, src: "body" | "query" = "body") =>
  (req: Request, _res: Response, next: NextFunction) => {
    const r = schema.safeParse(req[src]);
    if (!r.success) return next(r.error);
    (req as any)[src] = r.data;
    next();
  };

export const jwtKid = (secret: string) => crypto.createHash("sha256").update(secret).digest("hex").slice(0, 8);
export function signAccess(u: { id: string; tenantId: string; role: Role }) {
  return jwt.sign({ sub: u.id, tid: u.tenantId, role: u.role }, config.JWT_ACCESS_SECRET, { algorithm: "HS256", expiresIn: config.ACCESS_TTL_SECONDS, keyid: jwtKid(config.JWT_ACCESS_SECRET) });
}
/** Verifies with the key named by the token's kid (current or previous); tokens without a kid (issued before rotation support) try every configured key. */
export function verifyAccess(token: string): any {
  const keys = [config.JWT_ACCESS_SECRET, ...(config.JWT_ACCESS_SECRET_PREVIOUS ? config.JWT_ACCESS_SECRET_PREVIOUS.split(",") : [])];
  const kid = (jwt.decode(token, { complete: true }) as any)?.header?.kid as string | undefined;
  const candidates = kid ? keys.filter((k) => jwtKid(k) === kid) : keys;
  let last: unknown = new Error("no matching key");
  for (const k of candidates) { try { return jwt.verify(token, k, { algorithms: ["HS256"] }); } catch (e) { last = e; } }
  throw last;
}

/** Accepts Bearer JWT (user) or X-API-Key (scoped key). Tenant always comes from the credential, never from the request. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const auth = req.header("authorization");
    const apiKey = req.header("x-api-key");
    const cookieTok = !auth && !apiKey ? readCookie(req, "as_at") : undefined;
    if (cookieTok && !["GET", "HEAD", "OPTIONS"].includes(req.method) && req.header("x-csrf-token") !== "1") {
      // cookie-authenticated state changes must carry a custom header (cross-site forms cannot set it; CORS blocks the rest)
      throw new HttpError(403, "csrf", "Missing CSRF header");
    }
    if (auth?.startsWith("Bearer ") || cookieTok) {
      let p: any;
      try { p = verifyAccess(cookieTok ?? auth!.slice(7)); }
      catch { throw new HttpError(401, "unauthorized", "Invalid or expired token"); }
      const user = await system.user.findUnique({ where: { id: p.sub } });
      if (!user || !user.active || user.tenantId !== p.tid) throw new HttpError(401, "unauthorized", "Invalid or expired token");
      req.principal = { kind: "user", tenantId: user.tenantId, userId: user.id, role: user.role as Role };
      return runInTenant(user.tenantId, () => next());
    }
    if (apiKey) {
      const prefix = apiKey.split("_")[1];
      const rec = prefix ? await system.apiKey.findUnique({ where: { prefix } }) : null;
      const ok = rec && !rec.revokedAt && (!rec.expiresAt || rec.expiresAt > new Date()) &&
        crypto.timingSafeEqual(Buffer.from(sha256(apiKey)), Buffer.from(rec.keyHash));
      if (!ok || !rec) throw new HttpError(401, "unauthorized", "Invalid API key");
      system.apiKey.update({ where: { id: rec.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
      req.principal = { kind: "apikey", tenantId: rec.tenantId, scopes: rec.scopes };
      return runInTenant(rec.tenantId, () => next());
    }
    throw new HttpError(401, "unauthorized", "Authentication required");
  } catch (e) { next(e); }
}

/** RBAC for users; scope check for API keys. API keys never satisfy a role-only guard. */
export const requireAccess = (opts: { roles?: Role[]; scope?: string }) =>
  (req: Request, _res: Response, next: NextFunction) => {
    const p = req.principal;
    if (!p) return next(new HttpError(401, "unauthorized", "Authentication required"));
    if (p.kind === "user" && opts.roles && (p.role === "PLATFORM_ADMIN" || opts.roles.includes(p.role!))) return next();
    if (p.kind === "user" && !opts.roles) return next();
    if (p.kind === "apikey" && opts.scope && p.scopes?.includes(opts.scope)) return next();
    next(new HttpError(403, "forbidden", "Insufficient permissions"));
  };

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: { code: "validation_error", message: "Invalid input", details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })), requestId: req.id } });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, requestId: req.id } });
  }
  if ((err as any)?.type === "entity.too.large") {
    return res.status(413).json({ error: { code: "too_large", message: "Request body too large", requestId: req.id } });
  }
  if ((err as any)?.type === "entity.parse.failed") {
    return res.status(400).json({ error: { code: "bad_json", message: "Malformed JSON", requestId: req.id } });
  }
  log("error", "unhandled", { requestId: req.id, err: (err as Error)?.message });
  res.status(500).json({ error: { code: "internal_error", message: "Internal server error", requestId: req.id } });
}
