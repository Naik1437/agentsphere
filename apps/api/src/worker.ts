import { Queue, Worker } from "bullmq";
import { config } from "./config";
import { log, prisma, redis } from "./lib/infra";

// Foundation worker: proves BullMQ wiring, retries and failed-job recording. Business jobs come later.
const connection = redis.duplicate();
export const ingestionQueue = new Queue("ingestion", { connection });

const worker = new Worker(
  "ingestion",
  async (job) => {
    if (job.data?.simulateFailure) throw new Error("simulated failure");
    log("info", "job processed", { jobId: job.id, name: job.name });
    return { ok: true };
  },
  { connection: redis.duplicate(), concurrency: 2 },
);

worker.on("failed", async (job, err) => {
  if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
  await prisma.failedJob.create({ data: { tenantId: job.data?.tenantId ?? null, queue: "ingestion", jobId: String(job.id), payload: job.data, error: err.message.slice(0, 500), attempts: job.attemptsMade } }).catch(() => undefined);
  log("error", "job exhausted retries", { jobId: job.id });
});

const beat = () => redis.set("worker:heartbeat", Date.now().toString(), "EX", 30).catch(() => undefined);
beat();
setInterval(beat, 10_000);
log("info", "worker started", { url: config.REDIS_URL.replace(/:\/\/.*@/, "://***@") });

async function shutdown() {
  await worker.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
