import { ingestionQueue, executionsQueue } from "../lib/ai";
import { prisma } from "../lib/infra";
import { duration, durationBuckets, httpCounts } from "../middleware/core";
export const alertsReceived = { n: 0 };

/** Prometheus text exposition: request counts (process-local) + DB/queue gauges. */
export async function metricsText(): Promise<string> {
  const lines: string[] = ["# TYPE api_http_responses_total counter"];
  for (const [k, v] of httpCounts) lines.push(`api_http_responses_total{status="${k}"} ${v}`);
  lines.push("# TYPE api_http_request_duration_seconds histogram");
  let cum = 0;
  durationBuckets.forEach((b, i) => { cum += duration.counts[i]; lines.push(`api_http_request_duration_seconds_bucket{le="${b}"} ${cum}`); });
  lines.push(`api_http_request_duration_seconds_bucket{le="+Inf"} ${duration.n}`, `api_http_request_duration_seconds_sum ${duration.sum.toFixed(4)}`, `api_http_request_duration_seconds_count ${duration.n}`);
  lines.push(`api_alerts_received_total ${alertsReceived.n}`);
  const ex = await prisma.$queryRaw<{ status: string; n: number }[]>`SELECT status::text AS status, COUNT(*)::int AS n FROM "Execution" GROUP BY 1`.catch(() => []);
  lines.push("# TYPE api_executions gauge");
  for (const e of ex) lines.push(`api_executions{status="${e.status}"} ${e.n}`);
  const ij = await prisma.$queryRaw<{ status: string; n: number }[]>`SELECT status::text AS status, COUNT(*)::int AS n FROM "IngestionJob" GROUP BY 1`.catch(() => []);
  for (const e of ij) lines.push(`api_ingestion_jobs{status="${e.status}"} ${e.n}`);
  lines.push(`api_failed_jobs_unrecovered ${await prisma.failedJob.count({ where: { recovered: false } }).catch(() => -1)}`);
  const tok = await prisma.$queryRaw<{ n: number }[]>`SELECT COALESCE(SUM("promptTokens"+"completionTokens"),0)::int AS n FROM "TokenUsage" WHERE "createdAt" > now() - interval '1 hour'`.catch(() => [{ n: -1 }]);
  lines.push(`api_tokens_last_hour ${tok[0].n}`);
  for (const [name, q] of [["ingestion", ingestionQueue()], ["executions", executionsQueue()]] as const) {
    const c = await q.getJobCounts("waiting", "active", "failed", "delayed").catch(() => ({} as Record<string, number>));
    for (const [k, v] of Object.entries(c)) lines.push(`api_queue_jobs{queue="${name}",state="${k}"} ${v}`);
  }
  return lines.join("\n") + "\n";
}
