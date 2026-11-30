// Writes the Alertmanager webhook credential from .env (git-ignored file). Run before starting the monitoring profile.
import { readFileSync, writeFileSync } from "node:fs";
const env = Object.fromEntries(
  readFileSync(process.argv[2] ?? ".env", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
writeFileSync("infra/alertmanager/webhook-token", env.AI_SERVICE_TOKEN);
console.log("alertmanager webhook token written");
