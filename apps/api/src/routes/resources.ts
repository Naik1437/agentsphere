import { Router } from "express";
import { z } from "zod";
import { config } from "../config";
import { signedHeaders } from "../lib/internal-auth";
import { resolveProvider } from "../lib/provider";
import { estimateTokens, releaseInference, reserveInference, settleInference } from "../lib/quota";
import { audit, encrypt, prisma, randomToken, sha256, system } from "../lib/infra";
import { authenticate, HttpError, requireAccess, validate } from "../middleware/core";

export const apiRouter = Router();
apiRouter.use(authenticate);

const page = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).default(0), q: z.string().max(100).optional() });

// ---- Agents (tenant-scoped; every query is filtered by the credential's tenantId) ----
const agentIn = z.object({ name: z.string().min(1).max(100), description: z.string().max(500).optional(), maxSteps: z.number().int().min(1).max(50).optional() });

apiRouter.get("/agents", requireAccess({ scope: "agents:read" }), validate(page, "query"), async (req, res, next) => {
  try {
    const { limit, offset, q } = req.query as unknown as z.infer<typeof page>;
    const where = { tenantId: req.principal!.tenantId, archived: false, ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) };
    const [items, total] = await Promise.all([prisma.agent.findMany({ where, take: limit, skip: offset, orderBy: { createdAt: "desc" } }), prisma.agent.count({ where })]);
    res.json({ items, total, limit, offset });
  } catch (e) { next(e); }
});

apiRouter.get("/agents/:id", requireAccess({ scope: "agents:read" }), async (req, res, next) => {
  try {
    const a = await prisma.agent.findFirst({ where: { id: req.params.id, tenantId: req.principal!.tenantId } });
    if (!a) throw new HttpError(404, "not_found", "Agent not found"); // 404, not 403: don't reveal other tenants' ids
    res.json(a);
  } catch (e) { next(e); }
});

apiRouter.post("/agents", requireAccess({ roles: ["ORG_OWNER", "AI_BUILDER"] }), validate(agentIn), async (req, res, next) => {
  try {
    const p = req.principal!;
    const a = await prisma.agent.create({ data: { ...(req.body as z.infer<typeof agentIn>), tenantId: p.tenantId } }).catch((e) => {
      if (e.code === "P2002") throw new HttpError(409, "conflict", "Agent name already exists");
      throw e;
    });
    await audit({ tenantId: p.tenantId, actorId: p.userId, action: "agent.create", resource: a.id, requestId: req.id });
    res.status(201).json(a);
  } catch (e) { next(e); }
});

// ---- Secrets: encrypted at rest (AES-256-GCM), never returned ----
const secretIn = z.object({ name: z.string().min(1).max(100), value: z.string().min(1).max(4000) });
apiRouter.post("/secrets", requireAccess({ roles: ["ORG_OWNER"] }), validate(secretIn), async (req, res, next) => {
  try {
    const p = req.principal!;
    const b = req.body as z.infer<typeof secretIn>;
    const s = await prisma.secret.create({ data: { tenantId: p.tenantId, name: b.name, ...encrypt(b.value) } }).catch((e) => {
      if (e.code === "P2002") throw new HttpError(409, "conflict", "Secret name already exists");
      throw e;
    });
    await audit({ tenantId: p.tenantId, actorId: p.userId, action: "secret.create", resource: s.id, requestId: req.id });
    res.status(201).json({ id: s.id, name: s.name, createdAt: s.createdAt });
  } catch (e) { next(e); }
});
apiRouter.get("/secrets", requireAccess({ roles: ["ORG_OWNER", "AI_BUILDER", "AUDITOR"] }), async (req, res, next) => {
  try {
    const items = await prisma.secret.findMany({ where: { tenantId: req.principal!.tenantId }, select: { id: true, name: true, createdAt: true } });
    res.json({ items });
  } catch (e) { next(e); }
});

// ---- Scoped API keys: shown once, stored as SHA-256 ----
const SCOPES = ["agents:read", "knowledge:read", "executions:read", "providers:invoke"] as const;
const keyIn = z.object({ name: z.string().min(1).max(100), scopes: z.array(z.enum(SCOPES)).min(1), expiresInDays: z.number().int().min(1).max(365).optional() });
apiRouter.post("/api-keys", requireAccess({ roles: ["ORG_OWNER"] }), validate(keyIn), async (req, res, next) => {
  try {
    const p = req.principal!;
    const b = req.body as z.infer<typeof keyIn>;
    const prefix = randomToken(6).replace(/[_-]/g, "x");
    const plain = `as_${prefix}_${randomToken(32)}`;
    const k = await prisma.apiKey.create({
      data: { tenantId: p.tenantId, name: b.name, prefix, keyHash: sha256(plain), scopes: b.scopes, expiresAt: b.expiresInDays ? new Date(Date.now() + b.expiresInDays * 864e5) : null },
    });
    await audit({ tenantId: p.tenantId, actorId: p.userId, action: "apikey.create", resource: k.id, requestId: req.id, meta: { scopes: b.scopes } });
    res.status(201).json({ id: k.id, name: k.name, scopes: k.scopes, key: plain });
  } catch (e) { next(e); }
});
apiRouter.delete("/api-keys/:id", requireAccess({ roles: ["ORG_OWNER"] }), async (req, res, next) => {
  try {
    const p = req.principal!;
    const r = await prisma.apiKey.updateMany({ where: { id: req.params.id, tenantId: p.tenantId, revokedAt: null }, data: { revokedAt: new Date() } });
    if (r.count === 0) throw new HttpError(404, "not_found", "API key not found");
    await audit({ tenantId: p.tenantId, actorId: p.userId, action: "apikey.revoke", resource: req.params.id, requestId: req.id });
    res.status(204).end();
  } catch (e) { next(e); }
});

// ---- Audit log (read-only) ----
apiRouter.get("/audit", requireAccess({ roles: ["ORG_OWNER", "AUDITOR"] }), validate(page, "query"), async (req, res, next) => {
  try {
    const { limit, offset } = req.query as unknown as z.infer<typeof page>;
    const items = await prisma.auditLog.findMany({ where: { tenantId: req.principal!.tenantId }, take: limit, skip: offset, orderBy: { createdAt: "desc" } });
    res.json({ items, limit, offset });
  } catch (e) { next(e); }
});

// ---- Platform administration ----
apiRouter.get("/tenants", requireAccess({ roles: [] }), async (req, res, next) => {
  try {
    if (req.principal!.role !== "PLATFORM_ADMIN") throw new HttpError(403, "forbidden", "Insufficient permissions");
    await audit({ tenantId: req.principal!.tenantId, actorId: req.principal!.userId, action: "admin.exception", resource: "/v1/tenants", requestId: req.id });
    res.json({ items: await system.tenant.findMany({ select: { id: true, slug: true, name: true, isPlatform: true, suspended: true } }) });
  } catch (e) { next(e); }
});

// ---- Provider gateway proxy (FastAPI). Ollama is real; "mock" is a deterministic fallback. ----
let tenantIdForAi = "-";
async function ai(path: string, init?: RequestInit) {
  const url = `${config.AI_SERVICE_URL}${path}`;
  const r = await fetch(url, { ...init, headers: { "content-type": "application/json", ...signedHeaders((init?.method as string) ?? "GET", url, (init?.body as string) ?? "", tenantIdForAi) }, signal: AbortSignal.timeout(60_000) }).catch(() => null);
  if (!r) throw new HttpError(502, "provider_unavailable", "AI service unreachable");
  return r;
}
apiRouter.get("/providers/health", requireAccess({ roles: ["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR", "AUDITOR"] }), async (_req, res, next) => {
  try { const r = await ai("/v1/providers/health"); res.status(r.status).json(await r.json()); } catch (e) { next(e); }
});
const genIn = z.object({ prompt: z.string().min(1).max(8000), provider: z.enum(["ollama", "mock"]).default("ollama"), providerConfigId: z.string().uuid().optional(), maxTokens: z.number().int().min(1).max(512).default(128) });
apiRouter.post("/providers/generate", requireAccess({ roles: ["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR"], scope: "providers:invoke" }), validate(genIn), async (req, res, next) => {
  const tenantId = req.principal!.tenantId;
  let reservation: string | undefined;
  try {
    const prov = await resolveProvider(tenantId, { providerConfigId: req.body.providerConfigId, provider: req.body.provider });
    const promptTokens = estimateTokens(req.body.prompt);
    reservation = await reserveInference(tenantId, promptTokens + req.body.maxTokens); // atomic, before any provider call
    const url = `${config.AI_SERVICE_URL}/v1/generate`;
    const payload = JSON.stringify({ prompt: req.body.prompt, provider: prov.provider, max_tokens: req.body.maxTokens, ...(prov.model ? { model: prov.model } : {}), ...(prov.apiKey ? { api_key: prov.apiKey } : {}) });
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...signedHeaders("POST", url, payload, tenantId) }, body: payload, signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (!r) { await releaseInference(tenantId, reservation); throw new HttpError(502, "provider_unavailable", "AI service unreachable"); }
    const body = await r.json();
    if (r.ok) {
      const u = body.usage ?? {};
      let pt = u.prompt_tokens || promptTokens, ct = u.completion_tokens || estimateTokens(body.text ?? "");
      await settleInference(tenantId, reservation, { provider: body.provider, model: body.model, promptTokens: pt, completionTokens: ct, source: u.source === "provider" && u.prompt_tokens ? "provider" : "estimate" });
    } else await releaseInference(tenantId, reservation);
    res.status(r.status).json(r.ok ? { ...body, providerConfigId: prov.configId ?? null } : body);
  } catch (e) { if (reservation) await releaseInference(tenantId, reservation).catch(() => undefined); next(e); }
});
