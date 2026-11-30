import crypto from "node:crypto";
import { Request, Response } from "express";
import { system } from "../lib/infra";
import { verifyInternal } from "../lib/internal-auth";

/**
 * SANDBOX refund receiver (a stand-in for an external payment API; no money moves). Durable idempotency: the (tenant, Idempotency-Key)
 * pair is a unique row in PostgreSQL, so replays after crashes/restarts/retries return the SAME refund and never create a second one.
 * Requests must be HMAC-signed by an internal caller and bound to a tenant.
 */
export async function sandboxRefunds(req: Request, res: Response) {
  const raw = typeof req.body === "string" ? req.body : "";
  const tenant = verifyInternal(req.headers, req.method, req.path, raw);
  if (!tenant || tenant === "-") return res.status(401).json({ error: { code: "unauthorized", message: "Unauthorized" } });
  const key = req.header("idempotency-key") ?? "";
  if (!/^[\w:.-]{8,120}$/.test(key)) return res.status(400).json({ error: { code: "bad_idempotency_key", message: "Idempotency-Key required" } });
  let orderId = "";
  try { orderId = String(JSON.parse(raw || "{}").orderId ?? "").slice(0, 40); } catch { return res.status(400).json({ error: { code: "bad_json", message: "Malformed JSON" } }); }
  if (!/^[A-Za-z0-9-]{1,40}$/.test(orderId)) return res.status(400).json({ error: { code: "validation_error", message: "orderId invalid" } });
  try {
    const row = await system.sandboxRefund.create({ data: { tenantId: tenant, idempotencyKey: key, orderId, refundId: crypto.randomUUID() } });
    return res.json({ sandbox: true, refundId: row.refundId, orderId, replayed: false });
  } catch (e: any) {
    if (e?.code !== "P2002") throw e;
    const row = await system.sandboxRefund.findUniqueOrThrow({ where: { tenantId_idempotencyKey: { tenantId: tenant, idempotencyKey: key } } });
    return res.json({ sandbox: true, refundId: row.refundId, orderId: row.orderId, replayed: true });
  }
}
