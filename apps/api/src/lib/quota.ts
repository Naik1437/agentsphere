import { Prisma } from "@prisma/client";
import { prisma } from "./infra";
import { RATE_MICROS_PER_TOKEN } from "./engine";
import { HttpError } from "../middleware/core";

/** Direct (non-execution) inference consumption: settled TokenUsage rows without an execution + still-valid reservations. */
async function directConsumption(tx: any, tenantId: string, dayStart: Date, monthStart: Date) {
  const [d] = await tx.$queryRaw(Prisma.sql`SELECT COALESCE(SUM("promptTokens"+"completionTokens"),0)::bigint AS tok FROM "TokenUsage" WHERE "tenantId"=${tenantId} AND "executionId" IS NULL AND "createdAt">=${dayStart}`);
  const [m] = await tx.$queryRaw(Prisma.sql`SELECT COALESCE(SUM("costMicros"),0)::bigint AS c FROM "TokenUsage" WHERE "tenantId"=${tenantId} AND "executionId" IS NULL AND "createdAt">=${monthStart}`);
  const [r] = await tx.$queryRaw(Prisma.sql`SELECT COALESCE(SUM("tokens"),0)::bigint AS tok FROM "InferenceReservation" WHERE "tenantId"=${tenantId} AND "status"='RESERVED' AND "expiresAt">now()`);
  return { dayTokens: Number(d.tok) + Number(r.tok), monthCost: BigInt(m.c) + BigInt(r.tok) * BigInt(RATE_MICROS_PER_TOKEN) };
}

const estTok = (s: string) => Math.ceil(s.length / 4);
export const estimateTokens = estTok;

/** Atomic pre-reservation for ONE direct (buffered or streaming) inference request. Serialized with execution creation by the UsageLimit row lock. */
export async function reserveInference(tenantId: string, tokens: number): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.suspended) throw new HttpError(423, "tenant_suspended", "Tenant is suspended");
    await tx.usageLimit.upsert({ where: { tenantId }, update: {}, create: { tenantId } });
    await tx.$queryRaw`SELECT "id" FROM "UsageLimit" WHERE "tenantId" = ${tenantId} FOR UPDATE`;
    const lim = (await tx.usageLimit.findUnique({ where: { tenantId } }))!;
    const d = new Date();
    const dayStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())), monthStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
    const [ex] = await tx.$queryRaw<{ tok: bigint }[]>(Prisma.sql`SELECT COALESCE(SUM(CASE WHEN "status"::text IN ('SUCCEEDED','FAILED','CANCELLED') THEN "tokensUsed" ELSE "tokenBudget" END),0)::bigint AS tok FROM "Execution" WHERE "tenantId" = ${tenantId} AND "createdAt" >= ${dayStart}`);
    const [exc] = await tx.$queryRaw<{ c: bigint }[]>(Prisma.sql`SELECT COALESCE(SUM(CASE WHEN "status"::text IN ('SUCCEEDED','FAILED','CANCELLED') THEN "costMicros" ELSE "tokenBudget" * ${RATE_MICROS_PER_TOKEN} END),0)::bigint AS c FROM "Execution" WHERE "tenantId" = ${tenantId} AND "createdAt" >= ${monthStart}`);
    const direct = await directConsumption(tx, tenantId, dayStart, monthStart);
    if (Number(ex.tok) + direct.dayTokens + tokens > lim.maxTokensPerDay) throw new HttpError(429, "quota_exceeded", "Daily token limit would be exceeded");
    if (lim.maxCostMicrosPerMonth > 0n && BigInt(exc.c) + direct.monthCost + BigInt(tokens * RATE_MICROS_PER_TOKEN) > lim.maxCostMicrosPerMonth) throw new HttpError(429, "quota_exceeded", "Monthly simulated spend limit would be exceeded");
    return (await tx.inferenceReservation.create({ data: { tenantId, tokens, expiresAt: new Date(Date.now() + 5 * 60_000) } })).id;
  }, { timeout: 15000 });
}

/** Settle a reservation with what was actually (or conservatively) consumed. Safe to call twice (second call is a no-op). */
export async function settleInference(tenantId: string, reservationId: string, u: { provider: string; model: string; promptTokens: number; completionTokens: number; source: string }) {
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.inferenceReservation.updateMany({ where: { id: reservationId, tenantId, status: "RESERVED" }, data: { status: "SETTLED" } });
    if (claimed.count !== 1) return;
    await tx.tokenUsage.create({ data: { tenantId, provider: u.provider, model: u.model, promptTokens: u.promptTokens, completionTokens: u.completionTokens, costMicros: BigInt((u.promptTokens + u.completionTokens) * RATE_MICROS_PER_TOKEN), source: u.source } });
  });
}
export async function releaseInference(tenantId: string, reservationId: string) {
  await prisma.inferenceReservation.updateMany({ where: { id: reservationId, tenantId, status: "RESERVED" }, data: { status: "RELEASED" } });
}

const TERMINAL = "('SUCCEEDED','FAILED','CANCELLED')";

export interface NewExecution { tenantId: string; agentId: string; input: string; createdBy?: string; tokenBudget: number; timeoutSeconds: number; idempotencyKey?: string }

/**
 * Atomic quota reservation. The UsageLimit row is locked (SELECT ... FOR UPDATE) so concurrent requests serialize;
 * consumption = terminal executions' real usage + non-terminal executions' full reserved budget.
 */
export async function createExecution(n: NewExecution): Promise<{ execution: any; created: boolean }> {
  try {
    return await prisma.$transaction(async (tx) => {
      if (n.idempotencyKey) {
        const ex = await tx.execution.findUnique({ where: { tenantId_idempotencyKey: { tenantId: n.tenantId, idempotencyKey: n.idempotencyKey } } });
        if (ex) return { execution: ex, created: false };
      }
      const tenant = await tx.tenant.findUnique({ where: { id: n.tenantId } });
      if (!tenant || tenant.suspended) throw new HttpError(423, "tenant_suspended", "Tenant is suspended");
      await tx.usageLimit.upsert({ where: { tenantId: n.tenantId }, update: {}, create: { tenantId: n.tenantId } });
      await tx.$queryRaw`SELECT "id" FROM "UsageLimit" WHERE "tenantId" = ${n.tenantId} FOR UPDATE`;
      const lim = (await tx.usageLimit.findUnique({ where: { tenantId: n.tenantId } }))!;
      const d = new Date();
      const dayStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      const monthStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
      const [day] = await tx.$queryRaw<{ n: bigint; tok: bigint }[]>(Prisma.sql`
        SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN "status"::text IN ${Prisma.raw(TERMINAL)} THEN "tokensUsed" ELSE "tokenBudget" END),0) AS tok
        FROM "Execution" WHERE "tenantId" = ${n.tenantId} AND "createdAt" >= ${dayStart}`);
      const dc = await directConsumption(tx, n.tenantId, dayStart, monthStart);
      day.tok = BigInt(day.tok) + BigInt(dc.dayTokens);
      if (Number(day.n) + 1 > lim.maxExecutionsPerDay) throw new HttpError(429, "quota_exceeded", "Daily execution limit reached");
      if (Number(day.tok) + n.tokenBudget > lim.maxTokensPerDay) throw new HttpError(429, "quota_exceeded", "Daily token limit would be exceeded");
      if (lim.maxCostMicrosPerMonth > 0n) {
        const [m] = await tx.$queryRaw<{ c: bigint }[]>(Prisma.sql`
          SELECT COALESCE(SUM(CASE WHEN "status"::text IN ${Prisma.raw(TERMINAL)} THEN "costMicros" ELSE "tokenBudget" * ${RATE_MICROS_PER_TOKEN} END),0) AS c
          FROM "Execution" WHERE "tenantId" = ${n.tenantId} AND "createdAt" >= ${monthStart}`);
        if (m.c + dc.monthCost + BigInt(n.tokenBudget * RATE_MICROS_PER_TOKEN) > lim.maxCostMicrosPerMonth) throw new HttpError(429, "quota_exceeded", "Monthly simulated spend limit would be exceeded");
      }
      const execution = await tx.execution.create({
        data: { tenantId: n.tenantId, agentId: n.agentId, input: n.input, createdBy: n.createdBy, tokenBudget: n.tokenBudget, reservedTokens: n.tokenBudget, timeoutSeconds: n.timeoutSeconds, idempotencyKey: n.idempotencyKey },
      });
      return { execution, created: true };
    }, { timeout: 15000 });
  } catch (e: any) {
    if (e?.code === "P2002" && n.idempotencyKey) {
      const ex = await prisma.execution.findUnique({ where: { tenantId_idempotencyKey: { tenantId: n.tenantId, idempotencyKey: n.idempotencyKey } } });
      if (ex) return { execution: ex, created: false };
    }
    throw e;
  }
}
