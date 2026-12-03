import { Prisma, PrismaClient } from "@prisma/client";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { config } from "../src/config";
import { decrypt, encrypt, keyIdOf, prisma, redis, rlsActive, rotateSecrets, runInTenant, system } from "../src/lib/infra";
import { app, bearer, login, nextIp, PW, tenantId, uniq } from "./helpers";

afterAll(async () => { await prisma.$disconnect(); redis.disconnect(); });
const appDb = () => new PrismaClient({ datasources: { db: { url: config.APP_DATABASE_URL! } } });
const ctx = (c: Prisma.TransactionClient, t: string) => c.$executeRaw`SELECT set_config('app.tenant_id', ${t}, true)`;

describe("PostgreSQL row-level security", () => {
  it("is active on the request path, and the application role cannot bypass it", async () => {
    expect(rlsActive()).toBe(true);
    const c = appDb();
    const [r] = await c.$queryRaw<{ rolsuper: boolean; rolbypassrls: boolean; u: string }[]>`SELECT rolsuper, rolbypassrls, current_user AS u FROM pg_roles WHERE rolname = current_user`;
    expect(r).toMatchObject({ u: "agentsphere_app", rolsuper: false, rolbypassrls: false });
    await c.$disconnect();
  });
  it("without a tenant context the database returns nothing (fail closed)", async () => {
    const c = appDb();
    expect(await c.agent.count()).toBe(0);
    expect(await c.tenant.count()).toBe(0);
    expect(await c.auditLog.count()).toBe(0);
    await c.$disconnect();
  });
  it("a missing WHERE clause cannot leak: reads, updates and deletes only touch the bound tenant", async () => {
    // Isolated fixtures prevent other parallel test files from changing the expected row counts.
    const owner = new PrismaClient({ datasources: { db: { url: config.DATABASE_URL } } });
    const ids: string[] = [];
    const c = appDb();
    try {
      const a = (await owner.tenant.create({ data: { slug: uniq("rls-a"), name: "RLS fixture A", agents: { create: { name: "a-agent" } } } })).id;
      ids.push(a);
      const g = (await owner.tenant.create({ data: { slug: uniq("rls-g"), name: "RLS fixture G", agents: { create: { name: "g-agent" } } } })).id;
      ids.push(g);
      // Keep set_config and all RLS assertions on the same pooled connection and transaction.
      await c.$transaction(async (tx) => {
        await ctx(tx, a);
        const mine = await tx.agent.findMany();
        expect(mine.length).toBe(1);
        expect(mine.every((x) => x.tenantId === a)).toBe(true);
        expect((await tx.agent.updateMany({ data: { description: "pwned" } })).count).toBe(mine.length);
        expect((await tx.tenant.findMany()).map((t) => t.id)).toEqual([a]);
        // Explicitly targeting the other tenant still sees nothing.
        expect(await tx.agent.count({ where: { tenantId: g } })).toBe(0);
        expect((await tx.agent.deleteMany({ where: { tenantId: g } })).count).toBe(0);
      });
      expect(await owner.agent.count({ where: { tenantId: a, description: "pwned" } })).toBe(1);
      expect(await owner.agent.count({ where: { tenantId: g, description: "pwned" } })).toBe(0);
      expect(await owner.agent.count({ where: { tenantId: g } })).toBe(1);
      // A later unbound transaction must not inherit the tenant context.
      expect(await c.agent.count()).toBe(0);
    } finally {
      await c.$disconnect();
      try { await owner.tenant.deleteMany({ where: { id: { in: ids } } }); }
      finally { await owner.$disconnect(); }
    }
  });
  it("inserting a row for another tenant is rejected by the policy", async () => {
    const a = await tenantId("acme"), g = await tenantId("globex");
    const c = appDb();
    try {
      await expect(c.$transaction(async (tx) => {
        await ctx(tx, a);
        await tx.agent.create({ data: { tenantId: g, name: uniq("evil") } });
      })).rejects.toThrow();
      await expect(c.$transaction(async (tx) => {
        await ctx(tx, a);
        await tx.apiKey.create({ data: { tenantId: g, name: "x", prefix: uniq("p").slice(0, 10), keyHash: "h", scopes: [] } });
      })).rejects.toThrow();
    } finally { await c.$disconnect(); }
  });
  it("the app-level proxy routes through RLS: an unfiltered query inside a bound request sees only its tenant", async () => {
    const g = await tenantId("globex");
    await runInTenant(g, async () => {
      const rows = await prisma.agent.findMany();
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((x) => x.tenantId === g)).toBe(true);
      const execs = await prisma.$queryRaw<{ tenantId: string }[]>`SELECT "tenantId" FROM "Execution" LIMIT 50`;
      expect(execs.every((x) => x.tenantId === g)).toBe(true);
      const tx = await prisma.$transaction(async (q) => q.document.findMany());
      expect(tx.every((x) => x.tenantId === g)).toBe(true);
    });
    // outside the scope the proxy is back on the owner role: no context leaked
    const outside = await prisma.agent.findMany({ where: { tenantId: await tenantId("acme") }, take: 1 });
    expect(outside.length).toBe(1);
  });
  it("cross-tenant API regression still holds end-to-end under RLS", async () => {
    const a = await login("acme", "builder"), g = await login("globex", "owner");
    const created = await request(app).post("/v1/agents").set(bearer(a)).send({ name: uniq("rls-agent") });
    expect(created.status).toBe(201);
    expect((await request(app).get(`/v1/agents/${created.body.id}`).set(bearer(g))).status).toBe(404);
    expect((await request(app).get("/v1/audit?limit=100").set(bearer(g))).body.items.every((x: any) => x.tenantId !== undefined)).toBe(true);
  });
});

describe("httpOnly cookie authentication", () => {
  const cookies = (r: request.Response) => ((r.headers["set-cookie"] ?? []) as unknown as string[]);
  const jar = (r: request.Response) => cookies(r).map((c) => c.split(";")[0]).join("; ");
  it("login in cookie mode sets HttpOnly SameSite=Strict cookies and returns no tokens in the body", async () => {
    const r = await request(app).post("/v1/auth/login").set("x-auth-mode", "cookie").set("X-Forwarded-For", nextIp()).send({ tenantSlug: "acme", email: "builder@acme.test", password: PW });
    expect(r.status).toBe(200);
    expect(r.body.accessToken).toBeUndefined();
    expect(r.body.refreshToken).toBeUndefined();
    const sc = cookies(r);
    expect(sc.find((c) => c.startsWith("as_at="))).toMatch(/HttpOnly/i);
    expect(sc.find((c) => c.startsWith("as_at="))).toMatch(/SameSite=Strict/i);
    expect(sc.find((c) => c.startsWith("as_rt="))).toMatch(/Path=\/v1\/auth/);
    expect(sc.find((c) => c.startsWith("as_rt="))).toMatch(/HttpOnly/i);
  });
  it("cookie session works for reads; writes need the CSRF header; bearer clients are unaffected", async () => {
    const r = await request(app).post("/v1/auth/login").set("x-auth-mode", "cookie").set("X-Forwarded-For", nextIp()).send({ tenantSlug: "acme", email: "builder@acme.test", password: PW });
    const c = jar(r);
    expect((await request(app).get("/v1/auth/me").set("Cookie", c)).body.role).toBe("AI_BUILDER");
    const noCsrf = await request(app).post("/v1/agents").set("Cookie", c).send({ name: uniq("ck") });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe("csrf");
    expect((await request(app).post("/v1/agents").set("Cookie", c).set("x-csrf-token", "1").send({ name: uniq("ck") })).status).toBe(201);
    expect((await request(app).get("/v1/auth/me").set("Cookie", "as_at=garbage")).status).toBe(401);
  });
  it("refresh from the cookie rotates it; replaying the old refresh cookie revokes the family; logout clears cookies", async () => {
    const r = await request(app).post("/v1/auth/login").set("x-auth-mode", "cookie").set("X-Forwarded-For", nextIp()).send({ tenantSlug: "acme", email: "operator@acme.test", password: PW });
    const old = jar(r);
    const r2 = await request(app).post("/v1/auth/refresh").set("Cookie", old).set("x-auth-mode", "cookie").set("X-Forwarded-For", nextIp()).send({});
    expect(r2.status).toBe(200);
    expect(cookies(r2).some((c) => c.startsWith("as_rt="))).toBe(true);
    expect((await request(app).post("/v1/auth/refresh").set("Cookie", old).set("x-auth-mode", "cookie").set("X-Forwarded-For", nextIp()).send({})).status).toBe(401); // reuse
    expect((await request(app).post("/v1/auth/refresh").set("Cookie", jar(r2)).set("x-auth-mode", "cookie").set("X-Forwarded-For", nextIp()).send({})).status).toBe(401); // family revoked
    const r3 = await request(app).post("/v1/auth/login").set("x-auth-mode", "cookie").set("X-Forwarded-For", nextIp()).send({ tenantSlug: "acme", email: "operator@acme.test", password: PW });
    const out = await request(app).post("/v1/auth/logout").set("Cookie", jar(r3)).send({});
    expect(out.status).toBe(204);
    expect(cookies(out).every((c) => /Expires=Thu, 01 Jan 1970|Max-Age=0/i.test(c))).toBe(true);
  });
});

describe("encryption key rotation", () => {
  it("secrets encrypted under the old key stay readable during rotation and are re-encrypted under the new key", async () => {
    const oldKey = config.ENCRYPTION_KEY;
    const newKey = Buffer.from("0123456789abcdef0123456789ABCDEF").toString("base64");
    const o = await login("acme", "owner");
    const name = uniq("rot");
    const sec = await request(app).post("/v1/secrets").set(bearer(o)).send({ name, value: "rotate-me-please" });
    const before = await system.secret.findUniqueOrThrow({ where: { id: sec.body.id } });
    expect(before.keyId).toBe(keyIdOf(oldKey));
    try {
      (config as any).ENCRYPTION_KEY = newKey; (config as any).ENCRYPTION_KEY_PREVIOUS = oldKey;
      expect(decrypt(before)).toBe("rotate-me-please"); // still readable with only the previous key available as fallback
      const out = await rotateSecrets();
      expect(out.rotated).toBeGreaterThanOrEqual(1);
      const after = await system.secret.findUniqueOrThrow({ where: { id: sec.body.id } });
      expect(after.keyId).toBe(keyIdOf(newKey));
      expect(after.ciphertext).not.toBe(before.ciphertext);
      (config as any).ENCRYPTION_KEY_PREVIOUS = undefined;
      expect(decrypt(after)).toBe("rotate-me-please"); // new key alone is enough
      (config as any).ENCRYPTION_KEY = oldKey;
      expect(() => decrypt(after)).toThrow(); // old key alone no longer works
      expect(encrypt("x").keyId).toBe(keyIdOf(oldKey));
      // restore the DB so later runs/other keys keep working
      (config as any).ENCRYPTION_KEY = newKey; (config as any).ENCRYPTION_KEY_PREVIOUS = oldKey;
      (config as any).ENCRYPTION_KEY = oldKey; (config as any).ENCRYPTION_KEY_PREVIOUS = newKey;
      await rotateSecrets();
    } finally { (config as any).ENCRYPTION_KEY = oldKey; (config as any).ENCRYPTION_KEY_PREVIOUS = undefined; }
    const restored = await system.secret.findUniqueOrThrow({ where: { id: sec.body.id } });
    expect(restored.keyId).toBe(keyIdOf(oldKey));
    expect(decrypt(restored)).toBe("rotate-me-please");
  });
  it("only platform admins can trigger rotation", async () => {
    expect((await request(app).post("/v1/admin/secrets/rotate").set(bearer(await login("acme", "owner")))).status).toBe(403);
    expect((await request(app).post("/v1/admin/secrets/rotate").set(bearer(await login("platform", "admin")))).status).toBe(200);
  });
});

describe("tool schema second-approver governance", () => {
  const schema = (extra = false) => ({ type: "object", properties: { a: { type: "string" }, ...(extra ? { b: { type: "integer" } } : {}) } });
  async function mkTool(tok: string) {
    const name = "gov_" + Math.random().toString(36).slice(2, 8).replace(/[0-9]/g, "z");
    return (await request(app).post("/v1/tools").set(bearer(tok)).send({ name, schema: schema(), config: { kind: "http", method: "GET", urlTemplate: "http://ai:8009/v1/sandbox/orders/{a}", allowedHosts: ["ai"] } })).body;
  }
  it("a schema change is only a proposal until a different owner approves it", async () => {
    const b = await login("acme", "builder"), o = await login("acme", "owner");
    const tool = await mkTool(b);
    const p = await request(app).post(`/v1/tools/${tool.id}/versions`).set(bearer(b)).send({ schema: schema(true) });
    expect(p.status).toBe(202);
    expect((await prisma.tool.findUniqueOrThrow({ where: { id: tool.id } })).schemaVersion).toBe(1); // nothing changed yet
    expect((await request(app).post(`/v1/tool-proposals/${p.body.proposalId}/approve`).set(bearer(b))).status).toBe(403); // builders cannot approve
    expect((await request(app).post(`/v1/tool-proposals/${p.body.proposalId}/approve`).set(bearer(await login("globex", "owner")))).status).toBe(404); // other tenant
    const ok = await request(app).post(`/v1/tool-proposals/${p.body.proposalId}/approve`).set(bearer(o));
    expect(ok.status).toBe(200);
    expect(ok.body.version).toBe(2);
    expect((await request(app).post(`/v1/tool-proposals/${p.body.proposalId}/approve`).set(bearer(o))).status).toBe(409); // already decided
    const vs = await request(app).get(`/v1/tools/${tool.id}/versions`).set(bearer(b));
    expect(vs.body.items.map((x: any) => x.version)).toEqual([2, 1]);
  });
  it("an owner cannot approve their own proposal; a second owner can; rejection changes nothing", async () => {
    const o = await login("acme", "owner");
    const tool = await mkTool(o);
    const p = await request(app).post(`/v1/tools/${tool.id}/versions`).set(bearer(o)).send({ schema: schema(true) });
    const self = await request(app).post(`/v1/tool-proposals/${p.body.proposalId}/approve`).set(bearer(o));
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe("separation_of_duties");
    const email = `${uniq("o2")}@acme.test`.toLowerCase();
    await request(app).post("/v1/members").set(bearer(o)).send({ email, role: "ORG_OWNER", password: "second-owner-pw-1" });
    const l = await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ tenantSlug: "acme", email, password: "second-owner-pw-1" });
    const rej = await request(app).post(`/v1/tool-proposals/${p.body.proposalId}/reject`).set(bearer(l.body.accessToken));
    expect(rej.status).toBe(200);
    expect((await prisma.tool.findUniqueOrThrow({ where: { id: tool.id } })).schemaVersion).toBe(1);
    const p2 = await request(app).post(`/v1/tools/${tool.id}/versions`).set(bearer(o)).send({ schema: schema(true) });
    expect((await request(app).post(`/v1/tool-proposals/${p2.body.proposalId}/approve`).set(bearer(l.body.accessToken))).body.version).toBe(2);
  });
});

describe("tenant APIs", () => {
  it("platform admin creates a tenant with an owner; duplicates and non-admins are refused; the new tenant is isolated", async () => {
    const pa = await login("platform", "admin");
    const slug = "t" + Math.random().toString(36).slice(2, 8).replace(/[^a-z]/g, "x");
    const body = { slug, name: "Closure Test Org", ownerEmail: `owner@${slug}.test`, ownerPassword: "brand-new-owner-pw1" };
    expect((await request(app).post("/v1/admin/tenants").set(bearer(await login("acme", "owner"))).send(body)).status).toBe(403);
    const c = await request(app).post("/v1/admin/tenants").set(bearer(pa)).send(body);
    expect(c.status).toBe(201);
    expect((await request(app).post("/v1/admin/tenants").set(bearer(pa)).send(body)).status).toBe(409);
    expect((await request(app).post("/v1/admin/tenants").set(bearer(pa)).send({ ...body, slug: "Bad Slug" })).status).toBe(400);
    const l = await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ tenantSlug: slug, email: body.ownerEmail, password: body.ownerPassword });
    expect(l.status).toBe(200);
    const tok = l.body.accessToken;
    expect((await request(app).get("/v1/agents").set(bearer(tok))).body.total).toBe(0); // sees none of acme/globex
    expect((await request(app).get("/v1/tenant").set(bearer(tok))).body.slug).toBe(slug);
    expect((await request(app).get("/v1/usage").set(bearer(tok))).body.limits).toBeTruthy();
    // owner can rename; builder cannot
    expect((await request(app).patch("/v1/tenant").set(bearer(tok)).send({ name: "Renamed Org" })).status).toBe(200);
    expect((await request(app).get("/v1/tenant").set(bearer(tok))).body.name).toBe("Renamed Org");
    expect((await request(app).patch("/v1/tenant").set(bearer(await login("acme", "builder"))).send({ name: "x" })).status).toBe(403);
    const list = await request(app).get("/v1/tenants").set(bearer(pa));
    expect(list.body.items.some((t: any) => t.slug === slug)).toBe(true);
  });
});

describe("metrics and alert webhook", () => {
  it("exports request duration histogram and accepts authenticated Alertmanager webhooks only", async () => {
    const m = (await request(app).get("/metrics")).text;
    expect(m).toContain("api_http_request_duration_seconds_bucket");
    expect(m).toContain("api_http_request_duration_seconds_count");
    expect((await request(app).post("/internal/alerts").send({ alerts: [] })).status).toBe(401);
    const ok = await request(app).post("/internal/alerts").set("Authorization", `Bearer ${config.AI_SERVICE_TOKEN}`).send({ alerts: [{ status: "firing", labels: { alertname: "UnitTest" }, annotations: { summary: "s" } }] });
    expect(ok.status).toBe(204);
    expect((await request(app).get("/metrics")).text).toMatch(/api_alerts_received_total [1-9]/);
  });
});
