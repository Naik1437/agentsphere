import { Prisma } from "@prisma/client";
import { prisma } from "./infra";
import { RATE_MICROS_PER_TOKEN } from "./metering";
import { HttpError } from "../middleware/core";

/** Read usage and outstanding capacity from one PostgreSQL snapshot. Unresolved direct
 * calls retain their full charge through the UTC periods in which they could have run. */
async function consumption(tx: Prisma.TransactionClient, tenantId: string, dayStart: Date, monthStart: Date) {
  const [totals] = await tx.$queryRaw<{ day: bigint; month: bigint }[]>(Prisma.sql`
    SELECT
      COALESCE((SELECT SUM("promptTokens"::bigint + "completionTokens") FROM "TokenUsage"
        WHERE "tenantId" = ${tenantId} AND "createdAt" >= ${dayStart}), 0)::bigint
      + COALESCE((SELECT SUM("tokens") FROM "InferenceReservation"
        WHERE "tenantId" = ${tenantId} AND status = 'RESERVED' AND "expiresAt" >= ${dayStart}), 0)::bigint
      + e.remaining AS day,
      COALESCE((SELECT SUM("costMicros") FROM "TokenUsage"
        WHERE "tenantId" = ${tenantId} AND "createdAt" >= ${monthStart}), 0)::bigint
      + (COALESCE((SELECT SUM("tokens") FROM "InferenceReservation"
        WHERE "tenantId" = ${tenantId} AND status = 'RESERVED' AND "expiresAt" >= ${monthStart}), 0)::bigint
      + e.remaining) * ${RATE_MICROS_PER_TOKEN} AS month
    FROM (SELECT COALESCE(SUM(GREATEST("tokenBudget" - "tokensUsed", 0)), 0)::bigint AS remaining
      FROM "Execution" WHERE "tenantId" = ${tenantId} AND status IN ('QUEUED','RUNNING','WAITING_APPROVAL')) e`);
  return totals;
}

async function lockLimit(tx: Prisma.TransactionClient, tenantId: string) {
  await tx.$queryRaw`SELECT "id" FROM "UsageLimit" WHERE "tenantId" = ${tenantId} FOR UPDATE`;
}

async function checkSpend(tx: Prisma.TransactionClient, tenantId: string, tokens: number) {
  const now = new Date();
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const limit = await tx.usageLimit.findUniqueOrThrow({ where: { tenantId } });
  const used = await consumption(tx, tenantId, day, month);
  if (used.day + BigInt(tokens) > BigInt(limit.maxTokensPerDay)) {
    throw new HttpError(429, "quota_exceeded", "Daily token limit would be exceeded");
  }
  if (limit.maxCostMicrosPerMonth > 0n && used.month + BigInt(tokens * RATE_MICROS_PER_TOKEN) > limit.maxCostMicrosPerMonth) {
    throw new HttpError(429, "quota_exceeded", "Monthly simulated spend limit would be exceeded");
  }
  return { day, limit };
}

export async function reserveInference(tenantId: string, tokens: number): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.suspended) throw new HttpError(423, "tenant_suspended", "Tenant is suspended");
    await tx.usageLimit.upsert({ where: { tenantId }, update: {}, create: { tenantId } });
    await lockLimit(tx, tenantId);
    await checkSpend(tx, tenantId, tokens);
    return (await tx.inferenceReservation.create({ data: { tenantId, tokens, expiresAt: new Date(Date.now() + 5 * 60_000) } })).id;
  }, { timeout: 15000 });
}

type Usage = { promptTokens: number; completionTokens: number; source: string };

/** Replace a reservation with actual usage, or its full amount if upstream accounting is uncertain. */
export async function settleInference(tenantId: string, reservationId: string, provider: { provider: string; model: string }, usage?: Usage) {
  await prisma.$transaction(async (tx) => {
    await lockLimit(tx, tenantId);
    const reservation = await tx.inferenceReservation.findFirst({ where: { id: reservationId, tenantId, status: "RESERVED" } });
    if (!reservation) return;
    const charged = usage ?? { promptTokens: reservation.tokens, completionTokens: 0, source: "reserved" };
    await tx.inferenceReservation.update({ where: { id: reservationId }, data: { status: "SETTLED" } });
    await tx.tokenUsage.create({ data: { tenantId, ...provider, ...charged, costMicros: BigInt((charged.promptTokens + charged.completionTokens) * RATE_MICROS_PER_TOKEN) } });
  });
}

/** Only use when no provider call was dispatched. */
export async function releaseInference(tenantId: string, reservationId: string) {
  await prisma.inferenceReservation.updateMany({ where: { id: reservationId, tenantId, status: "RESERVED" }, data: { status: "RELEASED" } });
}

export interface NewExecution { tenantId: string; agentId: string; input: string; createdBy?: string; tokenBudget: number; timeoutSeconds: number; idempotencyKey?: string }

/**
 * Atomic quota reservation. The UsageLimit row is locked (SELECT ... FOR UPDATE) so concurrent requests serialize;
 * consumption = metered usage plus unused capacity of active executions.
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
      await lockLimit(tx, n.tenantId);
      const { day, limit } = await checkSpend(tx, n.tenantId, n.tokenBudget);
      const executions = await tx.execution.count({ where: { tenantId: n.tenantId, createdAt: { gte: day } } });
      if (executions >= limit.maxExecutionsPerDay) throw new HttpError(429, "quota_exceeded", "Daily execution limit reached");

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
