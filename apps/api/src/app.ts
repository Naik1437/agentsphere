import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config";
import { prisma, redis } from "./lib/infra";
import { errorHandler, rateLimit, requestId } from "./middleware/core";
import { authRouter } from "./routes/auth";
import { apiRouter } from "./routes/resources";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(requestId);
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN.split(",") }));
  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/ready", async (_req, res) => {
    const checks: Record<string, string> = {};
    await prisma.$queryRaw`SELECT 1`.then(() => (checks.postgres = "ok")).catch(() => (checks.postgres = "down"));
    await redis.ping().then(() => (checks.redis = "ok")).catch(() => (checks.redis = "down"));
    const ok = Object.values(checks).every((v) => v === "ok");
    res.status(ok ? 200 : 503).json({ status: ok ? "ready" : "not_ready", checks });
  });

  app.use("/v1/auth", authRouter);
  app.use("/v1", rateLimit("api", config.RATE_LIMIT_PER_MIN), apiRouter);
  app.use((req, res) => res.status(404).json({ error: { code: "not_found", message: "Route not found", requestId: req.id } }));
  app.use(errorHandler);
  return app;
}
