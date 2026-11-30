import { PrismaClient } from "@prisma/client";
import Redis from "ioredis";
import crypto from "node:crypto";
import { config } from "../config";

export const prisma = new PrismaClient();
export const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });

export function log(level: string, msg: string, extra: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), level, msg, ...extra }));
}

const key = () => Buffer.from(config.ENCRYPTION_KEY, "base64");

export function encrypt(plain: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return { ciphertext: ct.toString("base64"), iv: iv.toString("base64"), authTag: c.getAuthTag().toString("base64") };
}

export function decrypt(p: { ciphertext: string; iv: string; authTag: string }) {
  const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(p.iv, "base64"));
  d.setAuthTag(Buffer.from(p.authTag, "base64"));
  return Buffer.concat([d.update(Buffer.from(p.ciphertext, "base64")), d.final()]).toString("utf8");
}

export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");

export async function audit(a: {
  tenantId: string; actorId?: string | null; action: string; resource?: string; requestId?: string; meta?: object;
}) {
  await prisma.auditLog.create({
    data: { tenantId: a.tenantId, actorId: a.actorId ?? null, action: a.action, resource: a.resource, requestId: a.requestId, meta: a.meta as object | undefined },
  });
}
