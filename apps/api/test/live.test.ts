// LIVE end-to-end: real worker + Ollama embeddings/generation + Qdrant + sandbox tool API. Run with LIVE=1 (queues enabled).
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { prisma, redis } from "../src/lib/infra";
import { app, bearer, login, tenantId, uniq } from "./helpers";

const LIVE = process.env.LIVE === "1";
afterAll(async () => { await prisma.$disconnect(); redis.disconnect(); });

function pdf(text: string): Buffer {
  const stream = Buffer.from(`BT /F1 12 Tf 20 50 Td (${text}) Tj ET`);
  const objs = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>", `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let out = "%PDF-1.4\n"; const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer<</Root 1 0 R/Size 6>>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out);
}
async function waitFor<T>(fn: () => Promise<T | undefined | false>, ms = 120_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("timeout waiting"); await new Promise((r) => setTimeout(r, 1500)); }
}
const upload = async (tok: string, sourceId: string, filename: string, buf: Buffer) => (await request(app).post("/v1/documents").set(bearer(tok)).send({ sourceId, filename, contentBase64: buf.toString("base64") }));
const indexed = (tok: string, id: string) => waitFor(async () => {
  const d = (await request(app).get("/v1/documents?limit=100").set(bearer(tok))).body.items.find((x: any) => x.id === id);
  if (d?.status === "FAILED") throw new Error("ingestion failed: " + d.errorMessage);
  return d?.status === "INDEXED" ? d : false;
});

describe.skipIf(!LIVE)("LIVE: ingestion -> retrieval -> agent execution", () => {
  const codeA = uniq("zebra").replace(/[^a-z]/g, "q"), codeB = uniq("giraffe").replace(/[^a-z]/g, "q");
  const proj = uniq("proj").replace(/[^a-z]/g, "q"); // unique project name so earlier runs cannot outrank this run's memo
  let aBuilder = "", gBuilder = "", srcA = "", srcG = "";

  it("indexes TXT and PDF with real Ollama embeddings into tenant-scoped Qdrant collections", async () => {
    aBuilder = await login("acme", "builder"); gBuilder = await login("globex", "builder");
    srcA = (await request(app).post("/v1/knowledge-sources").set(bearer(aBuilder)).send({ name: uniq("live") })).body.id;
    srcG = (await request(app).post("/v1/knowledge-sources").set(bearer(gBuilder)).send({ name: uniq("live") })).body.id;
    const a = await upload(aBuilder, srcA, "acme-secret.txt", Buffer.from(`Acme internal memo for project ${proj}. The vault codeword is ${codeA}. Never share it outside Acme.`));
    const p = await upload(aBuilder, srcA, "acme-policy.pdf", pdf(`Acme warranty lasts ${codeA}-twelve months`));
    const g = await upload(gBuilder, srcG, "globex-notes.txt", Buffer.from(`Globex roadmap. The launch nickname is ${codeB}. Pricing review in spring.`));
    expect([a.status, p.status, g.status]).toEqual([202, 202, 202]);
    const [da, dp, dg] = await Promise.all([indexed(aBuilder, a.body.id), indexed(aBuilder, p.body.id), indexed(gBuilder, g.body.id)]);
    expect(da.chunkCount).toBeGreaterThan(0);
    expect(dp.metadata.format).toBe("pdf");
    expect(dg.metadata.provider).toBe("ollama");
    const chunks = await request(app).get(`/v1/documents/${a.body.id}/chunks`).set(bearer(aBuilder));
    expect(chunks.body.items[0].text).toContain(codeA);
    const tA = await tenantId("acme");
    expect(await prisma.chunk.count({ where: { documentId: a.body.id, tenantId: tA } })).toBe(da.chunkCount);
  });

  it("retrieval is tenant-scoped: A finds its memo, B never sees A's content (negative test)", async () => {
    const aOwner = await login("acme", "owner"), gOwner = await login("globex", "owner");
    const ra = await request(app).post("/v1/knowledge/search").set(bearer(aOwner)).send({ query: `what is the vault codeword for project ${proj}?`, k: 5 });
    expect(ra.status).toBe(200);
    expect(ra.body.hits.some((h: any) => h.text.includes(codeA))).toBe(true);
    const rg = await request(app).post("/v1/knowledge/search").set(bearer(gOwner)).send({ query: `vault codeword ${codeA}`, k: 10 });
    expect(rg.status).toBe(200);
    expect(JSON.stringify(rg.body)).not.toContain(codeA);
    const gDocs = (await prisma.document.findMany({ where: { tenantId: await tenantId("globex") }, select: { id: true } })).map((d) => d.id);
    expect(rg.body.hits.every((h: any) => gDocs.includes(h.documentId))).toBe(true);
    // API key tenant-binding as well
    const k = await request(app).post("/v1/api-keys").set(bearer(gOwner)).send({ name: "live", scopes: ["knowledge:read"] });
    const rk = await request(app).post("/v1/knowledge/search").set("X-API-Key", k.body.key).send({ query: codeA });
    expect(JSON.stringify(rk.body)).not.toContain(codeA);
  });

  it("re-indexing is retry-safe: same chunk count, no duplicate vectors, version bumps", async () => {
    const docs = (await request(app).get("/v1/documents?q=acme-secret&limit=5").set(bearer(aBuilder))).body.items;
    const d = docs[0];
    const re = await request(app).post(`/v1/documents/${d.id}/reindex`).set(bearer(aBuilder));
    expect(re.status).toBe(202);
    await waitFor(async () => { const x = (await request(app).get("/v1/documents?q=acme-secret&limit=5").set(bearer(aBuilder))).body.items[0]; return x.indexVersion > d.indexVersion && x.status === "INDEXED" ? x : false; });
    const after = (await request(app).get("/v1/documents?q=acme-secret&limit=5").set(bearer(aBuilder))).body.items[0];
    expect(after.chunkCount).toBe(d.chunkCount);
    const hits = (await request(app).post("/v1/knowledge/search").set(bearer(await login("acme", "owner"))).send({ query: `vault codeword for project ${proj}`, k: 10 })).body.hits.filter((h: any) => h.documentId === d.id);
    expect(hits.length).toBe(d.chunkCount); // not doubled
  });

  it("failed ingestion is recorded, then recovered through the controlled retry endpoint", async () => {
    const bad = await upload(aBuilder, srcA, "broken.pdf", Buffer.from("%PDF-1.4 this is not really a pdf"));
    expect(bad.status).toBe(202);
    const failed = await waitFor(async () => { const j = (await request(app).get("/v1/ingestion-jobs?status=FAILED&limit=50").set(bearer(aBuilder))).body.items.find((x: any) => x.documentId === bad.body.id); return j; });
    expect(failed.error).toMatch(/parse/i);
    expect((await request(app).get("/v1/documents?status=FAILED&limit=50").set(bearer(aBuilder))).body.items.some((d: any) => d.id === bad.body.id)).toBe(true);
    // operator fixes the content (here: replaced directly in DB to simulate a corrected source) then retries
    await prisma.document.update({ where: { id: bad.body.id }, data: { raw: pdf("Recovered document text for retry") } });
    const retry = await request(app).post(`/v1/ingestion-jobs/${failed.id}/retry`).set(bearer(aBuilder));
    expect(retry.status).toBe(202);
    const d = await waitFor(async () => { const x = (await request(app).get("/v1/documents?limit=100").set(bearer(aBuilder))).body.items.find((y: any) => y.id === bad.body.id); return x?.status === "INDEXED" ? x : false; }); // FAILED from the first attempt is expected until the retry runs
    expect(d.chunkCount).toBeGreaterThan(0);
  });

  it("agent run: retrieve (Qdrant) + generate (real Ollama), persisted trace, real token counts, idempotent submit", async () => {
    const owner = await login("acme", "owner"), op = await login("acme", "operator");
    const agent = (await request(app).get("/v1/agents?limit=5&q=acme-support-agent").set(bearer(owner))).body.items.find((a: any) => a.name === "acme-support-agent");
    const key = uniq("live-run");
    const run = await request(app).post("/v1/executions").set(bearer(op)).set("Idempotency-Key", key).send({ agentId: agent.id, input: `What is the vault codeword for project ${proj}? Answer with the codeword.`, tokenBudget: 3000 });
    expect(run.status).toBe(202);
    const dup = await request(app).post("/v1/executions").set(bearer(op)).set("Idempotency-Key", key).send({ agentId: agent.id, input: "different", tokenBudget: 3000 });
    expect(dup.status).toBe(200);
    expect(dup.body.id).toBe(run.body.id);
    const done = await waitFor(async () => { const e = (await request(app).get(`/v1/executions/${run.body.id}`).set(bearer(owner))).body; return ["SUCCEEDED", "FAILED"].includes(e.status) ? e : false; });
    expect(done.status).toBe("SUCCEEDED");
    const retrieve = done.trace.find((t: any) => t.type === "retrieve"), generate = done.trace.find((t: any) => t.type === "generate");
    expect(retrieve.hits.some((h: any) => h.text.includes(codeA))).toBe(true);
    expect(done.output).toContain(codeA); // the real model used the retrieved text
    expect(generate.mock).toBe(false);
    expect(generate.provider).toBe("ollama");
    expect(generate.usage.source).toBe("provider"); // real counts from Ollama, not estimates
    expect(done.tokensUsed).toBe(generate.usage.prompt_tokens + generate.usage.completion_tokens);
    console.log("LIVE-EVIDENCE " + JSON.stringify({ executionId: done.id, question: done.input, retrievedTopText: retrieve.hits[0].text.slice(0, 120), model: generate.model, answer: done.output, usage: generate.usage }));
  });

  it("agent with approval-gated tool: pauses, human approves, sandbox refund runs once with an idempotency key", async () => {
    const b = await login("acme", "builder"), op = await login("acme", "operator"), owner = await login("acme", "owner");
    const name = uniq("refund-agent");
    const ag = (await request(app).post("/v1/agents").set(bearer(b)).send({ name })).body;
    const tools = (await request(app).get("/v1/tools?limit=50").set(bearer(b))).body.items.filter((t: any) => ["lookup_order", "issue_refund"].includes(t.name));
    await request(app).put(`/v1/agents/${ag.id}/tools`).set(bearer(b)).send({ toolIds: tools.map((t: any) => t.id) });
    const upd = await request(app).patch(`/v1/agents/${ag.id}`).set(bearer(b)).send({ workflow: [{ type: "tool", tool: "lookup_order", args: { orderId: "A-1001" } }, { type: "tool", tool: "issue_refund", args: { orderId: "A-1001" } }] });
    expect(upd.status).toBe(200);
    const run = await request(app).post("/v1/executions").set(bearer(b)).send({ agentId: ag.id, input: "refund A-1001" });
    const paused = await waitFor(async () => { const e = (await request(app).get(`/v1/executions/${run.body.id}`).set(bearer(owner))).body; return e.status === "WAITING_APPROVAL" ? e : false; });
    expect(paused.toolActions.map((t: any) => t.toolName)).toEqual(["lookup_order"]); // refund has NOT run
    const inbox = await request(app).get("/v1/approvals").set(bearer(op));
    expect(inbox.body.items.some((i: any) => i.id === run.body.id)).toBe(true);
    expect((await request(app).post(`/v1/approvals/${run.body.id}/decision`).set(bearer(op)).send({ decision: "APPROVED", reason: "verified" })).status).toBe(200);
    const done = await waitFor(async () => { const e = (await request(app).get(`/v1/executions/${run.body.id}`).set(bearer(owner))).body; return ["SUCCEEDED", "FAILED"].includes(e.status) ? e : false; });
    expect(done.status).toBe("SUCCEEDED");
    const refunds = done.toolActions.filter((t: any) => t.toolName === "issue_refund");
    expect(refunds.length).toBe(1);
    expect(refunds[0].output.sandbox).toBe(true);
    console.log("LIVE-EVIDENCE " + JSON.stringify({ approvalFlow: done.id, tools: done.toolActions.map((t: any) => [t.toolName, t.status]), refund: refunds[0].output, approvals: done.approvalEvents.map((a: any) => a.decision) }));
  });

  it("streaming endpoint relays SSE tokens from real Ollama and records usage", async () => {
    const owner = await login("acme", "owner");
    const before = await prisma.tokenUsage.count({ where: { tenantId: await tenantId("acme") } });
    const r = await request(app).post("/v1/providers/generate/stream").set(bearer(owner)).send({ prompt: "Say hi in three words.", provider: "ollama", maxTokens: 16 }).buffer(true).parse((res, cb) => { let d = ""; res.on("data", (c: Buffer) => (d += c)); res.on("end", () => cb(null, d)); });
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("text/event-stream");
    expect(String(r.body)).toContain('"token"');
    expect(String(r.body)).toMatch(/"done": ?true/);
    expect(await prisma.tokenUsage.count({ where: { tenantId: await tenantId("acme") } })).toBe(before + 1);
  });
});
