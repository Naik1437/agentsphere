// Critical guarantees with the REAL BullMQ queue and worker (run with LIVE=1, queues enabled).
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { enqueueExecution } from "../src/lib/ai";
import { prisma, redis } from "../src/lib/infra";
import { app, bearer, login, nextIp, tenantId, uniq } from "./helpers";

const LIVE = process.env.LIVE === "1" && process.env.QUEUE_DISABLED !== "1";
const owner = new PrismaClient();
afterAll(async () => { await owner.$disconnect(); await prisma.$disconnect(); redis.disconnect(); });
const waitFor = async <T>(fn: () => Promise<T | false | null | undefined>, ms = 90_000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("timeout"); await new Promise((r) => setTimeout(r, 750)); }
};
const exec = (id: string) => owner.execution.findUniqueOrThrow({ where: { id } });

async function refundAgent(orderId: string) {
  const tid = await tenantId("acme");
  const name = "q_" + Math.random().toString(36).slice(2, 8).replace(/[0-9]/g, "z");
  const tool = await owner.tool.create({ data: { tenantId: tid, name, requiresApproval: true, schemaJson: { type: "object", properties: { orderId: { type: "string", pattern: "^[A-Za-z0-9-]{1,20}$" } }, required: ["orderId"] } as any, config: { kind: "http", method: "POST", urlTemplate: "http://api:4009/internal/sandbox/refunds", allowedHosts: ["api"] } } });
  const agent = await owner.agent.create({ data: { tenantId: tid, name: uniq("q-agent"), workflow: [{ type: "tool", tool: name, args: { orderId } }] as any } });
  await owner.agentTool.create({ data: { tenantId: tid, agentId: agent.id, toolId: tool.id } });
  await owner.usageLimit.updateMany({ where: { tenantId: tid }, data: { maxExecutionsPerDay: 1_000_000, maxTokensPerDay: 100_000_000 } });
  return { tid, tool, agent };
}

describe.skipIf(!LIVE)("worker queue enabled: approvals, idempotency, spending", () => {
  it("approval granted for an action that was changed before the worker resumed is invalidated; the refund runs only after re-approval, exactly once", async () => {
    const { tid, tool, agent } = await refundAgent("A-1001");
    const b = await login("acme", "builder"), op = await login("acme", "operator");
    const r = await request(app).post("/v1/executions").set(bearer(b)).send({ agentId: agent.id, input: "queue refund" });
    expect(r.status).toBe(202);
    await waitFor(async () => (await exec(r.body.id)).status === "WAITING_APPROVAL"); // the worker paused it
    await owner.tool.update({ where: { id: tool.id }, data: { schemaVersion: 2 } }); // change the action after the request
    expect((await request(app).post(`/v1/approvals/${r.body.id}/decision`).set(bearer(op)).send({ decision: "APPROVED" })).status).toBe(200);
    // worker resumes, sees a different snapshot, re-requests approval instead of calling the tool
    await waitFor(async () => (await owner.approvalEvent.count({ where: { executionId: r.body.id, decision: "REQUESTED" } })) === 2 && (await exec(r.body.id)).status === "WAITING_APPROVAL");
    expect(await owner.toolAction.count({ where: { executionId: r.body.id } })).toBe(0);
    expect(await owner.sandboxRefund.count({ where: { tenantId: tid, idempotencyKey: `${r.body.id}:0` } })).toBe(0);
    expect((await request(app).post(`/v1/approvals/${r.body.id}/decision`).set(bearer(op)).send({ decision: "APPROVED" })).status).toBe(200);
    await waitFor(async () => (await exec(r.body.id)).status === "SUCCEEDED");
    // duplicate deliveries of the same job after completion change nothing
    await Promise.all(Array.from({ length: 5 }, () => enqueueExecution(r.body.id)));
    await new Promise((res) => setTimeout(res, 4000));
    expect(await owner.sandboxRefund.count({ where: { tenantId: tid, idempotencyKey: `${r.body.id}:0` } })).toBe(1);
    expect(await owner.toolAction.count({ where: { executionId: r.body.id } })).toBe(1);
  }, 180_000);

  it("concurrent duplicate jobs for one approved execution produce exactly one refund", async () => {
    const { tid, agent } = await refundAgent("A-1002");
    const b = await login("acme", "builder"), op = await login("acme", "operator");
    const r = await request(app).post("/v1/executions").set(bearer(b)).send({ agentId: agent.id, input: "queue dup" });
    await waitFor(async () => (await exec(r.body.id)).status === "WAITING_APPROVAL");
    await request(app).post(`/v1/approvals/${r.body.id}/decision`).set(bearer(op)).send({ decision: "APPROVED" });
    await Promise.all(Array.from({ length: 6 }, () => enqueueExecution(r.body.id))); // racing workers
    await waitFor(async () => (await exec(r.body.id)).status === "SUCCEEDED");
    await new Promise((res) => setTimeout(res, 3000));
    expect(await owner.sandboxRefund.count({ where: { tenantId: tid, idempotencyKey: `${r.body.id}:0` } })).toBe(1);
  }, 180_000);

  it("spending: concurrent API submissions processed by the worker never exceed the tenant's daily token limit", async () => {
    const pa = await login("platform", "admin");
    const slug = "qs" + Math.random().toString(36).slice(2, 7).replace(/[^a-z]/g, "x");
    const c = await request(app).post("/v1/admin/tenants").set(bearer(pa)).send({ slug, name: "Queue spend", ownerEmail: `owner@${slug}.test`, ownerPassword: "queue-spend-owner-1" });
    await owner.usageLimit.update({ where: { tenantId: c.body.id }, data: { maxTokensPerDay: 1000, maxExecutionsPerDay: 1000 } });
    const tok = (await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ tenantSlug: slug, email: `owner@${slug}.test`, password: "queue-spend-owner-1" })).body.accessToken;
    const ag = await owner.agent.create({ data: { tenantId: c.body.id, name: "spender", workflow: [{ type: "generate" }] as any } });
    const rs = await Promise.all(Array.from({ length: 8 }, () => request(app).post("/v1/executions").set(bearer(tok)).send({ agentId: ag.id, input: "Reply with one word.", tokenBudget: 300 })));
    const accepted = rs.filter((x) => x.status === 202).map((x) => x.body.id);
    expect(accepted.length).toBe(3); // 3 x 300 <= 1000 < 4 x 300
    expect(rs.filter((x) => x.status === 429).length).toBe(5);
    await waitFor(async () => (await owner.execution.count({ where: { id: { in: accepted }, status: { in: ["SUCCEEDED", "FAILED"] } } })) === accepted.length, 150_000);
    const used = await owner.tokenUsage.aggregate({ where: { tenantId: c.body.id }, _sum: { promptTokens: true, completionTokens: true } });
    const total = (used._sum.promptTokens ?? 0) + (used._sum.completionTokens ?? 0);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(1000);
    for (const id of accepted) { const e = await exec(id); expect(e.tokensUsed).toBeLessThanOrEqual(e.tokenBudget); }
    console.log("QUEUE-EVIDENCE " + JSON.stringify({ accepted: accepted.length, refused: 5, tokensUsed: total, limit: 1000 }));
  }, 240_000);
});
