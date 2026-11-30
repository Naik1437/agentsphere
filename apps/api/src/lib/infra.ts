import { PrismaClient } from "@prisma/client";
import Redis from "ioredis";
import crypto from "node:crypto";
import { config } from "../config";

import { AsyncLocalStorage } from "node:async_hooks";

/** `system` connects as the owner role (bypasses RLS): pre-auth lookups, workers, platform-admin and audit paths only. */
export const system = config.SYSTEM_DATABASE_URL ? new PrismaClient({ datasources: { db: { url: config.SYSTEM_DATABASE_URL } } }) : new PrismaClient();
const appBase = config.APP_DATABASE_URL ? new PrismaClient({ datasources: { db: { url: config.APP_DATABASE_URL } } }) : null;
const als = new AsyncLocalStorage<{ tenantId: string }>();
/** Bind the rest of this request to a tenant: every query then runs as the RLS-enforced role with app.tenant_id set. */
/** Scoped (als.run, NOT enterWith): the tenant context exists only for the downstream chain of this call, so it can never leak to other requests. */
export const runInTenant = <T>(tenantId: string, fn: () => T): T => (appBase ? als.run({ tenantId }, fn) : fn());
export const currentTenant = () => als.getStore()?.tenantId;
export const rlsActive = () => !!appBase;

const setCtx = (c: any, t: string) => c.$executeRaw`SELECT set_config('app.tenant_id', ${t}, true)`;
const rlsClient = appBase && appBase.$extends({
  query: {
    $allModels: {
      async $allOperations({ args, query }: any) {
        const t = als.getStore()?.tenantId;
        if (!t) throw new Error("RLS client used without a tenant context");
        const [, r] = await appBase.$transaction([setCtx(appBase, t), query(args)]);
        return r;
      },
    },
    async $queryRaw({ args, query }: any) { const [, r] = await appBase.$transaction([setCtx(appBase, als.getStore()!.tenantId), query(args)]); return r; },
    async $executeRaw({ args, query }: any) { const [, r] = await appBase.$transaction([setCtx(appBase, als.getStore()!.tenantId), query(args)]); return r; },
  },
});

/** Routes to the RLS client inside a bound request, otherwise to `system`. Array-form $transaction is not supported under RLS. */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    const store = als.getStore();
    if (!store || !rlsClient || !appBase) { const v = (system as any)[prop]; return typeof v === "function" ? v.bind(system) : v; }
    if (prop === "$transaction") {
      return (arg: any, opts?: any) => {
        if (typeof arg !== "function") return Promise.reject(new Error("array-form $transaction is unsupported under RLS; use the callback form"));
        return appBase.$transaction(async (tx) => { await setCtx(tx, store.tenantId); return arg(tx); }, { timeout: 15000, ...opts });
      };
    }
    const v = (rlsClient as any)[prop];
    return typeof v === "function" ? v.bind(rlsClient) : v;
  },
});
export const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });

export function log(level: string, msg: string, extra: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), level, msg, ...extra }));
}

const keyBuf = (b64: string) => Buffer.from(b64, "base64");
export const keyIdOf = (b64: string) => crypto.createHash("sha256").update(keyBuf(b64)).digest("hex").slice(0, 8);
const allKeys = () => [config.ENCRYPTION_KEY, ...(config.ENCRYPTION_KEY_PREVIOUS ? config.ENCRYPTION_KEY_PREVIOUS.split(",") : [])].filter((k) => keyBuf(k).length === 32);

export function encrypt(plain: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", keyBuf(config.ENCRYPTION_KEY), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return { ciphertext: ct.toString("base64"), iv: iv.toString("base64"), authTag: c.getAuthTag().toString("base64"), keyId: keyIdOf(config.ENCRYPTION_KEY) };
}

/** Decrypts with the key named by keyId; legacy rows (no key id) and unknown ids try every configured key. */
export function decrypt(p: { ciphertext: string; iv: string; authTag: string; keyId?: string }) {
  const keys = allKeys();
  const ordered = [...keys.filter((k) => keyIdOf(k) === p.keyId), ...keys.filter((k) => keyIdOf(k) !== p.keyId)];
  for (const k of ordered) {
    try {
      const d = crypto.createDecipheriv("aes-256-gcm", keyBuf(k), Buffer.from(p.iv, "base64"));
      d.setAuthTag(Buffer.from(p.authTag, "base64"));
      return Buffer.concat([d.update(Buffer.from(p.ciphertext, "base64")), d.final()]).toString("utf8");
    } catch { /* try next key */ }
  }
  throw new Error("secret cannot be decrypted with any configured key");
}

/** Re-encrypt every secret under the current key (platform-admin operation; uses the owner role to span tenants). */
export async function rotateSecrets() {
  const rows = await system.secret.findMany();
  let rotated = 0, skipped = 0;
  const cur = keyIdOf(config.ENCRYPTION_KEY);
  for (const r of rows) {
    if (r.keyId === cur) { skipped++; continue; }
    const e = encrypt(decrypt(r));
    await system.secret.update({ where: { id: r.id }, data: e });
    rotated++;
  }
  return { rotated, alreadyCurrent: skipped, currentKeyId: cur };
}

export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");

export async function audit(a: {
  tenantId: string; actorId?: string | null; action: string; resource?: string; requestId?: string; meta?: object;
}) {
  // audit rows carry an explicit tenant id; when it differs from the bound tenant (platform actions) use the owner role
  const client = currentTenant() === a.tenantId ? prisma : system;
  await client.auditLog.create({
    data: { tenantId: a.tenantId, actorId: a.actorId ?? null, action: a.action, resource: a.resource, requestId: a.requestId, meta: a.meta as object | undefined },
  });
}

/** Bytes columns come back as a Buffer from direct clients but can be a base64 string through the RLS extension's batch path; normalize. */
export function toBuf(v: unknown): Buffer {
  if (v == null) return Buffer.alloc(0);
  if (typeof v === "string") return Buffer.from(v, "base64");
  if (Buffer.isBuffer(v)) return v;
  if (v instanceof Uint8Array) return Buffer.from(v);
  if (typeof v === "object" && (v as any).type === "Buffer" && Array.isArray((v as any).data)) return Buffer.from((v as any).data);
  throw new Error("unsupported bytes value");
}
