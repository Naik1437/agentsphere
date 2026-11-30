import { z } from "zod";
import { config } from "../config";
import { signedHeaders } from "../lib/internal-auth";
import { resolveProvider } from "../lib/provider";
import { estimateTokens, releaseInference, reserveInference, settleInference } from "../lib/quota";
import { HttpError, requireAccess, validate } from "../middleware/core";
import { apiRouter } from "./resources";

export const MAX_STREAM_TOKENS = 512;
const body = z.object({ prompt: z.string().min(1).max(8000), provider: z.enum(["ollama", "mock"]).default("ollama"), providerConfigId: z.string().uuid().optional(), maxTokens: z.number().int().min(1).max(MAX_STREAM_TOKENS).default(128) });

/**
 * Server-sent events proxy to the FastAPI gateway.
 * Quota is RESERVED atomically before the upstream call (prompt estimate + max output), the provider is told the hard output limit,
 * and the reservation is SETTLED in every exit path: provider usage on completion, otherwise a conservative estimate of what was
 * streamed (client disconnect, upstream error, abort).
 */
apiRouter.post("/providers/generate/stream", requireAccess({ roles: ["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR"], scope: "providers:invoke" }), validate(body), async (req, res, next) => {
  const tenantId = req.principal!.tenantId;
  const promptTokens = estimateTokens(req.body.prompt);
  let reservation: string | undefined;
  let settled = false;
  let streamedChars = 0;
  let finalUsage: { provider: string; model: string; prompt_tokens: number; completion_tokens: number; source: string } | null = null;
  const ctl = new AbortController();
  const settle = async () => {
    if (!reservation || settled) return;
    settled = true;
    const completion = finalUsage?.completion_tokens ?? Math.max(1, Math.ceil(streamedChars / 4));
    await settleInference(tenantId, reservation, {
      provider: finalUsage?.provider ?? req.body.provider, model: finalUsage?.model ?? "unknown",
      promptTokens: finalUsage?.prompt_tokens || promptTokens, completionTokens: completion, source: finalUsage ? finalUsage.source : "estimate (interrupted)",
    }).catch(() => undefined);
  };
  res.on("close", () => { ctl.abort(); void settle(); });
  try {
    const prov = await resolveProvider(tenantId, { providerConfigId: req.body.providerConfigId, provider: req.body.provider });
    reservation = await reserveInference(tenantId, promptTokens + req.body.maxTokens); // 429 here => nothing is sent to the provider
    const url = `${config.AI_SERVICE_URL}/v1/generate/stream`;
    const payload = JSON.stringify({ prompt: req.body.prompt, provider: prov.provider, max_tokens: req.body.maxTokens, ...(prov.model ? { model: prov.model } : {}), ...(prov.apiKey ? { api_key: prov.apiKey } : {}) });
    const up = await fetch(url, { method: "POST", signal: ctl.signal, headers: { "content-type": "application/json", ...signedHeaders("POST", url, payload, tenantId) }, body: payload }).catch(() => null);
    if (!up || !up.ok || !up.body) { await releaseInference(tenantId, reservation); settled = true; throw new HttpError(502, "provider_unavailable", "AI service unavailable"); }
    res.status(200).set({ "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
    let tail = "";
    for await (const chunk of up.body as any) {
      const text = Buffer.from(chunk).toString();
      for (const m of text.matchAll(/"token": ?"((?:[^"\\]|\\.)*)"/g)) streamedChars += m[1].length;
      res.write(chunk);
      tail = (tail + text).slice(-2000);
    }
    const m = tail.match(/data: (\{"done".*\})\n\n/);
    if (m) { const d = JSON.parse(m[1]); finalUsage = { provider: d.provider, model: d.model, prompt_tokens: d.usage?.prompt_tokens ?? 0, completion_tokens: d.usage?.completion_tokens ?? 0, source: d.usage?.source ?? "provider" }; }
    await settle();
    res.end();
  } catch (e) {
    await settle();
    if (res.headersSent) res.end(); else next(e);
  }
});
