import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4009),
  DATABASE_URL: z.string().url(),
  SYSTEM_DATABASE_URL: z.string().url().optional(), // least-privilege BYPASSRLS role (not the owner)
  JWT_ACCESS_SECRET_PREVIOUS: z.string().optional(),
  INTERNAL_SIGNING_KEY: z.string().min(32),
  APP_DATABASE_URL: z.string().url().optional(), // non-superuser role => RLS enforced on the request path
  ENCRYPTION_KEY_PREVIOUS: z.string().optional(),
  REDIS_URL: z.string().url(),
  AI_SERVICE_URL: z.string().url(),
  AI_SERVICE_TOKEN: z.string().min(16),
  JWT_ACCESS_SECRET: z.string().min(32),
  ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 bytes, base64"),
  ACCESS_TTL_SECONDS: z.coerce.number().int().default(900),
  REFRESH_TTL_SECONDS: z.coerce.number().int().default(60 * 60 * 24 * 7),
  CORS_ORIGIN: z.string().default("http://localhost:3009"),
  RATE_LIMIT_PER_MIN: z.coerce.number().int().default(120),
  LOGIN_RATE_LIMIT_PER_MIN: z.coerce.number().int().default(10),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Names only – never print values (they may be secrets).
  const bad = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  console.error(JSON.stringify({ level: "fatal", msg: "invalid environment", detail: bad }));
  process.exit(1);
}
export const config = parsed.data;
