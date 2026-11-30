import { Worker } from "bullmq";
import { EMBED_PROVIDER, aiPost, enqueueExecution, enqueueIngestion, realDeps } from "./lib/ai";
import { advance } from "./lib/engine";
import { log, prisma, redis, runInTenant, system, toBuf } from "./lib/infra";

const conn = () => redis.duplicate();

/** Ingestion job: claim -> extract+embed+index (FastAPI) -> persist chunks transactionally. Retry-safe and idempotent. */
export async function processIngestion(jobId: string, attemptsLeft = 0) {
  const claimed = await prisma.ingestionJob.updateMany({ where: { id: jobId, status: "QUEUED" }, data: { status: "RUNNING", attempts: { increment: 1 } } });
  if (claimed.count !== 1) return "not_claimed"; // duplicate delivery
  const job = (await prisma.ingestionJob.findUnique({ where: { id: jobId }, include: { document: true } }))!;
  const doc = job.document;
  await prisma.document.update({ where: { id: doc.id }, data: { status: "PROCESSING", errorMessage: null } });
  const fail = async (msg: string, terminal: boolean) => {
    await prisma.ingestionJob.update({ where: { id: jobId }, data: { status: terminal ? "FAILED" : "QUEUED", error: msg.slice(0, 300) } });
    if (terminal) await prisma.document.update({ where: { id: doc.id }, data: { status: "FAILED", errorMessage: msg.slice(0, 300) } });
  };
  let res;
  try {
    res = await aiPost<any>("/v1/ingest", { tenant_id: doc.tenantId, document_id: doc.id, filename: doc.filename, content_base64: toBuf(doc.raw).toString("base64"), provider: EMBED_PROVIDER(), index_version: doc.indexVersion + 1 }, 180_000, { tenantId: doc.tenantId });
  } catch (e) {
    await fail(`ai service unreachable: ${(e as Error).message}`, attemptsLeft <= 0);
    throw e; // let BullMQ retry
  }
  if (res.status === 422) { await fail(res.body?.detail?.message ?? "invalid document", true); return "rejected"; } // permanent
  if (res.status !== 200) { await fail(`ingest failed (${res.status})`, attemptsLeft <= 0); throw new Error(`ingest ${res.status}`); }
  await prisma.$transaction(async (tx) => {
    await tx.chunk.deleteMany({ where: { documentId: doc.id } });
    await tx.chunk.createMany({ data: res.body.chunks.map((c: any) => ({ tenantId: doc.tenantId, documentId: doc.id, ordinal: c.ordinal, text: c.text, qdrantId: c.pointId })) });
    await tx.document.update({ where: { id: doc.id }, data: { status: "INDEXED", chunkCount: res.body.chunks.length, indexVersion: { increment: 1 }, metadata: { ...res.body.metadata, provider: res.body.provider, elapsed_ms: res.body.elapsed_ms }, errorMessage: null } });
    await tx.ingestionJob.update({ where: { id: jobId }, data: { status: "SUCCEEDED", error: null } });
  });
  return "indexed";
}

if (require.main === module) {
  // Least privilege: every job runs under the RLS-enforced application role bound to the job's own tenant. The tenant id is
  // resolved with a minimal system-role lookup (id -> tenantId only); the job body can then reach nothing outside that tenant.
  const ing = new Worker("ingestion", async (j) => {
    const t = (await system.ingestionJob.findUnique({ where: { id: j.data.jobId }, select: { tenantId: true } }))?.tenantId;
    return t ? runInTenant(t, () => processIngestion(j.data.jobId, (j.opts.attempts ?? 1) - j.attemptsMade - 1)) : "gone";
  }, { connection: conn(), concurrency: 2 });
  const exe = new Worker("executions", async (j) => {
    const t = (await system.execution.findUnique({ where: { id: j.data.executionId }, select: { tenantId: true } }))?.tenantId;
    return t ? runInTenant(t, () => advance(j.data.executionId, realDeps)) : "gone";
  }, { connection: conn(), concurrency: 4 });

  for (const [name, w] of [["ingestion", ing], ["executions", exe]] as const) {
    w.on("failed", async (job, err) => {
      if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
      await system.failedJob.create({ data: { tenantId: job.data?.tenantId ?? null, queue: name, jobId: String(job.id), payload: job.data, error: err.message.slice(0, 500), attempts: job.attemptsMade } }).catch(() => undefined);
      log("error", "job exhausted retries", { queue: name, jobId: job.id });
    });
  }

  // Recovery sweeper: re-enqueue work orphaned by a crashed worker (expired lease) or a lost enqueue.
  async function sweep() {
    try {
      // sweeper: documented cross-tenant exception (system role, selects ids only)
      const stuck = await system.execution.findMany({ where: { OR: [{ status: "RUNNING", lockedUntil: { lt: new Date() } }, { status: "QUEUED", createdAt: { lt: new Date(Date.now() - 30_000) } }] }, select: { id: true }, take: 50 });
      for (const e of stuck) await enqueueExecution(e.id);
      if (stuck.length) log("warn", "recovered executions", { count: stuck.length });
      const jobs = await system.ingestionJob.findMany({ where: { OR: [{ status: "QUEUED", updatedAt: { lt: new Date(Date.now() - 30_000) } }, { status: "RUNNING", updatedAt: { lt: new Date(Date.now() - 300_000) } }] }, select: { id: true, status: true }, take: 50 });
      for (const j of jobs) {
        if (j.status === "RUNNING") await system.ingestionJob.updateMany({ where: { id: j.id, status: "RUNNING" }, data: { status: "QUEUED" } });
        await enqueueIngestion(j.id).catch(() => undefined);
      }
    } catch (e) { log("error", "sweep failed", { err: (e as Error).message }); }
  }
  setInterval(sweep, 15_000);

  // readiness: heartbeat is only refreshed while the worker can actually reach Postgres and Redis
  const beat = () => system.$queryRaw`SELECT 1`.then(() => redis.set("worker:heartbeat", Date.now().toString(), "EX", 30)).catch(() => undefined);
  beat(); setInterval(beat, 10_000);
  log("info", "worker started", { queues: ["ingestion", "executions"] });

  const shutdown = async () => { await Promise.all([ing.close(), exe.close()]); await prisma.$disconnect(); process.exit(0); };
  process.on("SIGTERM", shutdown); process.on("SIGINT", shutdown);
}
