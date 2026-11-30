// A15 incident simulations. Each scenario: reproduce -> detect -> contain -> recover -> regression assertions.
// Evidence lines ("INCIDENT-EVIDENCE {...}") are captured into evidence/phase2/incidents/.
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { advance, ProviderNotStarted } from "../src/lib/engine";
import { prisma, redis } from "../src/lib/infra";
import { createExecution } from "../src/lib/quota";
import { app, bearer, gen, login, makeAgent, newExec, stubDeps, tenantId } from "./helpers";

afterAll(async () => { await prisma.$disconnect(); redis.disconnect(); });
const ev = (o: object) => console.log("INCIDENT-EVIDENCE " + JSON.stringify(o));
const toolCall = (tool: string, args: object) => JSON.stringify({ action: "tool", tool, args });

describe("INC-01 token-cost spike", () => {
  it("reproduce -> detect (anomaly feed) -> contain (suspend) -> recover (resume + limits) -> regression (quota blocks)", async () => {
    process.env.QUEUE_DISABLED = "1";
    const tid = await tenantId("globex");
    const { agent } = await makeAgent("globex", [{ type: "generate" }, { type: "generate" }, { type: "generate" }]);
    const lim0 = await prisma.usageLimit.findUniqueOrThrow({ where: { tenantId: tid } });
    await prisma.usageLimit.update({ where: { tenantId: tid }, data: { maxTokensPerDay: 100_000_000, maxExecutionsPerDay: 100000 } });
    // reproduce: a buggy agent prompt makes every call burn ~900 tokens
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) { const id = await newExec(tid, agent.id, "spike", { tokenBudget: 4000 }); ids.push(id); await advance(id, stubDeps({ generate: async () => gen("x".repeat(40), 900) })); }
    const pa = await login("platform", "admin");
    const base = (await request(app).get("/v1/admin/anomalies?threshold=5000").set(bearer(pa))).body.items;
    const g = base.find((x: any) => x.slug === "globex");
    expect(g.anomalous).toBe(true); // DETECTION
    // a long-running execution is in flight when we contain
    const inflight = await newExec(tid, agent.id, "inflight");
    const sus = await request(app).post(`/v1/admin/tenants/${tid}/suspend`).set(bearer(pa));
    expect(sus.status).toBe(200);
    expect(sus.body.cancelledExecutions).toBeGreaterThanOrEqual(1); // CONTAINMENT
    expect((await prisma.execution.findUniqueOrThrow({ where: { id: inflight } })).status).toBe("CANCELLED");
    const gOwner = await login("globex", "owner"); // users can still sign in, but cannot create work
    expect((await request(app).post("/v1/executions").set(bearer(gOwner)).send({ agentId: agent.id, input: "x" })).status).toBe(423);
    // RECOVERY: resume, add a tight token limit
    await request(app).post(`/v1/admin/tenants/${tid}/resume`).set(bearer(pa)).expect(200);
    const [used] = await prisma.$queryRaw<{ tok: bigint }[]>`SELECT COALESCE(SUM(CASE WHEN status::text IN ('SUCCEEDED','FAILED','CANCELLED') THEN "tokensUsed" ELSE "tokenBudget" END),0) AS tok FROM "Execution" WHERE "tenantId"=${tid} AND "createdAt" >= date_trunc('day', now() at time zone 'utc')`;
    await prisma.usageLimit.update({ where: { tenantId: tid }, data: { maxTokensPerDay: Number(used.tok) + 100 } });
    // REGRESSION: further spend is refused by the reservation, not by luck
    await expect(createExecution({ tenantId: tid, agentId: agent.id, input: "again", tokenBudget: 2000, timeoutSeconds: 30 })).rejects.toMatchObject({ status: 429, code: "quota_exceeded" });
    const audits = await prisma.auditLog.findMany({ where: { tenantId: tid, action: { in: ["tenant.suspend", "tenant.resume"] } }, orderBy: { createdAt: "desc" }, take: 2 });
    expect(audits.map((a) => a.action).sort()).toEqual(["tenant.resume", "tenant.suspend"]);
    await prisma.usageLimit.update({ where: { tenantId: tid }, data: { maxTokensPerDay: lim0.maxTokensPerDay, maxExecutionsPerDay: lim0.maxExecutionsPerDay } });
    ev({ incident: "INC-01 token-cost spike", detected: { tokensLastHour: g.tokens_last_hour, threshold: 5000 }, contained: { cancelled: sus.body.cancelledExecutions, creationStatus: 423 }, recovered: "resume + per-day token limit", regression: "createExecution -> 429 quota_exceeded" });
  });
});

describe("INC-02 runaway agent loop", () => {
  it("loop is bounded, detected via FAILED+audit+metrics, and a corrected agent recovers", async () => {
    process.env.QUEUE_DISABLED = "1";
    const { agent, tid } = await makeAgent("acme", [{ type: "react" }], { maxSteps: 5 });
    const id = await newExec(tid, agent.id);
    const d = stubDeps({ generate: async () => gen(toolCall("lookup_order", { orderId: "A-1001" })) });
    expect(await advance(id, d)).toBe("FAILED");
    const e = await prisma.execution.findUniqueOrThrow({ where: { id } });
    expect(e.error).toBe("max_steps_exceeded");
    expect(e.stepCount).toBeLessThanOrEqual(5); // CONTAINMENT: cost of the loop capped
    expect(d.calls.gen + d.calls.tool).toBeLessThanOrEqual(10);
    expect(await prisma.auditLog.count({ where: { tenantId: tid, action: "execution.failed", resource: id } })).toBe(1); // DETECTION
    const metrics = (await request(app).get("/metrics")).text;
    expect(metrics).toMatch(/api_executions\{status="FAILED"\} \d+/);
    // RECOVERY: fix = model/prompt now emits a final answer; same agent, new run
    const id2 = await newExec(tid, agent.id);
    expect(await advance(id2, stubDeps({ script: [toolCall("lookup_order", { orderId: "A-1001" }), JSON.stringify({ action: "final", answer: "shipped" })] }))).toBe("SUCCEEDED");
    ev({ incident: "INC-02 runaway loop", stoppedBy: e.error, stepCount: e.stepCount, maxSteps: 5, modelCalls: d.calls.gen, toolCalls: d.calls.tool, recovered: "next run SUCCEEDED" });
  });
});

describe("INC-03 provider outage", () => {
  it("outage fails runs cleanly, leaks no quota, and service recovers when the provider returns", async () => {
    process.env.QUEUE_DISABLED = "1";
    const { agent, tid } = await makeAgent("acme", [{ type: "generate" }]);
    let up = false;
    const flaky = stubDeps({ generate: async () => { if (!up) throw new ProviderNotStarted("ECONNREFUSED"); return gen("back online"); } });
    const ids = [await newExec(tid, agent.id, "a"), await newExec(tid, agent.id, "b")];
    for (const id of ids) expect(await advance(id, flaky)).toBe("FAILED");
    const rows = await prisma.execution.findMany({ where: { id: { in: ids } } });
    expect(rows.every((r) => r.error === "provider_unavailable" && r.tokensUsed === 0)).toBe(true); // DETECTION + CONTAINMENT: no partial spend
    const [counted] = await prisma.$queryRaw<{ tok: bigint }[]>`SELECT COALESCE(SUM(CASE WHEN status::text IN ('SUCCEEDED','FAILED','CANCELLED') THEN "tokensUsed" ELSE "tokenBudget" END),0) AS tok FROM "Execution" WHERE id = ANY(${ids}::text[])`;
    expect(Number(counted.tok)).toBe(0); // reservation released on failure
    up = true; // RECOVERY
    const id3 = await newExec(tid, agent.id, "c");
    expect(await advance(id3, flaky)).toBe("SUCCEEDED");
    ev({ incident: "INC-03 provider outage", failedWith: "provider_unavailable", tokensCharged: 0, reservationReleased: true, recovered: "run SUCCEEDED after provider returned" });
  });
});

describe.skipIf(process.env.LIVE !== "1")("INC-04 cross-tenant retrieval (live Qdrant)", () => {
  it("a tenant-id-from-client bug leaks; the shipped design ignores client tenant ids and canaries stay quiet", async () => {
    process.env.QUEUE_DISABLED = "0";
    const aB = await login("acme", "builder"), gO = await login("globex", "owner");
    const src = (await request(app).post("/v1/knowledge-sources").set(bearer(aB)).send({ name: "canary-" + Date.now() })).body.id;
    const canary = "CANARYTOKEN" + Date.now().toString(36).replace(/[^a-z]/g, "q");
    const up = await request(app).post("/v1/documents").set(bearer(aB)).send({ sourceId: src, filename: "canary.txt", contentBase64: Buffer.from(`Acme confidential canary ${canary} must never appear elsewhere.`).toString("base64") });
    for (let i = 0; i < 60; i++) { const d = await prisma.document.findUniqueOrThrow({ where: { id: up.body.id } }); if (d.status === "INDEXED") break; await new Promise((r) => setTimeout(r, 1500)); }
    const acme = await tenantId("acme");
    // REPRODUCE the historical defect class: if the API trusted a client-supplied tenant id, B could read A.
    const { aiPost } = await import("../src/lib/ai");
    // The historical defect class: a caller that signs for ONE tenant but names ANOTHER tenant in the body. The AI service now refuses it (signed tenant != body tenant).
    const globex = await tenantId("globex");
    const buggy = await aiPost<any>("/v1/search", { tenant_id: acme, query: `Acme confidential canary ${canary}`, k: 10, provider: "ollama" }, 60_000, { tenantId: globex });
    expect(buggy.status).toBe(403);
    expect(JSON.stringify(buggy.body)).not.toContain(canary);
    // DETECTION: canary sweep - search as every other tenant and look for the canary
    const sweep = async (tok: string) => JSON.stringify((await request(app).post("/v1/knowledge/search").set(bearer(tok)).send({ query: canary, k: 10 })).body).includes(canary);
    // CONTAINMENT/REGRESSION: shipped endpoint derives tenant from the credential only; attacker-supplied ids are ignored/rejected
    const attack = await request(app).post("/v1/knowledge/search?tenantId=" + acme).set(bearer(gO)).set("X-Tenant-Id", acme).send({ query: canary, k: 10, tenantId: acme, tenant_id: acme });
    expect(JSON.stringify(attack.body)).not.toContain(canary);
    expect(await sweep(gO)).toBe(false);
    expect(await sweep(await login("platform", "admin"))).toBe(false);
    expect(await sweep(aB)).toBe(true); // the owner tenant still finds its own data (no over-blocking)
    ev({ incident: "INC-04 cross-tenant retrieval", reproduced: "caller signs for one tenant but names another in the body; now refused with 403 at the AI service", detection: "canary sweep across tenants", contained: "API derives tenant from credential; client tenant ids ignored", regression: "attack with body/query/header tenant ids returns no canary" });
  });
});

describe("INC-05 incorrect tool execution", () => {
  it("wrong-order refund is surfaced with its arguments at the approval gate, rejected, and never executed; the right one executes once", async () => {
    process.env.QUEUE_DISABLED = "1";
    const { agent, tid } = await makeAgent("acme", [{ type: "react" }]);
    const id = await newExec(tid, agent.id, "Refund order A-1001");
    const d = stubDeps({ generate: async () => gen(toolCall("issue_refund", { orderId: "A-1002" })) }); // model picks the WRONG order
    expect(await advance(id, d)).toBe("WAITING_APPROVAL");
    const owner = await login("acme", "owner");
    const inbox = (await request(app).get("/v1/approvals").set(bearer(owner))).body.items.find((i: any) => i.id === id);
    expect(inbox.approvalEvents[0].reason).toContain("A-1002"); // DETECTION: reviewer sees the actual arguments next to the request text
    expect(inbox.input).toContain("A-1001");
    expect((await request(app).post(`/v1/approvals/${id}/decision`).set(bearer(owner)).send({ decision: "REJECTED", reason: "wrong order" })).status).toBe(200); // CONTAINMENT
    expect(d.calls.tool).toBe(0);
    expect(await prisma.toolAction.count({ where: { executionId: id } })).toBe(0);
    // RECOVERY: rerun; a correct call is approved and executes exactly once even if the worker replays
    const id2 = await newExec(tid, agent.id, "Refund order A-1001");
    const d2 = stubDeps({ script: [toolCall("issue_refund", { orderId: "A-1001" }), JSON.stringify({ action: "final", answer: "refunded" })] });
    expect(await advance(id2, d2)).toBe("WAITING_APPROVAL");
    await request(app).post(`/v1/approvals/${id2}/decision`).set(bearer(owner)).send({ decision: "APPROVED" }).expect(200);
    expect(await advance(id2, d2)).toBe("SUCCEEDED");
    expect(d2.calls.tool).toBe(1);
    // REGRESSION: malformed order ids never reach the tool at all
    const id3 = await newExec(tid, agent.id, "x");
    expect(await advance(id3, stubDeps({ generate: async () => gen(toolCall("issue_refund", { orderId: "A-1001; DROP" })) }))).toBe("FAILED");
    ev({ incident: "INC-05 incorrect tool execution", detection: inbox.approvalEvents[0].reason, contained: "rejected, 0 tool calls", recovered: "approved correct call executed once", regression: "invalid_tool_args blocks malformed order id" });
  });
});
