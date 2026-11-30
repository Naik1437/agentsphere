import Ajv from "ajv";
import { readFileSync } from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { prisma, redis } from "../src/lib/infra";
import { app, bearer, login, makeAgent, newExec, tenantId, uniq } from "./helpers";

afterAll(async () => { await prisma.$disconnect(); redis.disconnect(); });
const spec = JSON.parse(readFileSync(path.join(__dirname, "..", "openapi.json"), "utf8"));
const ajv = new Ajv({ strict: false, allErrors: true });
ajv.addSchema({ $id: "oas", components: spec.components });
function validator(p: string, method: string, status = "200") {
  const schema = spec.paths[p]?.[method]?.responses?.[status]?.content?.["application/json"]?.schema;
  if (!schema) throw new Error(`no documented JSON schema for ${method} ${p} ${status}`);
  return ajv.compile(JSON.parse(JSON.stringify(schema).replace(/#\/components/g, "oas#/components")));
}
const errorShape = ajv.compile({ type: "object", required: ["error"], properties: { error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" }, requestId: { type: "string" } } } } });
const check = (v: any, body: unknown) => { const ok = v(body); expect(ok, JSON.stringify(v.errors)).toBe(true); };

describe("OpenAPI response contracts match real responses", () => {
  it("lists, details and creates conform to the documented schemas", async () => {
    const o = await login("acme", "owner"), b = await login("acme", "builder");
    const agents = await request(app).get("/v1/agents?limit=3").set(bearer(o));
    check(validator("/v1/agents", "get"), agents.body);
    const created = await request(app).post("/v1/agents").set(bearer(b)).send({ name: uniq("contract") });
    check(validator("/v1/agents", "post"), created.body);
    check(validator("/v1/agents/{id}", "get"), (await request(app).get(`/v1/agents/${created.body.id}`).set(bearer(o))).body);
    const { agent, tid } = await makeAgent("acme", [{ type: "generate" }]);
    const execId = await newExec(tid, agent.id);
    check(validator("/v1/executions", "get"), (await request(app).get("/v1/executions?limit=3").set(bearer(o))).body);
    check(validator("/v1/executions/{id}", "get"), (await request(app).get(`/v1/executions/${execId}`).set(bearer(o))).body);
    check(validator("/v1/tools", "get"), (await request(app).get("/v1/tools?limit=3").set(bearer(o))).body);
    check(validator("/v1/usage", "get"), (await request(app).get("/v1/usage").set(bearer(o))).body);
    check(validator("/v1/provider-configs", "get"), (await request(app).get("/v1/provider-configs").set(bearer(o))).body);
    check(validator("/ready", "get"), (await request(app).get("/ready")).body);
    const gen = await request(app).post("/v1/providers/generate").set(bearer(o)).send({ prompt: "hi", provider: "mock", maxTokens: 20 });
    expect(gen.status).toBe(200);
    check(validator("/v1/providers/generate", "post"), gen.body);
  });
  it("error responses always use the documented error envelope (no stack traces)", async () => {
    const o = await login("acme", "owner");
    for (const r of [await request(app).get("/v1/agents"), await request(app).get("/v1/agents/00000000-0000-4000-8000-000000000000").set(bearer(o)), await request(app).post("/v1/agents").set(bearer(o)).send({}), await request(app).get("/v1/nope").set(bearer(o))]) {
      check(errorShape, r.body);
      expect(JSON.stringify(r.body)).not.toMatch(/\bat\s+\S+\.(ts|js)/);
    }
  });
  it("the contract is meaningful: a wrong shape is rejected by the validator", async () => {
    const v = validator("/v1/executions/{id}", "get");
    expect(v({ id: "x", status: "BANANA", stepCount: 1, costMicros: "0", trace: [] })).toBe(false);
    expect(validator("/v1/providers/generate", "post")({ provider: "ollama", model: "m", mock: false, text: "t", usage: { prompt_tokens: 1, completion_tokens: 1, source: "made-up" } })).toBe(false);
  });
  it("the streaming endpoint is documented as text/event-stream with a frame schema, and its frames follow it", async () => {
    const op = spec.paths["/v1/providers/generate/stream"].post.responses["200"];
    expect(op.content["text/event-stream"]).toBeTruthy();
    expect(op["x-frames"]).toBeTruthy();
    const o = await login("acme", "owner");
    const r = await request(app).post("/v1/providers/generate/stream").set(bearer(o)).send({ prompt: "hello there", provider: "mock", maxTokens: 20 }).buffer(true).parse((res, cb) => { let d = ""; res.on("data", (c: Buffer) => (d += c)); res.on("end", () => cb(null, d)); });
    expect(r.headers["content-type"]).toContain("text/event-stream");
    const frames = String(r.body).split("\n\n").filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, "")));
    const frame = ajv.compile(JSON.parse(JSON.stringify(spec.components.schemas.SseFrame).replace(/#\/components/g, "oas#/components")));
    for (const f of frames) check(frame, f);
    expect(frames[frames.length - 1].done).toBe(true);
    void tenantId;
  });
});
