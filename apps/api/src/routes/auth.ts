import bcrypt from "bcryptjs";
import { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { config } from "../config";
import { audit, prisma, randomToken, sha256 } from "../lib/infra";
import { authenticate, HttpError, rateLimit, readCookie, signAccess, validate } from "../middleware/core";

export const authRouter = Router();

const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);
const loginSchema = z.object({ tenantSlug: z.string().min(1).max(64), email: z.string().email().max(254), password: z.string().min(1).max(200) });
const tokenSchema = z.object({ refreshToken: z.string().min(20).max(200).optional() });
const cookieMode = (req: any) => req.header("x-auth-mode") === "cookie";
function setCookies(req: any, res: any, access: string, refresh: string) {
  const secure = req.secure || req.header("x-forwarded-proto") === "https";
  const base = { httpOnly: true, sameSite: "strict" as const, secure };
  res.cookie("as_at", access, { ...base, path: "/", maxAge: config.ACCESS_TTL_SECONDS * 1000 });
  res.cookie("as_rt", refresh, { ...base, path: "/v1/auth", maxAge: config.REFRESH_TTL_SECONDS * 1000 });
}
const clearCookies = (res: any) => { res.clearCookie("as_at", { path: "/" }); res.clearCookie("as_rt", { path: "/v1/auth" }); };
const tokenFrom = (req: any) => (req.body?.refreshToken as string | undefined) ?? readCookie(req, "as_rt");

async function issueRefresh(user: { id: string; tenantId: string }, familyId = crypto.randomUUID()) {
  const token = randomToken(48);
  const row = await prisma.refreshToken.create({
    data: { tenantId: user.tenantId, userId: user.id, familyId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + config.REFRESH_TTL_SECONDS * 1000) },
  });
  return { token, row };
}

authRouter.post("/login", rateLimit("login", config.LOGIN_RATE_LIMIT_PER_MIN), validate(loginSchema), async (req, res, next) => {
  try {
    const { tenantSlug, email, password } = req.body as z.infer<typeof loginSchema>;
    const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug } });
    const user = tenant ? await prisma.user.findUnique({ where: { tenantId_email: { tenantId: tenant.id, email: email.toLowerCase() } } }) : null;
    // constant-ish time: always run a bcrypt compare
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !user.active || !ok) {
      if (tenant) await audit({ tenantId: tenant.id, action: "auth.login_failed", requestId: req.id, meta: { email } });
      throw new HttpError(401, "invalid_credentials", "Invalid credentials");
    }
    const { token } = await issueRefresh(user);
    await audit({ tenantId: user.tenantId, actorId: user.id, action: "auth.login", requestId: req.id });
    const access = signAccess({ id: user.id, tenantId: user.tenantId, role: user.role });
    if (cookieMode(req)) { setCookies(req, res, access, token); return res.json({ expiresIn: config.ACCESS_TTL_SECONDS, role: user.role }); } // tokens never reach JS
    res.json({ accessToken: access, refreshToken: token, expiresIn: config.ACCESS_TTL_SECONDS, role: user.role });
  } catch (e) { next(e); }
});

authRouter.post("/refresh", rateLimit("refresh", 30), validate(tokenSchema), async (req, res, next) => {
  try {
    const presented = tokenFrom(req);
    if (!presented) throw new HttpError(401, "invalid_refresh", "Invalid refresh token");
    const hash = sha256(presented);
    const existing = await prisma.refreshToken.findUnique({ where: { tokenHash: hash }, include: { user: true } });
    if (!existing) throw new HttpError(401, "invalid_refresh", "Invalid refresh token");
    if (existing.revokedAt) {
      // reuse of a rotated/revoked token => assume theft, kill the whole family
      await prisma.refreshToken.updateMany({ where: { familyId: existing.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit({ tenantId: existing.tenantId, actorId: existing.userId, action: "auth.refresh_reuse_detected", requestId: req.id });
      throw new HttpError(401, "invalid_refresh", "Invalid refresh token");
    }
    if (existing.expiresAt < new Date() || !existing.user.active) throw new HttpError(401, "invalid_refresh", "Invalid refresh token");
    const next_ = await prisma.$transaction(async (tx) => {
      // atomic claim: only one concurrent request can revoke this token
      const claimed = await tx.refreshToken.updateMany({ where: { id: existing.id, revokedAt: null }, data: { revokedAt: new Date() } });
      if (claimed.count !== 1) throw new HttpError(401, "invalid_refresh", "Invalid refresh token");
      const token = randomToken(48);
      const row = await tx.refreshToken.create({
        data: { tenantId: existing.tenantId, userId: existing.userId, familyId: existing.familyId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + config.REFRESH_TTL_SECONDS * 1000) },
      });
      await tx.refreshToken.update({ where: { id: existing.id }, data: { replacedBy: row.id } });
      return token;
    });
    await audit({ tenantId: existing.tenantId, actorId: existing.userId, action: "auth.refresh", requestId: req.id });
    const access2 = signAccess({ id: existing.user.id, tenantId: existing.tenantId, role: existing.user.role });
    if (cookieMode(req)) { setCookies(req, res, access2, next_); return res.json({ expiresIn: config.ACCESS_TTL_SECONDS }); }
    res.json({ accessToken: access2, refreshToken: next_, expiresIn: config.ACCESS_TTL_SECONDS });
  } catch (e) { next(e); }
});

authRouter.post("/logout", validate(tokenSchema), async (req, res, next) => {
  try {
    const presented = tokenFrom(req);
    const rt = presented ? await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(presented) } }) : null;
    if (rt) {
      await prisma.refreshToken.updateMany({ where: { familyId: rt.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit({ tenantId: rt.tenantId, actorId: rt.userId, action: "auth.logout", requestId: req.id });
    }
    clearCookies(res);
    res.status(204).end();
  } catch (e) { next(e); }
});

authRouter.get("/me", authenticate, async (req, res) => {
  const p = req.principal!;
  res.json({ kind: p.kind, tenantId: p.tenantId, userId: p.userId, role: p.role, scopes: p.scopes });
});
