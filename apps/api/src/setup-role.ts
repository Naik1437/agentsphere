import { PrismaClient } from "@prisma/client";

/** Runs once at start-up as the database owner (DATABASE_URL): sets the passwords of the two least-privilege roles from the environment. */
(async () => {
  const owner = new PrismaClient();
  for (const [role, env] of [["agentsphere_app", "APP_DB_PASSWORD"], ["agentsphere_system", "SYSTEM_DB_PASSWORD"]] as const) {
    const pw = process.env[env];
    if (!pw) { console.log(`${env} not set; role ${role} left without a login password`); continue; }
    await owner.$executeRawUnsafe(`ALTER ROLE ${role} WITH PASSWORD '${pw.replace(/'/g, "''")}'`);
    console.log(`${role} role ready`);
  }
  await owner.$disconnect();
  process.exit(0);
})().catch((e) => { console.error("setup-role failed:", e.message); process.exit(1); });
