import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { prisma, redis } from "../src/lib/infra";

const app = createApp();
const PW = process.env.SEED_PASSWORD!;
let ip = 10;
const nextIp = () => `10.9.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}`; // each test gets its own rate-limit bucket

async function login(tenantSlug: string, who: string) {
  const r = await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ tenantSlug, email: `${who}@${tenantSlug}.test`, password: PW });
  expect(r.status).toBe(200);
  return r.body as { accessToken: string; refreshToken: string };
}
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

afterAll(async () => { await prisma.$disconnect(); redis.disconnect(); });

describe("health", () => {
  it("health and readiness", async () => {
    expect((await request(app).get("/health")).status).toBe(200);
    const r = await request(app).get("/ready");
    expect(r.status).toBe(200);
    expect(r.body.checks).toEqual({ postgres: "ok", redis: "ok" });
  });
});

describe("authentication", () => {
  it("rejects wrong password and unknown tenant with the same generic error", async () => {
    const a = await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ tenantSlug: "acme", email: "owner@acme.test", password: "wrong-password-1" });
    const b = await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ tenantSlug: "nope", email: "owner@acme.test", password: "wrong-password-1" });
    expect(a.status).toBe(401); expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });
  it("rejects malformed login input with 400 and no stack", async () => {
    const r = await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ email: "x" });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(/at .*\.ts/);
  });
  it("rejects missing/forged tokens", async () => {
    expect((await request(app).get("/v1/agents")).status).toBe(401);
    expect((await request(app).get("/v1/agents").set(bearer("abc.def.ghi"))).status).toBe(401);
  });
  it("rotates refresh tokens and revokes the family on reuse", async () => {
    const { refreshToken } = await login("acme", "owner");
    const r1 = await request(app).post("/v1/auth/refresh").set("X-Forwarded-For", nextIp()).send({ refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.refreshToken).not.toBe(refreshToken);
    const reuse = await request(app).post("/v1/auth/refresh").set("X-Forwarded-For", nextIp()).send({ refreshToken });
    expect(reuse.status).toBe(401);
    const afterReuse = await request(app).post("/v1/auth/refresh").set("X-Forwarded-For", nextIp()).send({ refreshToken: r1.body.refreshToken });
    expect(afterReuse.status).toBe(401); // family revoked
  });
  it("logout revokes the refresh token", async () => {
    const { refreshToken } = await login("acme", "builder");
    expect((await request(app).post("/v1/auth/logout").send({ refreshToken })).status).toBe(204);
    expect((await request(app).post("/v1/auth/refresh").set("X-Forwarded-For", nextIp()).send({ refreshToken })).status).toBe(401);
  });
  it("rate limits repeated logins", async () => {
    const ipx = nextIp();
    // Keep all requests in the same fixed-window bucket even if CI crosses a minute boundary.
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    try {
      let last = 0;
      for (let i = 0; i < 12; i++) last = (await request(app).post("/v1/auth/login").set("X-Forwarded-For", ipx).send({ tenantSlug: "acme", email: "owner@acme.test", password: "bad-password-xx" })).status;
      expect(last).toBe(429);
    } finally { clock.mockRestore(); }
  });
});

describe("RBAC (five roles)", () => {
  it("builder/owner may create agents; operator/auditor may not", async () => {
    const name = `rbac-${Date.now()}`;
    const b = await login("acme", "builder");
    expect((await request(app).post("/v1/agents").set(bearer(b.accessToken)).send({ name })).status).toBe(201);
    for (const who of ["operator", "auditor"]) {
      const t = await login("acme", who);
      expect((await request(app).post("/v1/agents").set(bearer(t.accessToken)).send({ name: `${name}-x` })).status).toBe(403);
    }
  });
  it("only owner creates secrets; only owner/auditor read audit; only platform admin lists tenants", async () => {
    const op = await login("acme", "operator");
    expect((await request(app).post("/v1/secrets").set(bearer(op.accessToken)).send({ name: "x", value: "y" })).status).toBe(403);
    expect((await request(app).get("/v1/audit").set(bearer(op.accessToken))).status).toBe(403);
    const au = await login("acme", "auditor");
    expect((await request(app).get("/v1/audit").set(bearer(au.accessToken))).status).toBe(200);
    expect((await request(app).get("/v1/tenants").set(bearer(au.accessToken))).status).toBe(403);
    const pa = await login("platform", "admin");
    const r = await request(app).get("/v1/tenants").set(bearer(pa.accessToken));
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThanOrEqual(3);
  });
});

describe("tenant isolation", () => {
  it("tenant B cannot read, list or fetch tenant A's agent", async () => {
    const a = await login("acme", "builder");
    const name = `iso-${Date.now()}`;
    const created = await request(app).post("/v1/agents").set(bearer(a.accessToken)).send({ name });
    const id = created.body.id;
    const g = await login("globex", "owner");
    expect((await request(app).get(`/v1/agents/${id}`).set(bearer(g.accessToken))).status).toBe(404);
    const list = await request(app).get("/v1/agents?limit=100").set(bearer(g.accessToken));
    expect(list.body.items.some((x: any) => x.id === id)).toBe(false);
    expect((await request(app).get(`/v1/agents/${id}`).set(bearer(a.accessToken))).status).toBe(200);
  });
  it("tenant cannot be spoofed via body/query/header", async () => {
    const g = await login("globex", "builder");
    const acme = await prisma.tenant.findUnique({ where: { slug: "acme" } });
    const r = await request(app).post("/v1/agents").set(bearer(g.accessToken)).set("X-Tenant-Id", acme!.id).send({ name: `spoof-${Date.now()}`, tenantId: acme!.id });
    expect(r.status).toBe(201);
    const row = await prisma.agent.findUnique({ where: { id: r.body.id } });
    const globex = await prisma.tenant.findUnique({ where: { slug: "globex" } });
    expect(row!.tenantId).toBe(globex!.id);
  });
  it("cross-tenant audit visibility is empty of other tenants' actions", async () => {
    const au = await login("globex", "auditor");
    const t = await prisma.tenant.findUnique({ where: { slug: "globex" } });
    const r = await request(app).get("/v1/audit?limit=100").set(bearer(au.accessToken));
    expect(r.status).toBe(200);
    const rows = await prisma.auditLog.findMany({ where: { id: { in: r.body.items.map((i: any) => i.id) } } });
    expect(rows.every((x) => x.tenantId === t!.id)).toBe(true);
  });
});

describe("secrets and API keys", () => {
  it("encrypts secrets at rest and never returns the value", async () => {
    const o = await login("acme", "owner");
    const name = `sec-${Date.now()}`;
    const r = await request(app).post("/v1/secrets").set(bearer(o.accessToken)).send({ name, value: "super-secret-value-123" });
    expect(r.status).toBe(201);
    expect(JSON.stringify(r.body)).not.toContain("super-secret");
    const list = await request(app).get("/v1/secrets").set(bearer(o.accessToken));
    expect(JSON.stringify(list.body)).not.toContain("super-secret");
    const row = await prisma.secret.findUnique({ where: { id: r.body.id } });
    expect(row!.ciphertext).not.toContain("super-secret");
    expect(row!.authTag.length).toBeGreaterThan(10);
  });
  it("scoped API key: allowed scope works, other endpoints forbidden, revoked key rejected", async () => {
    const o = await login("acme", "owner");
    const k = await request(app).post("/v1/api-keys").set(bearer(o.accessToken)).send({ name: "ro", scopes: ["agents:read"] });
    expect(k.status).toBe(201);
    const key = k.body.key as string;
    expect((await request(app).get("/v1/agents").set("X-API-Key", key)).status).toBe(200);
    expect((await request(app).post("/v1/agents").set("X-API-Key", key).send({ name: "nope" })).status).toBe(403);
    expect((await request(app).get("/v1/secrets").set("X-API-Key", key)).status).toBe(403);
    const hashRow = await prisma.apiKey.findUnique({ where: { id: k.body.id } });
    expect(hashRow!.keyHash).not.toBe(key);
    expect((await request(app).delete(`/v1/api-keys/${k.body.id}`).set(bearer(o.accessToken))).status).toBe(204);
    expect((await request(app).get("/v1/agents").set("X-API-Key", key)).status).toBe(401);
  });
  it("api key from tenant A only sees tenant A agents", async () => {
    const o = await login("globex", "owner");
    const k = await request(app).post("/v1/api-keys").set(bearer(o.accessToken)).send({ name: "iso", scopes: ["agents:read"] });
    const r = await request(app).get("/v1/agents?limit=100").set("X-API-Key", k.body.key);
    const globex = await prisma.tenant.findUnique({ where: { slug: "globex" } });
    expect(r.body.items.every((a: any) => a.tenantId === globex!.id)).toBe(true);
  });
});

describe("audit logging and DB integrity", () => {
  it("records auth and secret events", async () => {
    const actions = (await prisma.auditLog.findMany({ select: { action: true } })).map((a) => a.action);
    for (const a of ["auth.login", "auth.login_failed", "auth.refresh_reuse_detected", "secret.create", "apikey.create", "apikey.revoke"]) expect(actions).toContain(a);
  });
  it("audit log is append-only at the database level", async () => {
    const row = await prisma.auditLog.findFirst();
    await expect(prisma.auditLog.update({ where: { id: row!.id }, data: { action: "tampered" } })).rejects.toThrow();
  });
  it("CHECK constraint rejects negative token usage", async () => {
    const t = await prisma.tenant.findUnique({ where: { slug: "acme" } });
    await expect(prisma.tokenUsage.create({ data: { tenantId: t!.id, provider: "mock", model: "m", promptTokens: -1, completionTokens: 0 } })).rejects.toThrow();
  });
});
