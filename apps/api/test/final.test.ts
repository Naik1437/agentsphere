import { PrismaClient } from "@prisma/client";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { config } from "../src/config";
import { advance } from "../src/lib/engine";
import { signedHeaders } from "../src/lib/internal-auth";
import { prisma, redis, runInTenant, system, toBuf } from "../src/lib/infra";
import { processIngestion } from "../src/worker";
import { jwtKid, signAccess, verifyAccess } from "../src/middleware/core";
import { app, bearer, login, makeAgent, newExec, stubDeps, tenantId } from "./helpers";

afterAll(async () => { await prisma.$disconnect(); redis.disconnect(); });
const roleOf = async (url: string) => { const c = new PrismaClient({ datasources: { db: { url } } }); const [r] = await c.$queryRaw<any[]>`SELECT current_user AS u, rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = current_user`; await c.$disconnect(); return r; };

describe("least-privilege database roles", () => {
  it("neither runtime role is a superuser; only the system role bypasses RLS and it cannot create roles", async () => {
    const RESTRICTED = process.env.RESTRICTED_SYSTEM_DATABASE_URL!;
    expect(RESTRICTED).toBeTruthy();
    expect(await roleOf(config.APP_DATABASE_URL!)).toMatchObject({ u: "agentsphere_app", rolsuper: false, rolbypassrls: false, rolcreaterole: false });
    expect(await roleOf(RESTRICTED)).toMatchObject({ u: "agentsphere_system", rolsuper: false, rolbypassrls: true, rolcreaterole: false });
  });
  it("the system role cannot alter the schema, read migrations, or rewrite audit history", async () => {
    const system = new PrismaClient({ datasources: { db: { url: process.env.RESTRICTED_SYSTEM_DATABASE_URL! } } });
    await expect(system.$executeRawUnsafe('ALTER TABLE "Agent" ADD COLUMN pwn text')).rejects.toThrow();
    await expect(system.$executeRawUnsafe('SELECT * FROM "_prisma_migrations"')).rejects.toThrow();
    await expect(system.$executeRawUnsafe('CREATE ROLE evil SUPERUSER')).rejects.toThrow();
    await expect(system.$executeRawUnsafe('UPDATE "AuditLog" SET action = \'x\'')).rejects.toThrow();
    await expect(system.$executeRawUnsafe('DELETE FROM "AuditLog"')).rejects.toThrow();
  });
});

describe("worker tenant isolation (jobs run under RLS, bound to their own tenant)", () => {
  it("an execution job running in another tenant's context cannot claim or touch the execution", async () => {
    const { agent, tid } = await makeAgent("acme", [{ type: "generate" }]);
    const id = await newExec(tid, agent.id);
    const globex = await tenantId("globex");
    const deps = stubDeps();
    const out = await runInTenant(globex, () => advance(id, deps));
    expect(out).toBe("not_claimed");
    expect(deps.calls.gen).toBe(0);
    expect((await system.execution.findUniqueOrThrow({ where: { id } })).status).toBe("QUEUED");
    // the owning tenant's context can run it
    expect(await runInTenant(tid, () => advance(id, stubDeps()))).toBe("SUCCEEDED");
  });
  it("an ingestion job in another tenant's context finds nothing to process", async () => {
    const acme = await tenantId("acme"), globex = await tenantId("globex");
    const doc = await system.document.findFirstOrThrow({ where: { tenantId: acme } });
    const job = await system.ingestionJob.create({ data: { tenantId: acme, documentId: doc.id } }).catch(() => null);
    if (!job) return; // an active job already exists for this doc: nothing to test
    await expect(runInTenant(globex, () => processIngestion(job.id))).resolves.toBe("not_claimed");
    expect((await system.ingestionJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("QUEUED");
    await system.ingestionJob.delete({ where: { id: job.id } });
  });
});

describe("binary columns under RLS", () => {
  it("document bytes read through the RLS client are identical to what was stored (regression: base64-string shape)", async () => {
    const acme = await tenantId("acme");
    const src = await system.knowledgeSource.findFirstOrThrow({ where: { tenantId: acme } });
    const bytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0xff, 0x80, 0x0a, 0x0d, 0x41]); // PDF header + non-UTF8 bytes
    const doc = await system.document.create({ data: { tenantId: acme, sourceId: src.id, filename: "bin.pdf", mimeType: "application/pdf", sizeBytes: bytes.length, contentHash: "bin-" + Date.now(), raw: bytes } });
    const viaRls = await runInTenant(acme, async () => await prisma.document.findUniqueOrThrow({ where: { id: doc.id } })); // await INSIDE the scope
    expect(toBuf(viaRls.raw).equals(bytes)).toBe(true);
    await system.document.delete({ where: { id: doc.id } });
  });
});

describe("platform-admin exceptions are explicit and audited", () => {
  it("every cross-tenant admin call writes an admin.exception audit row; refused callers write none", async () => {
    const pa = await login("platform", "admin"), o = await login("acme", "owner");
    const platform = await tenantId("platform");
    const before = await system.auditLog.count({ where: { tenantId: platform, action: "admin.exception" } });
    expect((await request(app).get("/v1/admin/anomalies").set(bearer(pa))).status).toBe(200);
    expect((await request(app).get("/v1/tenants").set(bearer(pa))).status).toBe(200);
    expect((await request(app).get("/v1/admin/failed-jobs").set(bearer(pa))).status).toBe(200);
    expect((await request(app).post("/v1/admin/secrets/rotate").set(bearer(pa))).status).toBe(200);
    const rows = await system.auditLog.findMany({ where: { tenantId: platform, action: "admin.exception" }, orderBy: { createdAt: "desc" }, take: 4 });
    expect(rows.map((r) => r.resource).sort()).toEqual(["/admin/anomalies", "/admin/failed-jobs", "/admin/secrets/rotate", "/v1/tenants"].sort());
    expect(await system.auditLog.count({ where: { tenantId: platform, action: "admin.exception" } })).toBe(before + 4);
    const acme = await tenantId("acme");
    const acmeBefore = await system.auditLog.count({ where: { tenantId: acme, action: "admin.exception" } });
    expect((await request(app).get("/v1/admin/anomalies").set(bearer(o))).status).toBe(403);
    expect(await system.auditLog.count({ where: { tenantId: acme, action: "admin.exception" } })).toBe(acmeBefore);
  });
});

describe("JWT signing-key rotation", () => {
  const user = { id: "00000000-0000-4000-8000-000000000001", tenantId: "t", role: "AUDITOR" as const };
  it("new tokens carry a kid; old tokens verify during rotation; the old key stops working once removed", () => {
    const oldKey = config.JWT_ACCESS_SECRET;
    const newKey = "rotated-jwt-secret-0123456789abcdef0123456789";
    const oldToken = signAccess(user);
    expect((jwt.decode(oldToken, { complete: true }) as any).header.kid).toBe(jwtKid(oldKey));
    try {
      (config as any).JWT_ACCESS_SECRET = newKey; (config as any).JWT_ACCESS_SECRET_PREVIOUS = oldKey;
      const newToken = signAccess(user);
      expect((jwt.decode(newToken, { complete: true }) as any).header.kid).toBe(jwtKid(newKey));
      expect(verifyAccess(oldToken).sub).toBe(user.id); // backward compatible
      expect(verifyAccess(newToken).sub).toBe(user.id);
      (config as any).JWT_ACCESS_SECRET_PREVIOUS = undefined; // retire the old key
      expect(() => verifyAccess(oldToken)).toThrow();
      expect(verifyAccess(newToken).sub).toBe(user.id);
    } finally { (config as any).JWT_ACCESS_SECRET = oldKey; (config as any).JWT_ACCESS_SECRET_PREVIOUS = undefined; }
  });
  it("legacy tokens without a kid verify against current/previous keys; unknown kid and forged tokens are refused", () => {
    const legacy = jwt.sign({ sub: user.id, tid: "t", role: "AUDITOR" }, config.JWT_ACCESS_SECRET, { algorithm: "HS256", expiresIn: 60 });
    expect(verifyAccess(legacy).sub).toBe(user.id);
    const forged = jwt.sign({ sub: user.id }, "attacker-key-0123456789abcdef0123456789ab", { algorithm: "HS256", keyid: jwtKid(config.JWT_ACCESS_SECRET) });
    expect(() => verifyAccess(forged)).toThrow();
    expect(() => verifyAccess(jwt.sign({ sub: "x" }, config.JWT_ACCESS_SECRET, { keyid: "deadbeef" }))).toThrow();
    expect(() => verifyAccess(jwt.sign({ sub: "x" }, config.JWT_ACCESS_SECRET, { algorithm: "HS512" }))).toThrow(); // algorithm pinned
  });
  it("end-to-end: a session issued before rotation survives it", async () => {
    const t = await login("acme", "builder");
    const oldKey = config.JWT_ACCESS_SECRET;
    try {
      (config as any).JWT_ACCESS_SECRET = "rotated-jwt-secret-0123456789abcdef0123456789"; (config as any).JWT_ACCESS_SECRET_PREVIOUS = oldKey;
      expect((await request(app).get("/v1/auth/me").set(bearer(t))).status).toBe(200);
      (config as any).JWT_ACCESS_SECRET_PREVIOUS = undefined;
      expect((await request(app).get("/v1/auth/me").set(bearer(t))).status).toBe(401);
    } finally { (config as any).JWT_ACCESS_SECRET = oldKey; (config as any).JWT_ACCESS_SECRET_PREVIOUS = undefined; }
  });
});

describe("API-to-AI authenticated tenant identity (against the running AI service)", () => {
  const url = () => `${config.AI_SERVICE_URL}/v1/embed`; // no Qdrant needed; the tenant id still rides in the signed body
  const body = (t: string) => JSON.stringify({ text: "refund", provider: "mock", tenant_id: t });
  it("the legacy shared bearer token no longer works, unsigned calls are refused, a signed call works", async () => {
    const b = body(await tenantId("acme"));
    expect((await fetch(url(), { method: "POST", headers: { "content-type": "application/json", "x-service-token": config.AI_SERVICE_TOKEN }, body: b })).status).toBe(401);
    expect((await fetch(url(), { method: "POST", headers: { "content-type": "application/json" }, body: b })).status).toBe(401);
    expect((await fetch(url(), { method: "POST", headers: { "content-type": "application/json", ...signedHeaders("POST", url(), b) }, body: b })).status).toBe(200);
  });
  it("swapping the tenant id after signing is rejected (integrity), and replays are rejected", async () => {
    const a = await tenantId("acme"), g = await tenantId("globex");
    const b = body(a);
    const h = signedHeaders("POST", url(), b);
    const swapped = await fetch(url(), { method: "POST", headers: { "content-type": "application/json", ...h }, body: body(g) });
    expect(swapped.status).toBe(401);
    const first = await fetch(url(), { method: "POST", headers: { "content-type": "application/json", ...h }, body: b });
    expect(first.status).toBe(200);
    const replay = await fetch(url(), { method: "POST", headers: { "content-type": "application/json", ...h }, body: b });
    expect(replay.status).toBe(401);
  });
});
