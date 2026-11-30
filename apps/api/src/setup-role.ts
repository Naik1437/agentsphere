import { system } from "./lib/infra";

/** Sets the RLS application role's password from the environment (migration creates the role without one). */
(async () => {
  const pw = process.env.APP_DB_PASSWORD;
  if (!pw) { console.log("APP_DB_PASSWORD not set; RLS role not configured"); process.exit(0); }
  await system.$executeRawUnsafe(`ALTER ROLE agentsphere_app WITH PASSWORD '${pw.replace(/'/g, "''")}'`);
  console.log("agentsphere_app role ready");
  process.exit(0);
})().catch((e) => { console.error("setup-role failed:", e.message); process.exit(1); });
