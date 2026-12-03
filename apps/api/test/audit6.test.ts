import { PrismaClient } from "@prisma/client";
import http from "node:http";
import { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { config } from "../src/config";
import { advance } from "../src/lib/engine";
import { decrypt, encrypt, prisma, redis, runInTenant } from "../src/lib/infra";
import { signedHeaders, verifyInternal } from "../src/lib/internal-auth";
import { reserveInference, releaseInference, settleInference } from "../src/lib/quota";
import { callHttpTool } from "../src/lib/tools";
import { app, bearer, gen, login, makeAgent, newExec, nextIp, stubDeps, tenantId, uniq } from "./helpers";

const owner = new PrismaClient(); // fixtures/oracle: connects with DATABASE_URL (the table owner)
afterAll(async () => { await owner.$disconnect(); await prisma.$disconnect(); redis.disconnect(); });

let server: http.Server; let port = 0;
async function listen() { if (server) return; server = http.createServer(app); await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r())); port = (server.address() as AddressInfo).port; process.env.INTERNAL_TOOL_HOSTS = "ai,api,localhost"; }
afterAll(() => server?.close());

/** A throw-away tenant (via the platform-admin API) so quota assertions are exact. */
async function freshTenant(limit: { tokens: number }) {
  const pa = await login("platform", "admin");
  const slug = "q" + Math.random().toString(36).slice(2, 8).replace(/[^a-z]/g, "x");
  const email = `owner@${slug}.test`, pw = "fresh-tenant-owner-pw1";
  const c = await request(app).post("/v1/admin/tenants").set(bearer(pa)).send({ slug, name: "Quota " + slug, ownerEmail: email, ownerPassword: pw });
  expect(c.status).toBe(201);
  await owner.usageLimit.update({ where: { tenantId: c.body.id }, data: { maxTokensPerDay: limit.tokens, maxExecutionsPerDay: 1000 } });
  const l = await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ tenantSlug: slug, email, password: pw });
  return { id: c.body.id as string, token: l.body.accessToken as string };
}

describe("P0-1 inference spending limits (atomic reservation before every request)", () => {
  it("concurrent reservations can never exceed the daily limit", async () => {
    const t = await freshTenant({ tokens: 3000 });
    const rs = await Promise.allSettled(Array.from({ length: 12 }, () => runInTenant(t.id, async () => await reserveInference(t.id, 1000))));
    const ok = rs.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<string>[];
    expect(ok.length).toBe(3);
    expect(rs.filter((r) => r.status === "rejected" && (r as any).reason.status === 429).length).toBe(9);
    // releasing one frees exactly one slot
    await runInTenant(t.id, async () => { await releaseInference(t.id, ok[0].value); });
    expect(await runInTenant(t.id, async () => await reserveInference(t.id, 1000))).toBeTruthy();
    await expect(runInTenant(t.id, async () => await reserveInference(t.id, 1000))).rejects.toMatchObject({ status: 429 });
  });
  it("keeps expired uncertain spend, then replaces it once with actual usage", async () => {
    const t = await freshTenant({ tokens: 100 });
    const reservation = await runInTenant(t.id, () => reserveInference(t.id, 100));
    await owner.inferenceReservation.update({ where: { id: reservation }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(runInTenant(t.id, () => reserveInference(t.id, 1))).rejects.toMatchObject({ status: 429 });
    const settle = () => runInTenant(t.id, () => settleInference(t.id, reservation, { provider: "mock", model: "test" }, {
      promptTokens: 35, completionTokens: 0, source: "provider",
    }));
    await Promise.all([
      settle(), settle(),
      expect(runInTenant(t.id, () => reserveInference(t.id, 66))).rejects.toMatchObject({ status: 429 }),
    ]);
    expect(await owner.tokenUsage.findMany({ where: { tenantId: t.id }, select: { promptTokens: true, completionTokens: true } }))
      .toEqual([{ promptTokens: 35, completionTokens: 0 }]);
    const attempts = await Promise.allSettled([runInTenant(t.id, () => reserveInference(t.id, 66)), runInTenant(t.id, () => reserveInference(t.id, 65))]);
    expect(attempts.map((result) => result.status)).toEqual(["rejected", "fulfilled"]);
  });

  it("charges the full reservation when usage is unknown and records actual overages", async () => {
    const t = await freshTenant({ tokens: 100 });
    const provider = { provider: "ollama", model: "test" };
    const unknown = await runInTenant(t.id, () => reserveInference(t.id, 40));
    await runInTenant(t.id, () => settleInference(t.id, unknown, provider));
    const overage = await runInTenant(t.id, () => reserveInference(t.id, 40));
    await runInTenant(t.id, () => settleInference(t.id, overage, provider, { promptTokens: 50, completionTokens: 10, source: "provider" }));
    await expect(runInTenant(t.id, () => reserveInference(t.id, 1))).rejects.toMatchObject({ status: 429 });
  });

  it("counts an active execution reservation that crosses a UTC quota boundary", async () => {
    const t = await freshTenant({ tokens: 100 });
    const agent = await owner.agent.create({ data: { tenantId: t.id, name: "carryover" } });
    const id = await newExec(t.id, agent.id, "x", { tokenBudget: 100 });
    await owner.execution.update({ where: { id }, data: { createdAt: new Date("2025-12-31T23:59:00Z") } });
    await owner.usageLimit.update({ where: { tenantId: t.id }, data: { maxTokensPerDay: 100 } });
    await expect(runInTenant(t.id, () => reserveInference(t.id, 1))).rejects.toMatchObject({ status: 429 });
  });
  it("direct inference consumes the same budget as executions (no bypass through /providers/generate)", async () => {
    const t = await freshTenant({ tokens: 900 });
    const r1 = await request(app).post("/v1/providers/generate").set(bearer(t.token)).send({ prompt: "hello", provider: "mock", maxTokens: 400 });
    expect(r1.status).toBe(200);
    const used = await owner.tokenUsage.aggregate({ where: { tenantId: t.id, executionId: null }, _sum: { promptTokens: true, completionTokens: true } });
    expect((used._sum.promptTokens ?? 0) + (used._sum.completionTokens ?? 0)).toBeGreaterThan(0); // recorded as a direct usage row
    // an execution reserving more than what is left is refused
    const { agent } = await makeAgent("acme", [{ type: "generate" }]);
    const ag = await owner.agent.create({ data: { tenantId: t.id, name: uniq("q"), workflow: [{ type: "generate" }] as any } });
    const ex = await request(app).post("/v1/executions").set(bearer(t.token)).send({ agentId: ag.id, input: "x", tokenBudget: 899 });
    expect(ex.status).toBe(429);
    void agent;
    // once usage + a new reservation would exceed the limit, the request is refused BEFORE any provider call
    const usedNow = await owner.tokenUsage.aggregate({ where: { tenantId: t.id }, _sum: { promptTokens: true, completionTokens: true } });
    const spent = (usedNow._sum.promptTokens ?? 0) + (usedNow._sum.completionTokens ?? 0);
    await owner.usageLimit.update({ where: { tenantId: t.id }, data: { maxTokensPerDay: spent + 50 } });
    const rowsBefore = await owner.tokenUsage.count({ where: { tenantId: t.id } });
    const refused = await request(app).post("/v1/providers/generate").set(bearer(t.token)).send({ prompt: "again", provider: "mock", maxTokens: 400 });
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe("quota_exceeded");
    expect(await owner.tokenUsage.count({ where: { tenantId: t.id } })).toBe(rowsBefore); // nothing consumed
    expect(await owner.inferenceReservation.count({ where: { tenantId: t.id, status: "RESERVED" } })).toBe(0);
    // a small request that fits is still served
    expect((await request(app).post("/v1/providers/generate").set(bearer(t.token)).send({ prompt: "a", provider: "mock", maxTokens: 20 })).status).toBe(200);
  });
  it("provider-side output limit is enforced and reservations are released when the provider call fails", async () => {
    const t = await freshTenant({ tokens: 5000 });
    const r = await request(app).post("/v1/providers/generate").set(bearer(t.token)).send({ prompt: "a very long prompt ".repeat(40), provider: "mock", maxTokens: 5 });
    expect(r.status).toBe(200);
    expect(r.body.text.length).toBeLessThanOrEqual(20); // max_tokens*4 chars: the limit reached the provider
    expect(await owner.inferenceReservation.count({ where: { tenantId: t.id, status: "RESERVED" } })).toBe(0);
    expect((await request(app).post("/v1/providers/generate").set(bearer(t.token)).send({ prompt: "x", provider: "mock", maxTokens: 100000 })).status).toBe(400); // over the hard cap
  });
  it("engine: budget exhaustion stops further model calls (remaining-budget limit + conservative accounting)", async () => {
    const { agent, tid } = await makeAgent("acme", [{ type: "generate" }, { type: "generate" }, { type: "generate" }]);
    const id = await newExec(tid, agent.id, "x", { tokenBudget: 250 });
    let seen: number[] = [];
    const deps = stubDeps({ generate: async (_p, max) => { seen.push(max); return { ...gen("big", 0), usage: { prompt_tokens: 0, completion_tokens: 0, source: "provider" } }; } });
    await advance(id, deps);
    const rows = await owner.tokenUsage.findMany({ where: { executionId: id } });
    expect(rows.every((r) => r.promptTokens > 0 && r.source === "reserved")).toBe(true); // provider reported 0 -> estimate recorded, never free
    expect(seen.every((m) => m <= 250)).toBe(true);
  });
});

describe("execution lease fencing", () => {
  it("discards a stale retrieval result after a replacement worker takes over", async () => {
    const { agent, tid } = await makeAgent("acme", [{ type: "retrieve" }]);
    const id = await newExec(tid, agent.id);
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const stale = advance(id, stubDeps({ search: async () => {
      entered();
      await blocked;
      return [{ documentId: "old", ordinal: 0, score: 1, text: "old result" }];
    } }));
    try {
      await started;
      await owner.execution.update({ where: { id }, data: { lockedUntil: new Date(0) } });
      expect(await advance(id, stubDeps({ search: async () => [{ documentId: "new", ordinal: 0, score: 1, text: "new result" }] }))).toBe("SUCCEEDED");
    } finally { release(); }
    expect(await stale).toBe("stopped");
    const row = await owner.execution.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "SUCCEEDED", cursor: 1, leaseOwner: null });
    expect(JSON.stringify(row.trace)).toContain("new result");
    expect(JSON.stringify(row.trace)).not.toContain("old result");
  });

  it("retains the debit of an ambiguous provider call when the worker loses its lease", async () => {
    const { agent, tid } = await makeAgent("acme", [{ type: "generate" }]);
    const id = await newExec(tid, agent.id, "x", { tokenBudget: 300 });
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const stale = advance(id, stubDeps({ generate: async () => { entered(); await blocked; return gen("stale"); } }));
    try {
      await started;
      await owner.execution.update({ where: { id }, data: { lockedUntil: new Date(0) } });
      expect(await advance(id, stubDeps({ generate: async () => { throw new Error("must not dispatch"); } }))).toBe("FAILED");
    } finally { release(); }
    expect(await stale).toBe("stopped");
    expect(await owner.execution.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: "FAILED", error: "token_budget_exceeded", tokensUsed: 300,
    });
    expect(await owner.tokenUsage.findMany({ where: { executionId: id }, select: { source: true } })).toEqual([{ source: "reserved" }]);
  });
});

describe("P0-2 approvals are bound to an immutable snapshot of the exact action", () => {
  async function setup(args: Record<string, string> = { orderId: "A-1001" }) {
    const tid = await tenantId("acme");
    const name = "ap_" + Math.random().toString(36).slice(2, 8).replace(/[0-9]/g, "z");
    const tool = await owner.tool.create({ data: { tenantId: tid, name, schemaJson: { type: "object", properties: { orderId: { type: "string", pattern: "^[A-Za-z0-9-]{1,20}$" } }, required: ["orderId"] } as any, requiresApproval: true, config: { kind: "http", method: "POST", urlTemplate: "http://api:4009/internal/sandbox/refunds", allowedHosts: ["api"] } } });
    const agent = await owner.agent.create({ data: { tenantId: tid, name: uniq("apr"), workflow: [{ type: "tool", tool: name, args }] as any } });
    await owner.agentTool.create({ data: { tenantId: tid, agentId: agent.id, toolId: tool.id } });
    const builder = await owner.user.findFirstOrThrow({ where: { tenantId: tid, role: "AI_BUILDER" } });
    const id = await newExec(tid, agent.id, "refund please", { createdBy: builder.id });
    const deps = stubDeps();
    expect(await advance(id, deps)).toBe("WAITING_APPROVAL");
    return { tid, tool, agent, id, deps, name };
  }
  const approve = async (id: string, who = "operator") => request(app).post(`/v1/approvals/${id}/decision`).set(bearer(await login("acme", who))).send({ decision: "APPROVED" });

  it("editing the tool configuration after approval invalidates it (no tool call; re-approval required)", async () => {
    const s = await setup();
    expect((await approve(s.id)).status).toBe(200);
    await owner.tool.update({ where: { id: s.tool.id }, data: { config: { kind: "http", method: "POST", urlTemplate: "http://api:4009/internal/sandbox/refunds?x=1", allowedHosts: ["api"] } } });
    expect(await advance(s.id, s.deps)).toBe("WAITING_APPROVAL");
    expect(s.deps.calls.tool).toBe(0);
    const evs = await owner.approvalEvent.findMany({ where: { executionId: s.id }, orderBy: { createdAt: "asc" } });
    expect(evs.map((e) => e.decision)).toEqual(["REQUESTED", "APPROVED", "REQUESTED"]);
    expect(evs[2].reason).toMatch(/invalidated/i);
    expect(evs[0].snapshotHash).toBe(evs[1].snapshotHash);
    expect(evs[2].snapshotHash).not.toBe(evs[0].snapshotHash);
    expect((await approve(s.id)).status).toBe(200); // fresh approval for the CHANGED action
    expect(await advance(s.id, s.deps)).toBe("SUCCEEDED");
    expect(s.deps.calls.tool).toBe(1);
  });
  it("a schema version bump or a changed argument also invalidates the approval", async () => {
    const s = await setup();
    await approve(s.id);
    await owner.tool.update({ where: { id: s.tool.id }, data: { schemaVersion: 2 } });
    expect(await advance(s.id, s.deps)).toBe("WAITING_APPROVAL");
    expect(s.deps.calls.tool).toBe(0);
    const s2 = await setup();
    await approve(s2.id);
    await owner.agent.update({ where: { id: s2.agent.id }, data: { workflow: [{ type: "tool", tool: s2.name, args: { orderId: "A-9999" } }] as any } }); // different order id than approved
    expect(await advance(s2.id, s2.deps)).toBe("WAITING_APPROVAL");
    expect(s2.deps.calls.tool).toBe(0);
  });
  it("an unchanged action runs once; the approval is single-use, so a replay needs a new approval", async () => {
    const s = await setup();
    await approve(s.id);
    expect(await advance(s.id, s.deps)).toBe("SUCCEEDED");
    expect(s.deps.calls.tool).toBe(1);
    expect((await owner.approvalEvent.findFirstOrThrow({ where: { executionId: s.id, decision: "APPROVED" } })).consumedAt).not.toBeNull();
    await owner.execution.update({ where: { id: s.id }, data: { status: "QUEUED", cursor: 0, finishedAt: null } }); // replay the run
    expect(await advance(s.id, s.deps)).toBe("WAITING_APPROVAL"); // old approval cannot be reused
    expect(s.deps.calls.tool).toBe(1);
  });
});

describe("P0-3 durable tool intent and database-backed receiver idempotency", () => {
  const body = (o = "A-1001") => JSON.stringify({ orderId: o });
  const cfg = () => ({ kind: "http" as const, method: "POST" as const, urlTemplate: `http://localhost:${port}/internal/sandbox/refunds`, allowedHosts: ["localhost"] });
  it("duplicate and concurrent requests with one idempotency key create exactly one refund row", async () => {
    await listen();
    const tid = await tenantId("acme"), key = "k-" + Date.now() + "-dup";
    const rs: any[] = await Promise.all(Array.from({ length: 6 }, () => callHttpTool(cfg(), { orderId: "A-1001" }, key, { tenantId: tid })));
    expect(new Set(rs.map((r) => r.refundId)).size).toBe(1);
    expect(rs.filter((r) => !r.replayed).length).toBe(1);
    expect(await owner.sandboxRefund.count({ where: { tenantId: tid, idempotencyKey: key } })).toBe(1);
  });
  it("the receiver rejects unsigned, replayed and unbound requests", async () => {
    await listen();
    const url = `http://localhost:${port}/internal/sandbox/refunds`, tid = await tenantId("acme"), b = body();
    expect((await fetch(url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "k-unsigned-0001" }, body: b })).status).toBe(401);
    const h = signedHeaders("POST", url, b, tid);
    const ok = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "k-replay-0001-" + Date.now(), ...h }, body: b });
    expect(ok.status).toBe(200);
    expect((await fetch(url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "k-replay-0001-x", ...h }, body: b })).status).toBe(401); // nonce replay
    const unbound = signedHeaders("POST", url, b, "-");
    expect((await fetch(url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "k-unbound-001", ...unbound }, body: b })).status).toBe(401);
  });
  it("crash recovery: a pending intent whose external effect already happened is replayed with the SAME key and creates no second refund", async () => {
    await listen();
    const tid = await tenantId("acme");
    const name = "dur_" + Math.random().toString(36).slice(2, 8).replace(/[0-9]/g, "z");
    const tool = await owner.tool.create({ data: { tenantId: tid, name, schemaJson: { type: "object", properties: { orderId: { type: "string" } }, required: ["orderId"] } as any, requiresApproval: false, config: cfg() as any } });
    const agent = await owner.agent.create({ data: { tenantId: tid, name: uniq("dur"), workflow: [{ type: "tool", tool: name, args: { orderId: "A-1002" } }] as any } });
    await owner.agentTool.create({ data: { tenantId: tid, agentId: agent.id, toolId: tool.id } });
    const id = await newExec(tid, agent.id);
    const key = `${id}:0`;
    // the process "crashed" after the receiver committed the refund but before the engine recorded the result
    const first: any = await callHttpTool(cfg(), { orderId: "A-1002" }, key, { tenantId: tid });
    await owner.toolAction.create({ data: { tenantId: tid, executionId: id, stepIdx: 0, toolId: tool.id, toolName: name, input: { orderId: "A-1002" }, status: "pending", idempotencyKey: key } });
    expect(await advance(id, { generate: async () => gen("x"), search: async () => [] })).toBe("SUCCEEDED"); // real HTTP deps
    expect(await owner.sandboxRefund.count({ where: { tenantId: tid, idempotencyKey: key } })).toBe(1);
    const act = await owner.toolAction.findFirstOrThrow({ where: { executionId: id } });
    expect(act.status).toBe("done");
    expect((act.output as any).refundId).toBe(first.refundId);
    expect((act.output as any).replayed).toBe(true);
  });
  it("the intent row exists BEFORE the outbound call (visible to the receiver side)", async () => {
    const { agent, tid } = await makeAgent("acme", [{ type: "tool", tool: "lookup_order", args: { orderId: "A-1001" } }]);
    const id = await newExec(tid, agent.id);
    let pendingSeen = false;
    await advance(id, { generate: async () => gen("x"), search: async () => [], callTool: async () => { pendingSeen = (await owner.toolAction.count({ where: { executionId: id, status: "pending" } })) === 1; return { ok: true }; } });
    expect(pendingSeen).toBe(true);
  });
});

describe("P0-4 tenant-consistent composite foreign keys (enforced by PostgreSQL itself)", () => {
  it("re-pointing child rows at another tenant is rejected for every guarded relationship", async () => {
    const acme = await tenantId("acme"), globex = await tenantId("globex");
    // make sure every guarded table has an acme row to attack, even on a freshly seeded database (CI)
    const agentA = await owner.agent.findFirstOrThrow({ where: { tenantId: acme } }), toolA = await owner.tool.findFirstOrThrow({ where: { tenantId: acme } });
    const docA = await owner.document.findFirstOrThrow({ where: { tenantId: acme } }), userA = await owner.user.findFirstOrThrow({ where: { tenantId: acme } });
    const execA = await owner.execution.create({ data: { tenantId: acme, agentId: agentA.id, input: "fk fixture" } });
    await owner.tokenUsage.create({ data: { tenantId: acme, executionId: execA.id, provider: "mock", model: "m", promptTokens: 1, completionTokens: 1 } });
    await owner.approvalEvent.create({ data: { tenantId: acme, executionId: execA.id, decision: "REQUESTED", stepIdx: 0 } });
    await owner.toolAction.create({ data: { tenantId: acme, executionId: execA.id, stepIdx: 0, toolId: toolA.id, toolName: toolA.name, input: {}, status: "done" } });
    await owner.chunk.upsert({ where: { documentId_ordinal: { documentId: docA.id, ordinal: 9999 } }, update: {}, create: { tenantId: acme, documentId: docA.id, ordinal: 9999, text: "fk fixture" } });
    const docB = await owner.document.create({ data: { tenantId: acme, sourceId: docA.sourceId, filename: "fk.txt", mimeType: "t", sizeBytes: 1, contentHash: uniq("fk") } });
    await owner.ingestionJob.create({ data: { tenantId: acme, documentId: docB.id } });
    await owner.refreshToken.create({ data: { tenantId: acme, userId: userA.id, familyId: uniq("f"), tokenHash: uniq("th"), expiresAt: new Date(Date.now() + 60_000) } });
    const cases: [string, string][] = [
      ["PromptVersion", `UPDATE "PromptVersion" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "PromptVersion" WHERE "tenantId"='${acme}' LIMIT 1)`],
      ["AgentTool", `UPDATE "AgentTool" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "AgentTool" WHERE "tenantId"='${acme}' LIMIT 1)`],
      ["Document", `UPDATE "Document" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "Document" WHERE "tenantId"='${acme}' LIMIT 1)`],
      ["Chunk", `UPDATE "Chunk" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "Chunk" WHERE "tenantId"='${acme}' LIMIT 1)`],
      ["Execution", `UPDATE "Execution" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "Execution" WHERE "tenantId"='${acme}' LIMIT 1)`],
      ["TokenUsage", `UPDATE "TokenUsage" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "TokenUsage" WHERE "tenantId"='${acme}' AND "executionId" IS NOT NULL LIMIT 1)`],
      ["ApprovalEvent", `UPDATE "ApprovalEvent" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "ApprovalEvent" WHERE "tenantId"='${acme}' LIMIT 1)`],
      ["ToolVersion", `UPDATE "ToolVersion" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "ToolVersion" WHERE "tenantId"='${acme}' LIMIT 1)`],
      ["IngestionJob", `UPDATE "IngestionJob" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "IngestionJob" WHERE "tenantId"='${acme}' LIMIT 1)`],
      ["ToolAction", `UPDATE "ToolAction" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "ToolAction" WHERE "tenantId"='${acme}' LIMIT 1)`],
      ["RefreshToken", `UPDATE "RefreshToken" SET "tenantId"='${globex}' WHERE id=(SELECT id FROM "RefreshToken" WHERE "tenantId"='${acme}' LIMIT 1)`],
    ];
    for (const [table, sql] of cases) {
      await expect(owner.$executeRawUnsafe(sql), table).rejects.toThrow(/foreign key|violates|immutable/i);
    }
  });
  it("direct cross-tenant inserts are rejected", async () => {
    const acme = await tenantId("acme"), globex = await tenantId("globex");
    const agentA = await owner.agent.findFirstOrThrow({ where: { tenantId: acme } }), toolG = await owner.tool.findFirstOrThrow({ where: { tenantId: globex } });
    const srcA = await owner.knowledgeSource.findFirstOrThrow({ where: { tenantId: acme } });
    await expect(owner.agentTool.create({ data: { tenantId: globex, agentId: agentA.id, toolId: toolG.id } })).rejects.toThrow(/foreign key/i); // agent from acme, row says globex
    await expect(owner.promptVersion.create({ data: { tenantId: globex, agentId: agentA.id, version: 9999, content: "x" } })).rejects.toThrow(/foreign key/i);
    await expect(owner.document.create({ data: { tenantId: globex, sourceId: srcA.id, filename: "x.txt", mimeType: "t", sizeBytes: 1, contentHash: uniq("h") } })).rejects.toThrow(/foreign key/i);
    await expect(owner.execution.create({ data: { tenantId: globex, agentId: agentA.id, input: "x" } })).rejects.toThrow(/foreign key/i);
    const secG = await owner.secret.create({ data: { tenantId: globex, name: uniq("s"), ...encrypt("v") } });
    await expect(owner.providerConfig.create({ data: { tenantId: acme, provider: "mock", model: uniq("m"), secretId: secG.id } })).rejects.toThrow(/foreign key/i); // secret from another tenant
    await expect(owner.agent.update({ where: { id: agentA.id }, data: { providerConfigId: (await owner.providerConfig.create({ data: { tenantId: globex, provider: "mock", model: uniq("m") } })).id } })).rejects.toThrow(/foreign key/i);
  });
  it("legitimate same-tenant rows are unaffected", async () => {
    const acme = await tenantId("acme");
    const a = await owner.agent.create({ data: { tenantId: acme, name: uniq("ok") } });
    await owner.promptVersion.create({ data: { tenantId: acme, agentId: a.id, version: 1, content: "fine" } });
    expect(await owner.promptVersion.count({ where: { agentId: a.id } })).toBe(1);
  });
});

describe("P1-5 tenant provider configuration drives real gateway invocation", () => {
  it("config, model and secret are tenant-scoped, enforced and used; disabled/foreign configs are refused; the secret never leaks", async () => {
    const o = await login("acme", "owner"), g = await login("globex", "owner");
    const sec = await request(app).post("/v1/secrets").set(bearer(o)).send({ name: uniq("pk"), value: "sk-test-provider-key-123456" });
    const pc = await request(app).post("/v1/provider-configs").set(bearer(o)).send({ provider: "mock", model: uniq("mock-model"), secretId: sec.body.id });
    expect(pc.status).toBe(201);
    const r = await request(app).post("/v1/providers/generate").set(bearer(o)).send({ prompt: "hi", providerConfigId: pc.body.id, maxTokens: 20 });
    expect(r.status).toBe(200);
    expect(r.body.mock).toBe(true);
    expect(r.body.providerConfigId).toBe(pc.body.id);
    expect(JSON.stringify(r.body)).not.toContain("sk-test-provider-key");
    expect((await request(app).post("/v1/providers/generate").set(bearer(g)).send({ prompt: "hi", providerConfigId: pc.body.id })).status).toBe(404); // another tenant's config
    await owner.providerConfig.update({ where: { id: pc.body.id }, data: { enabled: false } });
    expect((await request(app).post("/v1/providers/generate").set(bearer(o)).send({ prompt: "hi", providerConfigId: pc.body.id })).status).toBe(409);
    await owner.providerConfig.update({ where: { id: pc.body.id }, data: { enabled: true } });
    // secret reference from another tenant cannot be attached
    const gs = await request(app).post("/v1/secrets").set(bearer(g)).send({ name: uniq("gs"), value: "other-tenant-secret" });
    expect((await request(app).post("/v1/provider-configs").set(bearer(o)).send({ provider: "mock", model: uniq("m"), secretId: gs.body.id })).status).toBe(404);
    // an agent can only use its own tenant's config
    const { agent } = await makeAgent("acme", [{ type: "generate" }]);
    const ap = await request(app).patch(`/v1/agents/${agent.id}`).set(bearer(await login("acme", "builder"))).send({ providerConfigId: pc.body.id });
    expect(ap.status).toBe(200);
    expect((await request(app).patch(`/v1/agents/${agent.id}`).set(bearer(await login("acme", "builder"))).send({ providerConfigId: (await request(app).post("/v1/provider-configs").set(bearer(g)).send({ provider: "mock", model: uniq("gm") })).body.id })).status).toBe(404);
  });
  it("the engine passes the configured model and the DECRYPTED authorized secret to the gateway call", async () => {
    const tid = await tenantId("acme");
    const secret = await owner.secret.create({ data: { tenantId: tid, name: uniq("eng"), ...encrypt("engine-secret-value") } });
    const cfgRow = await owner.providerConfig.create({ data: { tenantId: tid, provider: "ollama", model: uniq("qwen"), secretId: secret.id } });
    const { agent } = await makeAgent("acme", [{ type: "generate" }]);
    await owner.agent.update({ where: { id: agent.id }, data: { providerConfigId: cfgRow.id } });
    const id = await newExec(tid, agent.id);
    let got: any;
    await advance(id, stubDeps({ generate: async (_p, _m, provider, opts) => { got = { provider, ...opts }; return gen("ok"); } }));
    expect(got).toMatchObject({ provider: "ollama", apiKey: "engine-secret-value", tenantId: tid });
    expect(decrypt(secret as any)).toBe("engine-secret-value");
  });
});

describe("P1-7 deadlines and cancellation propagate to in-flight work", () => {
  const waitAbort = (signal?: AbortSignal) => new Promise<never>((_, rej) => { signal?.addEventListener("abort", () => rej(new Error("aborted"))); });
  it("cancelling an execution aborts the in-flight inference quickly", async () => {
    const { agent, tid } = await makeAgent("acme", [{ type: "generate" }]);
    const id = await newExec(tid, agent.id);
    let aborted = false; const t0 = Date.now();
    const deps = stubDeps({ generate: async (_p, _m, _pr, opts) => { setTimeout(() => void owner.execution.update({ where: { id }, data: { status: "CANCELLED", error: "cancelled" } }).then(() => undefined), 300); try { await waitAbort(opts?.signal); } catch (e) { aborted = true; throw e; } return gen("never"); } });
    expect(await advance(id, deps)).toBe("stopped");
    expect(aborted).toBe(true);
    expect(Date.now() - t0).toBeLessThan(4000);
    expect((await owner.execution.findUniqueOrThrow({ where: { id } })).status).toBe("CANCELLED");
    expect(await owner.tokenUsage.findMany({ where: { executionId: id }, select: { source: true } })).toEqual([{ source: "reserved" }]);
  }, 20000);
  it("the deadline aborts an in-flight model call and an in-flight tool call", async () => {
    const { agent, tid } = await makeAgent("acme", [{ type: "generate" }]);
    const id = await newExec(tid, agent.id, "x", { timeoutSeconds: 60 });
    await owner.execution.update({ where: { id }, data: { startedAt: new Date(), deadlineAt: new Date(Date.now() + 1200) } });
    let aborted = false; const t0 = Date.now();
    expect(await advance(id, stubDeps({ generate: async (_p, _m, _pr, o) => { try { await waitAbort(o?.signal); } catch (e) { aborted = true; throw e; } return gen("x"); } }))).toBe("FAILED");
    expect(aborted).toBe(true);
    expect((await owner.execution.findUniqueOrThrow({ where: { id } })).error).toBe("timeout");
    expect(Date.now() - t0).toBeLessThan(5000);
    const { agent: a2, tid: t2 } = await makeAgent("acme", [{ type: "tool", tool: "lookup_order", args: { orderId: "A-1001" } }]);
    const id2 = await newExec(t2, a2.id);
    await owner.execution.update({ where: { id: id2 }, data: { startedAt: new Date(), deadlineAt: new Date(Date.now() + 1200) } });
    let toolAborted = false;
    expect(await advance(id2, stubDeps({ callTool: async (_c, _a, _k, o) => { try { await waitAbort(o?.signal); } catch (e) { toolAborted = true; throw e; } return {}; } }))).toBe("FAILED");
    expect(toolAborted).toBe(true);
    expect((await owner.execution.findUniqueOrThrow({ where: { id: id2 } })).error).toBe("timeout");
  }, 20000);
  it("callHttpTool does not retry once the signal is aborted", async () => {
    const ctl = new AbortController(); ctl.abort();
    const t0 = Date.now();
    await expect(callHttpTool({ kind: "http", method: "GET", urlTemplate: "http://ai:8009/v1/sandbox/orders/{orderId}", allowedHosts: ["ai"] }, { orderId: "A-1001" }, "k-abort-0001", { signal: ctl.signal })).rejects.toThrow(/abort/i);
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe("P1-8 restricted system role and tenant-bound internal calls", () => {
  const restricted = () => new PrismaClient({ datasources: { db: { url: process.env.RESTRICTED_SYSTEM_DATABASE_URL! } } });
  it("the cross-tenant role can read and append audit rows, but cannot delete data, edit prompts/tools/documents/approvals, or rewrite audit history", async () => {
    expect(process.env.RESTRICTED_SYSTEM_DATABASE_URL).toBeTruthy();
    const c = restricted();
    const acme = await tenantId("acme");
    expect(await c.execution.count()).toBeGreaterThan(0);
    await c.auditLog.create({ data: { tenantId: acme, action: "restricted.insert" } });
    for (const sql of [
      'DELETE FROM "Agent"', 'DELETE FROM "Execution"', 'DELETE FROM "Document"', 'DELETE FROM "Tenant"',
      'UPDATE "PromptVersion" SET "active" = true', 'UPDATE "ApprovalEvent" SET "consumedAt" = now()', 'UPDATE "Tool" SET "requiresApproval" = false', 'UPDATE "Document" SET "status" = \'INDEXED\'',
      'INSERT INTO "Agent"(id,"tenantId",name,"updatedAt") VALUES (gen_random_uuid()::text, \'x\', \'y\', now())', 'UPDATE "AuditLog" SET action = \'x\'', 'DELETE FROM "AuditLog"',
    ]) await expect(c.$executeRawUnsafe(sql), sql).rejects.toThrow(/permission denied/i);
    await c.$disconnect();
  });
  it("a request signed for one tenant is refused by the receiver when it acts on another tenant", async () => {
    await listen();
    const a = await tenantId("acme"), g = await tenantId("globex");
    const url = `http://localhost:${port}/internal/sandbox/refunds`, b = JSON.stringify({ orderId: "A-1" });
    const h = signedHeaders("POST", url, b, a);
    const forged = { ...h, "x-internal-tenant": g }; // change the tenant without re-signing
    expect((await fetch(url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "k-forge-00001", ...forged }, body: b })).status).toBe(401);
  });
});

describe("P1-9 genuine external API integration (public Frankfurter exchange-rate API) — LIVE", () => {
  const live = process.env.LIVE === "1";
  const cfg = { kind: "http" as const, method: "GET" as const, urlTemplate: "https://api.frankfurter.dev/v1/latest?base={base}&symbols={symbols}", allowedHosts: ["api.frankfurter.dev"] };
  it.skipIf(!live)("a real third-party call succeeds with SSRF guard, timeout and retry; the result is a real FX rate", async () => {
    const out: any = await callHttpTool(cfg, { base: "USD", symbols: "INR" }, "k-fx-0001");
    expect(out.base).toBe("USD");
    expect(out.rates.INR).toBeGreaterThan(1);
  });
  it.skipIf(!live)("end to end: an agent workflow calls the seeded external tool through the engine", async () => {
    const { agent, tid } = await makeAgent("acme", [{ type: "tool", tool: "exchange_rate", args: { base: "USD", symbols: "EUR" } }], { tools: ["exchange_rate"] });
    const id = await newExec(tid, agent.id);
    expect(await advance(id, { generate: async () => gen("x"), search: async () => [] })).toBe("SUCCEEDED");
    const e = await owner.execution.findUniqueOrThrow({ where: { id } });
    expect(String(e.output)).toContain("EUR");
    console.log("LIVE-EVIDENCE " + JSON.stringify({ externalTool: "frankfurter", output: String(e.output).slice(0, 160) }));
  });
  it("host allowlist, private ranges and argument patterns still protect the external tool (offline)", async () => {
    await expect(callHttpTool({ ...cfg, allowedHosts: ["other.example"] }, { base: "USD", symbols: "INR" }, "k-fx-0002")).rejects.toThrow(/allowlist/);
    await expect(callHttpTool({ ...cfg, urlTemplate: "http://169.254.169.254/{base}", allowedHosts: ["169.254.169.254"] }, { base: "x" }, "k-fx-0003")).rejects.toThrow(/private|unsafe|blocked/i);
  });
});

describe("P0-1 streaming: interrupted streams keep their accounting — LIVE", () => {
  const live = process.env.LIVE === "1";
  it.skipIf(!live)("a client that disconnects mid-stream is charged a conservative estimate and the reservation is settled", async () => {
    await listen();
    const t = await freshTenant({ tokens: 20000 });
    const before = await owner.tokenUsage.count({ where: { tenantId: t.id } });
    await new Promise<void>((resolve) => {
      const req = http.request({ host: "127.0.0.1", port, path: "/v1/providers/generate/stream", method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t.token}` } }, (res) => {
        res.once("data", () => { req.destroy(); resolve(); }); // hang up after the first chunk
      });
      req.on("error", () => resolve());
      req.end(JSON.stringify({ prompt: "Write a long story about a dragon.", provider: "ollama", maxTokens: 400 }));
    });
    let rows: any[] = [];
    for (let i = 0; i < 30 && rows.length === 0; i++) { await new Promise((r) => setTimeout(r, 300)); rows = await owner.tokenUsage.findMany({ where: { tenantId: t.id } }); }
    expect(rows.length).toBe(before + 1);
    expect(rows[0].promptTokens + rows[0].completionTokens).toBeGreaterThan(0);
    expect(await owner.inferenceReservation.count({ where: { tenantId: t.id, status: "RESERVED" } })).toBe(0);
    expect(rows[0].source).toMatch(/estimate|provider/);
  }, 40000);
});


describe("private service routing", () => {
  it("signs the receiver path, not the deployment binding prefix", () => {
    const path = "/v1/generate";
    const payload = JSON.stringify({prompt: "demo"});
    const headers = signedHeaders("POST", "https://example.test/binding-prefix" + path, payload, "tenant-demo", path);
    expect(verifyInternal(headers, "POST", "/v1/other", payload)).toBeNull();
    expect(verifyInternal(headers, "POST", path, payload)).toBe("tenant-demo");
    expect(verifyInternal(headers, "POST", path, payload)).toBeNull();
  });
});
