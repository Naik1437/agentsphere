import { Queue } from "bullmq";
import { config } from "../config";
import { signedHeaders } from "./internal-auth";
import { Deps, GenOut, Hit } from "./engine";
import { currentTenant, redis, log } from "./infra";

export const EMBED_PROVIDER = () => (process.env.EMBED_PROVIDER === "mock" ? "mock" : "ollama");

export function aiRequestUrl(path: string): string {
  return `${config.AI_SERVICE_URL.replace(/\/+$/, "")}${path}`;
}

export async function aiPost<T>(path: string, body: unknown, timeoutMs = 90_000, opts: { tenantId?: string; signal?: AbortSignal } = {}): Promise<{ status: number; body: T }> {
  const url = aiRequestUrl(path), payload = JSON.stringify(body);
  const r = await fetch(url, {
    method: "POST", body: payload, signal: opts.signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), opts.signal]) : AbortSignal.timeout(timeoutMs),
    headers: { "content-type": "application/json", ...signedHeaders("POST", url, payload, opts.tenantId, path) },
  });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as T };
}

export const realDeps: Deps = {
  async generate(prompt, maxTokens, provider, opts) {
    const r = await aiPost<GenOut & { detail?: unknown }>("/v1/generate", { prompt, provider, max_tokens: maxTokens, allow_fallback: true, ...(opts?.model ? { model: opts.model } : {}), ...(opts?.apiKey ? { api_key: opts.apiKey } : {}) }, 90_000, { tenantId: opts?.tenantId, signal: opts?.signal });
    if (r.status !== 200) throw new Error("provider_unavailable");
    return r.body;
  },
  async search(tenantId, query, k, opts) {
    const r = await aiPost<{ hits: Hit[] }>("/v1/search", { tenant_id: tenantId, query, k, provider: EMBED_PROVIDER() }, 60_000, { tenantId, signal: opts?.signal });
    if (r.status !== 200) throw new Error("search_unavailable");
    return r.body.hits;
  },
};

const opts = { attempts: 3, backoff: { type: "exponential", delay: 1000 }, removeOnComplete: 500, removeOnFail: 500 };
let _ing: Queue | undefined, _exe: Queue | undefined;
export const ingestionQueue = () => (_ing ??= new Queue("ingestion", { connection: redis.duplicate() }));
export const executionsQueue = () => (_exe ??= new Queue("executions", { connection: redis.duplicate() }));
const off = () => process.env.QUEUE_DISABLED === "1"; // tests drive the engine directly
export const queueIngestion = (jobId: string) => ingestionQueue().add("ingest", { jobId }, { ...opts, jobId: `ing-${jobId}` });
async function hostedDrain() {
  if (process.env.AGENTSPHERE_HOSTED_DRAIN !== "1") return;
  const tenantId = currentTenant();
  if (!tenantId) return;
  try { const { drainHostedQueues } = await import("../hosted-worker"); await drainHostedQueues(tenantId); }
  catch (e) { log("error", "hosted queue drain failed; work remains queued for retry", { err: (e as Error).message }); }
}
export const enqueueIngestion = async (jobId: string) => {
  if (off()) return;
  const job = await queueIngestion(jobId); await hostedDrain(); return job;
};
// unique job id per enqueue: a resumed execution must be allowed to run again
export const queueExecution = (executionId: string) => executionsQueue().add("run", { executionId }, { ...opts, jobId: `exe-${executionId}-${Date.now()}` });
export const enqueueExecution = async (executionId: string) => {
  if (off()) return;
  const job = await queueExecution(executionId); await hostedDrain(); return job;
};
