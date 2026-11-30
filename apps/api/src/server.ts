import { createApp } from "./app";
import { config } from "./config";
import { log, prisma, redis } from "./lib/infra";

const server = createApp().listen(config.PORT, () => log("info", "api listening", { port: config.PORT }));

async function shutdown(sig: string) {
  log("info", "shutting down", { sig });
  server.closeIdleConnections(); // keep-alive sockets would otherwise block close() until the kill timeout
  server.close(async () => {
    await prisma.$disconnect();
    redis.disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
