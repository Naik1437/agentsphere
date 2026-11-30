import request from "supertest";
import { expect } from "vitest";
import { createApp } from "../src/app";
import { Deps, GenOut } from "../src/lib/engine";
import { prisma } from "../src/lib/infra";
import { createExecution } from "../src/lib/quota";

export const app = createApp();
export const PW = process.env.SEED_PASSWORD!;
let ip = 100;
export const nextIp = () => `10.8.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}`;
export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

export async function login(tenantSlug: string, who: string) {
  const r = await request(app).post("/v1/auth/login").set("X-Forwarded-For", nextIp()).send({ tenantSlug, email: `${who}@${tenantSlug}.test`, password: PW });
  expect(r.status).toBe(200);
  return r.body.accessToken as string;
}
export const tenantId = async (slug: string) => (await prisma.tenant.findUniqueOrThrow({ where: { slug } })).id;
export const uniq = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function makeAgent(slug: string, workflow: unknown[], opts: { maxSteps?: number; tools?: string[]; prompt?: string } = {}) {
  const tid = await tenantId(slug);
  const agent = await prisma.agent.create({ data: { tenantId: tid, name: uniq("t-agent"), workflow: workflow as any, maxSteps: opts.maxSteps ?? 8 } });
  for (const n of opts.tools ?? ["lookup_order", "issue_refund"]) {
    const tool = await prisma.tool.findFirstOrThrow({ where: { tenantId: tid, name: n } });
    await prisma.agentTool.create({ data: { tenantId: tid, agentId: agent.id, toolId: tool.id } });
  }
  return { agent, tid };
}

export async function newExec(tid: string, agentId: string, input = "hello", extra: Partial<{ tokenBudget: number; timeoutSeconds: number; createdBy: string }> = {}) {
  // fixtures create hundreds of executions a day; keep the shared test tenants below their plan limits (quota tests use their own fresh tenants)
  await prisma.usageLimit.updateMany({ where: { tenantId: tid, maxExecutionsPerDay: { lt: 1_000_000 } }, data: { maxExecutionsPerDay: 1_000_000, maxTokensPerDay: 100_000_000 } });
  const { execution } = await createExecution({ tenantId: tid, agentId, input, tokenBudget: extra.tokenBudget ?? 2000, timeoutSeconds: extra.timeoutSeconds ?? 60, createdBy: extra.createdBy });
  return execution.id as string;
}

export const gen = (text: string, used = 20): GenOut => ({ text, provider: "ollama", model: "stub", mock: false, usage: { prompt_tokens: used, completion_tokens: 5, source: "provider" } });

export function stubDeps(over: Partial<Deps> & { script?: string[] } = {}): Deps & { calls: { gen: number; tool: number; search: number } } {
  const calls = { gen: 0, tool: 0, search: 0 };
  const script = [...(over.script ?? [])];
  return {
    calls,
    generate: over.generate ?? (async () => { calls.gen++; return gen(script.length ? script.shift()! : "ok answer"); }),
    search: over.search ?? (async () => { calls.search++; return []; }),
    callTool: over.callTool ?? (async (_c, args) => { calls.tool++; return { sandbox: true, args }; }),
  };
}
