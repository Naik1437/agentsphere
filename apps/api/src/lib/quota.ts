import { Prisma } from "@prisma/client";
import { prisma } from "./infra";
import { RATE_MICROS_PER_TOKEN } from "./engine";
import { HttpError } from "../middleware/core";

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
      if (Number(day.n) + 1 > lim.maxExecutionsPerDay) throw new HttpError(429, "quota_exceeded", "Daily execution limit reached");
      if (Number(day.tok) + n.tokenBudget > lim.maxTokensPerDay) throw new HttpError(429, "quota_exceeded", "Daily token limit would be exceeded");
      if (lim.maxCostMicrosPerMonth > 0n) {
        const [m] = await tx.$queryRaw<{ c: bigint }[]>(Prisma.sql`
          SELECT COALESCE(SUM(CASE WHEN "status"::text IN ${Prisma.raw(TERMINAL)} THEN "costMicros" ELSE "tokenBudget" * ${RATE_MICROS_PER_TOKEN} END),0) AS c
          FROM "Execution" WHERE "tenantId" = ${n.tenantId} AND "createdAt" >= ${monthStart}`);
        if (m.c + BigInt(n.tokenBudget * RATE_MICROS_PER_TOKEN) > lim.maxCostMicrosPerMonth) throw new HttpError(429, "quota_exceeded", "Monthly simulated spend limit would be exceeded");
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
