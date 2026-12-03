import { z } from "zod";
import { aiRequestUrl } from "../lib/ai";
import { signedHeaders } from "../lib/internal-auth";
import { resolveProvider } from "../lib/provider";
import { releaseInference, reserveInference, settleInference } from "../lib/quota";
import { promptTokenBound, reportedUsage } from "../lib/metering";
import { HttpError, requireAccess, validate } from "../middleware/core";
import { apiRouter } from "./resources";

export const MAX_STREAM_TOKENS = 512;
const body = z.object({ prompt: z.string().min(1).max(8000), provider: z.enum(["ollama", "mock"]).default("ollama"), providerConfigId: z.string().uuid().optional(), maxTokens: z.number().int().min(1).max(MAX_STREAM_TOKENS).default(128) });

/** Reserve before forwarding, then bill provider usage or the full reservation on uncertain outcomes. */
apiRouter.post("/providers/generate/stream", requireAccess({ roles: ["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR"], scope: "providers:invoke" }), validate(body), async (req, res, next) => {
  const tenantId = req.principal!.tenantId;
  const ctl = new AbortController();
  res.on("close", () => ctl.abort());
  try {
    const prov = await resolveProvider(tenantId, { providerConfigId: req.body.providerConfigId, provider: req.body.provider });
    const reservation = await reserveInference(tenantId, promptTokenBound(req.body.prompt, prov.provider) + req.body.maxTokens);
    if (ctl.signal.aborted) {
      await releaseInference(tenantId, reservation);
      return;
    }
    let provider = { provider: prov.provider as string, model: prov.model ?? "unknown" };
    let usage;
    try {
      const url = aiRequestUrl("/v1/generate/stream");
      const payload = JSON.stringify({ prompt: req.body.prompt, provider: prov.provider, max_tokens: req.body.maxTokens, ...(prov.model ? { model: prov.model } : {}), ...(prov.apiKey ? { api_key: prov.apiKey } : {}) });
      const signal = AbortSignal.any([ctl.signal, AbortSignal.timeout(60_000)]);
      const up = await fetch(url, { method: "POST", signal, headers: { "content-type": "application/json", ...signedHeaders("POST", url, payload, tenantId, "/v1/generate/stream") }, body: payload }).catch(() => null);
      if (!up || !up.ok || !up.body) throw new HttpError(502, "provider_unavailable", "AI service unavailable");
      res.status(200).set({ "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
      const decoder = new TextDecoder();
      let pending = "";
      for await (const chunk of up.body as any) {
        res.write(chunk);
        pending += decoder.decode(chunk, { stream: true });
        const frames = pending.split("\n\n");
        pending = frames.pop()!.slice(-8192);
        for (const frame of frames) {
          if (!frame.startsWith("data: ")) continue;
          const data = JSON.parse(frame.slice(6));
          if (!data.done || data.fallback_from) continue;
          const actual = reportedUsage(data.usage);
          if (!actual) continue;
          provider = { provider: data.provider, model: data.model };
          usage = { ...actual, source: data.usage.source };
        }
      }
    } finally {
      await settleInference(tenantId, reservation, provider, usage);
    }
    res.end();
  } catch (e) { if (res.headersSent || res.destroyed) res.end(); else next(e); }
});
