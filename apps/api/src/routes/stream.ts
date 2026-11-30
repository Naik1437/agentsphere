import { z } from "zod";
import { config } from "../config";
import { signedHeaders } from "../lib/internal-auth";
import { prisma } from "../lib/infra";
import { HttpError, requireAccess, validate } from "../middleware/core";
import { apiRouter } from "./resources";

const body = z.object({ prompt: z.string().min(1).max(8000), provider: z.enum(["ollama", "mock"]).default("ollama"), maxTokens: z.number().int().min(1).max(512).default(128) });

/** Server-sent events proxy to the FastAPI gateway; records token usage from the final frame. */
apiRouter.post("/providers/generate/stream", requireAccess({ roles: ["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR"], scope: "providers:invoke" }), validate(body), async (req, res, next) => {
  const ctrl = new AbortController();
  res.on("close", () => ctrl.abort());
  try {
    const url = `${config.AI_SERVICE_URL}/v1/generate/stream`;
    const payload = JSON.stringify({ prompt: req.body.prompt, provider: req.body.provider, max_tokens: req.body.maxTokens });
    const up = await fetch(url, { method: "POST", signal: ctrl.signal, headers: { "content-type": "application/json", ...signedHeaders("POST", url, payload) }, body: payload }).catch(() => null);
    if (!up || !up.ok || !up.body) throw new HttpError(502, "provider_unavailable", "AI service unavailable");
    res.status(200).set({ "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
    let tail = "";
    for await (const chunk of up.body as any) {
      res.write(chunk);
      tail = (tail + Buffer.from(chunk).toString()).slice(-2000);
    }
    const m = tail.match(/data: (\{"done".*\})\n\n/);
    if (m) {
      const d = JSON.parse(m[1]);
      await prisma.tokenUsage.create({ data: { tenantId: req.principal!.tenantId, provider: d.provider, model: d.model, promptTokens: d.usage?.prompt_tokens ?? 0, completionTokens: d.usage?.completion_tokens ?? 0 } });
    }
    res.end();
  } catch (e) { if (res.headersSent) res.end(); else next(e); }
});
