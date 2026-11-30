// Generates a local .env with random secrets (never committed). Refuses to overwrite.
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";

if (existsSync(".env")) { console.log(".env exists; not overwriting"); process.exit(0); }
const r = (n) => randomBytes(n).toString("hex");
writeFileSync(".env", [
  `POSTGRES_PASSWORD=${r(16)}`,
  `REDIS_PASSWORD=${r(16)}`,
  `AI_SERVICE_TOKEN=${r(24)}`,
  `JWT_ACCESS_SECRET=${r(32)}`,
  `ENCRYPTION_KEY=${randomBytes(32).toString("base64")}`,
  `APP_DB_PASSWORD=${r(16)}`,
  `SYSTEM_DB_PASSWORD=${r(16)}`,
  `INTERNAL_SIGNING_KEY=${r(32)}`,
  `SEED_PASSWORD=${r(10)}Aa1!`,
  `OLLAMA_URL=http://host.docker.internal:11434`,
  `NEXT_PUBLIC_API_URL=http://localhost:4009`,
  "",
].join("\n"));
console.log(".env generated");
