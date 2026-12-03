import { Worker, type Job } from "bullmq";
import { queueIngestion, realDeps } from "./lib/ai";
import { advance } from "./lib/engine";
import { log, redis, runInTenant, system } from "./lib/infra";
import { processIngestion } from "./worker";

/**
 * Hosted assessment mode: a request that queues real work drains BullMQ without
 * a permanently running daemon. Local Compose still runs the continuous worker.
 * Redis leases and the existing DB idempotency/tenant checks are retained.
 * Delayed queue work and lost ingestion enqueues can be recovered on a later request.
 */
async function drain(name: "ingestion" | "executions", processor: (job: Job) => Promise<unknown>) {
  const connection = redis.duplicate();
  const worker = new Worker(name, processor, { connection, concurrency: 1, autorun: false, lockDuration: 120_000 });
  let stop!: () => void;
  const done = new Promise<void>(resolve => { stop = resolve; });
  let handled = 0;
  worker.on("drained", stop);
  worker.on("error", (error) => { log("error", "hosted worker error", { queue: name, err: error.message }); stop(); });
  worker.on("completed", job => { log("info", "hosted job completed", { queue: name, jobId: String(job.id) }); if (++handled >= 3) stop(); });
  worker.on("failed", async (job, err) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      await system.failedJob.create({ data: { tenantId: job.data?.tenantId ?? null, queue: name, jobId: String(job.id), payload: job.data, error: err.message.slice(0, 500), attempts: job.attemptsMade } }).catch(() => undefined);
    }
    if (++handled >= 3) stop();
  });
  const run = worker.run().catch(error => { log("error", "hosted worker run failed", { queue: name, err: (error as Error).message }); stop(); });
  // Limit idle waiting and stop taking work before the request deadline. close waits for active jobs.
  const timer = setTimeout(stop, 15_000);
  try { await done; } finally {
    clearTimeout(timer);
    try { await worker.close(); await run; } finally { connection.disconnect(); }
  }
}

export async function drainHostedQueues(tenantId: string) {
  // Repair a lost enqueue for the requesting tenant (including initial demo handbooks).
  // Cross-tenant work is still isolated by the processor's DB lookup and RLS context.
  const ing = await system.ingestionJob.findMany({ where: { tenantId, status: "QUEUED" }, select: { id: true }, take: 3 });
  for (const job of ing) await queueIngestion(job.id);
  await drain("ingestion", async j => {
    const t = (await system.ingestionJob.findUnique({ where: { id: j.data.jobId }, select: { tenantId: true } }))?.tenantId;
    return t ? runInTenant(t, () => processIngestion(j.data.jobId, (j.opts.attempts ?? 1) - j.attemptsMade - 1)) : "gone";
  });
  await drain("executions", async j => {
    const t = (await system.execution.findUnique({ where: { id: j.data.executionId }, select: { tenantId: true } }))?.tenantId;
    return t ? runInTenant(t, () => advance(j.data.executionId, realDeps)) : "gone";
  });
}
