import bcrypt from "bcryptjs";
import { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { EMBED_PROVIDER, aiPost, enqueueExecution, enqueueIngestion } from "../lib/ai";
import { RATE_MICROS_PER_TOKEN, isTerminal, transition, workflowSchema } from "../lib/engine";
import { audit, prisma, rotateSecrets, sha256, system } from "../lib/infra";
import { createExecution } from "../lib/quota";
import { SsrfError, checkUrlSyntax } from "../lib/ssrf";
import { HttpError, requireAccess, validate } from "../middleware/core";
import { apiRouter } from "./resources";

const r = apiRouter;
const OWNER = ["ORG_OWNER"] as const;
const BUILD = ["ORG_OWNER", "AI_BUILDER"] as const;
const RUN = ["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR"] as const;
const OPS = ["ORG_OWNER", "WORKFLOW_OPERATOR"] as const;
const ALL = ["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR", "AUDITOR"] as const;
const g = (roles: readonly string[], scope?: string) => requireAccess({ roles: roles as any, scope });
const tid = (req: any) => req.principal!.tenantId as string;
const uid = (req: any) => req.principal!.userId as string | undefined;
const pageQ = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20), offset: z.coerce.number().int().min(0).default(0), q: z.string().max(100).optional(), status: z.string().max(30).optional(), agentId: z.string().uuid().optional(), sourceId: z.string().uuid().optional() });
const wrap = (fn: (req: any, res: any) => Promise<unknown>) => (req: any, res: any, next: any) => fn(req, res).catch(next);
const uuidParam = (v: string) => { if (!/^[0-9a-f-]{36}$/i.test(v)) throw new HttpError(404, "not_found", "Not found"); return v; };

// Hosted assessment recovery: bounded tenant-triggered queue drain, not an unrestricted admin endpoint.
r.post("/worker/drain", g(RUN), wrap(async (req, res) => {
  if (process.env.AGENTSPHERE_HOSTED_DRAIN !== "1") throw new HttpError(404, "not_found", "Not found");
  const { drainHostedQueues } = await import("../hosted-worker");
  await drainHostedQueues(tid(req));
  res.json({ status: "batch_attempted" });
}));

// ======== Members ========
const memberIn = z.object({ email: z.string().email().max(254), role: z.enum(["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR", "AUDITOR"]), password: z.string().min(12).max(200) });
r.get("/members", g(["ORG_OWNER", "AUDITOR"]), validate(pageQ, "query"), wrap(async (req, res) => {
  const { limit, offset } = req.query;
  const where = { tenantId: tid(req) };
  const [items, total] = await Promise.all([prisma.user.findMany({ where, take: limit, skip: offset, orderBy: { createdAt: "asc" }, select: { id: true, email: true, role: true, active: true, createdAt: true } }), prisma.user.count({ where })]);
  res.json({ items, total, limit, offset });
}));
r.post("/members", g(OWNER), validate(memberIn), wrap(async (req, res) => {
  const b = req.body as z.infer<typeof memberIn>;
  const u = await prisma.user.create({ data: { tenantId: tid(req), email: b.email.toLowerCase(), role: b.role, passwordHash: await bcrypt.hash(b.password, 10) }, select: { id: true, email: true, role: true, active: true } })
    .catch((e) => { if (e.code === "P2002") throw new HttpError(409, "conflict", "Member already exists"); throw e; });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "member.create", resource: u.id, requestId: req.id, meta: { role: b.role } });
  res.status(201).json(u);
}));
const memberPatch = z.object({ role: z.enum(["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR", "AUDITOR"]).optional(), active: z.boolean().optional() });
r.patch("/members/:id", g(OWNER), validate(memberPatch), wrap(async (req, res) => {
  const id = uuidParam(req.params.id);
  if (id === uid(req) && (req.body.active === false || req.body.role)) throw new HttpError(409, "conflict", "You cannot change your own role or deactivate yourself");
  const r1 = await prisma.user.updateMany({ where: { id, tenantId: tid(req) }, data: req.body });
  if (!r1.count) throw new HttpError(404, "not_found", "Member not found");
  if (req.body.active === false) await prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "member.update", resource: id, requestId: req.id, meta: req.body });
  res.json({ ok: true });
}));
r.get("/tenant", g(ALL), wrap(async (req, res) => {
  res.json(await prisma.tenant.findUnique({ where: { id: tid(req) }, select: { id: true, slug: true, name: true, suspended: true, createdAt: true } }));
}));

// ======== Agents (extended) ========
const agentPatch = z.object({ name: z.string().min(1).max(100).optional(), description: z.string().max(500).nullable().optional(), maxSteps: z.number().int().min(1).max(50).optional(), workflow: workflowSchema.optional(), providerConfigId: z.string().uuid().nullable().optional(), archived: z.boolean().optional() });
r.patch("/agents/:id", g(BUILD), validate(agentPatch), wrap(async (req, res) => {
  const id = uuidParam(req.params.id);
  const b = req.body as z.infer<typeof agentPatch>;
  if (b.providerConfigId && !(await prisma.providerConfig.findFirst({ where: { id: b.providerConfigId, tenantId: tid(req) } }))) throw new HttpError(404, "not_found", "Provider config not found");
  const upd = await prisma.agent.updateMany({ where: { id, tenantId: tid(req) }, data: b as any }).catch((e) => { if (e.code === "P2002") throw new HttpError(409, "conflict", "Agent name already exists"); throw e; });
  if (!upd.count) throw new HttpError(404, "not_found", "Agent not found");
  await audit({ tenantId: tid(req), actorId: uid(req), action: "agent.update", resource: id, requestId: req.id, meta: { fields: Object.keys(b) } });
  res.json(await prisma.agent.findUnique({ where: { id } }));
}));
r.get("/agents/:id/detail", g(ALL), wrap(async (req, res) => {
  const a = await prisma.agent.findFirst({ where: { id: uuidParam(req.params.id), tenantId: tid(req) }, include: { agentTools: { include: { tool: { select: { id: true, name: true } } } }, promptVersions: { orderBy: { version: "desc" }, take: 20 } } });
  if (!a) throw new HttpError(404, "not_found", "Agent not found");
  res.json(a);
}));
r.put("/agents/:id/tools", g(BUILD), validate(z.object({ toolIds: z.array(z.string().uuid()).max(30) })), wrap(async (req, res) => {
  const id = uuidParam(req.params.id);
  const agent = await prisma.agent.findFirst({ where: { id, tenantId: tid(req) } });
  if (!agent) throw new HttpError(404, "not_found", "Agent not found");
  const tools = await prisma.tool.findMany({ where: { id: { in: req.body.toolIds }, tenantId: tid(req) } });
  if (tools.length !== new Set(req.body.toolIds).size) throw new HttpError(404, "not_found", "Tool not found"); // foreign/unknown tool ids rejected
  await prisma.$transaction(async (tx) => { await tx.agentTool.deleteMany({ where: { agentId: id } }); await tx.agentTool.createMany({ data: tools.map((t) => ({ tenantId: tid(req), agentId: id, toolId: t.id })) }); });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "agent.tools_set", resource: id, requestId: req.id, meta: { tools: tools.map((t) => t.name) } });
  res.json({ ok: true, tools: tools.map((t) => t.name) });
}));

// ======== Prompt versions: immutable, reviewed, then activated ========
r.get("/agents/:id/prompts", g(ALL), wrap(async (req, res) => {
  const id = uuidParam(req.params.id);
  if (!(await prisma.agent.findFirst({ where: { id, tenantId: tid(req) } }))) throw new HttpError(404, "not_found", "Agent not found");
  res.json({ items: await prisma.promptVersion.findMany({ where: { agentId: id, tenantId: tid(req) }, orderBy: { version: "desc" } }) });
}));
r.post("/agents/:id/prompts", g(BUILD), validate(z.object({ content: z.string().min(1).max(8000) })), wrap(async (req, res) => {
  const id = uuidParam(req.params.id);
  if (!(await prisma.agent.findFirst({ where: { id, tenantId: tid(req) } }))) throw new HttpError(404, "not_found", "Agent not found");
  for (let attempt = 0; attempt < 5; attempt++) { // optimistic: unique(agentId, version) arbitrates concurrent creators
    const max = await prisma.promptVersion.aggregate({ where: { agentId: id }, _max: { version: true } });
    try {
      const pv = await prisma.promptVersion.create({ data: { tenantId: tid(req), agentId: id, version: (max._max.version ?? 0) + 1, content: req.body.content, createdBy: uid(req) } });
      await audit({ tenantId: tid(req), actorId: uid(req), action: "prompt.create", resource: pv.id, requestId: req.id, meta: { version: pv.version } });
      return res.status(201).json(pv);
    } catch (e: any) { if (e.code !== "P2002") throw e; }
  }
  throw new HttpError(409, "conflict", "Could not allocate a version, retry");
}));
r.post("/agents/:id/prompts/:version/approve", g(OWNER), wrap(async (req, res) => {
  const pv = await prisma.promptVersion.findFirst({ where: { agentId: uuidParam(req.params.id), version: Number(req.params.version), tenantId: tid(req) } });
  if (!pv) throw new HttpError(404, "not_found", "Prompt version not found");
  if (pv.createdBy === uid(req)) throw new HttpError(403, "separation_of_duties", "Authors cannot approve their own prompt version");
  await prisma.promptVersion.update({ where: { id: pv.id }, data: { status: "APPROVED", approvedBy: uid(req) } });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "prompt.approve", resource: pv.id, requestId: req.id, meta: { version: pv.version } });
  res.json({ ok: true });
}));
r.post("/agents/:id/prompts/:version/activate", g(BUILD), wrap(async (req, res) => {
  const agentId = uuidParam(req.params.id);
  const pv = await prisma.promptVersion.findFirst({ where: { agentId, version: Number(req.params.version), tenantId: tid(req) } });
  if (!pv) throw new HttpError(404, "not_found", "Prompt version not found");
  if (pv.status !== "APPROVED") throw new HttpError(409, "not_approved", "Only approved prompt versions can be activated");
  await prisma.$transaction(async (tx) => { await tx.promptVersion.updateMany({ where: { agentId, active: true }, data: { active: false } }); await tx.promptVersion.update({ where: { id: pv.id }, data: { active: true } }); });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "prompt.activate", resource: pv.id, requestId: req.id, meta: { version: pv.version } });
  res.json({ ok: true });
}));

// ======== Tool registry (versioned, immutable schemas) ========
const toolName = z.string().regex(/^[a-z][a-z0-9_]{1,40}$/);
const schemaIn = z.object({ type: z.literal("object"), properties: z.record(z.string(), z.object({ type: z.enum(["string", "number", "integer", "boolean"]), pattern: z.string().max(100).optional(), maxLength: z.number().int().max(1000).optional(), enum: z.array(z.string()).max(50).optional(), minimum: z.number().optional(), maximum: z.number().optional() })), required: z.array(z.string()).optional() });
const configIn = z.object({ kind: z.literal("http"), method: z.enum(["GET", "POST"]), urlTemplate: z.string().url().max(300), allowedHosts: z.array(z.string().max(100)).min(1).max(5) });
const toolIn = z.object({ name: toolName, description: z.string().max(500).optional(), schema: schemaIn, requiresApproval: z.boolean().default(false), config: configIn });
const checkCfg = (c: z.infer<typeof configIn>) => { try { checkUrlSyntax(c.urlTemplate, c.allowedHosts); } catch (e) { if (e instanceof SsrfError) throw new HttpError(400, "unsafe_tool_url", e.message); throw e; } };
r.get("/tools", g(ALL), validate(pageQ, "query"), wrap(async (req, res) => {
  const { limit, offset, q } = req.query;
  const where = { tenantId: tid(req), ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) };
  const [items, total] = await Promise.all([prisma.tool.findMany({ where, take: limit, skip: offset, orderBy: { name: "asc" } }), prisma.tool.count({ where })]);
  res.json({ items, total, limit, offset });
}));
r.post("/tools", g(BUILD), validate(toolIn), wrap(async (req, res) => {
  const b = req.body as z.infer<typeof toolIn>;
  checkCfg(b.config);
  const t = await prisma.$transaction(async (tx) => {
    const t = await tx.tool.create({ data: { tenantId: tid(req), name: b.name, description: b.description, schemaJson: b.schema as any, requiresApproval: b.requiresApproval, config: b.config as any } });
    await tx.toolVersion.create({ data: { tenantId: tid(req), toolId: t.id, version: 1, schemaJson: b.schema as any, createdBy: uid(req) } });
    return t;
  }).catch((e) => { if (e.code === "P2002") throw new HttpError(409, "conflict", "Tool name already exists"); throw e; });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "tool.create", resource: t.id, requestId: req.id });
  res.status(201).json(t);
}));
r.get("/tools/:id/versions", g(ALL), wrap(async (req, res) => {
  const id = uuidParam(req.params.id);
  res.json({ items: await prisma.toolVersion.findMany({ where: { toolId: id, tenantId: tid(req) }, orderBy: { version: "desc" } }) });
}));
/** Tool schema changes are PROPOSALS: an ORG_OWNER other than the proposer must approve before version n+1 exists. */
r.post("/tools/:id/versions", g(BUILD), validate(z.object({ schema: schemaIn })), wrap(async (req, res) => {
  const id = uuidParam(req.params.id);
  if (!(await prisma.tool.findFirst({ where: { id, tenantId: tid(req) } }))) throw new HttpError(404, "not_found", "Tool not found");
  const p = await prisma.toolSchemaProposal.create({ data: { tenantId: tid(req), toolId: id, schemaJson: req.body.schema, proposedBy: uid(req) } });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "tool.schema_proposed", resource: p.id, requestId: req.id });
  res.status(202).json({ proposalId: p.id, status: "PENDING" });
}));
r.get("/tool-proposals", g(ALL), validate(pageQ, "query"), wrap(async (req, res) => {
  const { limit, offset, status } = req.query;
  const where: any = { tenantId: tid(req), ...(status ? { status } : {}) };
  const [items, total] = await Promise.all([prisma.toolSchemaProposal.findMany({ where, take: limit, skip: offset, orderBy: { createdAt: "desc" }, include: { tool: { select: { name: true } } } }), prisma.toolSchemaProposal.count({ where })]);
  res.json({ items, total, limit, offset });
}));
for (const decision of ["approve", "reject"] as const) {
  r.post(`/tool-proposals/:id/${decision}`, g(OWNER), wrap(async (req, res) => {
    const id = uuidParam(req.params.id);
    const out = await prisma.$transaction(async (tx) => {
      const p = await tx.toolSchemaProposal.findFirst({ where: { id, tenantId: tid(req) } });
      if (!p) throw new HttpError(404, "not_found", "Proposal not found");
      if (p.proposedBy === uid(req)) throw new HttpError(403, "separation_of_duties", "The proposer cannot decide their own schema change");
      const claimed = await tx.toolSchemaProposal.updateMany({ where: { id, status: "PENDING" }, data: { status: decision === "approve" ? "APPROVED" : "REJECTED", decidedBy: uid(req), decidedAt: new Date() } });
      if (claimed.count !== 1) throw new HttpError(409, "not_pending", "Proposal already decided");
      if (decision === "reject") return { version: null };
      const t = await tx.tool.findFirstOrThrow({ where: { id: p.toolId, tenantId: tid(req) } });
      const v = t.schemaVersion + 1;
      const bumped = await tx.tool.updateMany({ where: { id: t.id, schemaVersion: t.schemaVersion }, data: { schemaVersion: v, schemaJson: p.schemaJson as any } });
      if (bumped.count !== 1) throw new HttpError(409, "conflict", "Concurrent schema update, retry");
      await tx.toolVersion.create({ data: { tenantId: tid(req), toolId: t.id, version: v, schemaJson: p.schemaJson as any, createdBy: p.proposedBy } });
      return { version: v };
    });
    await audit({ tenantId: tid(req), actorId: uid(req), action: `tool.schema_${decision}d`, resource: id, requestId: req.id, meta: out });
    res.json(out);
  }));
}

// ======== Knowledge ========
r.get("/knowledge-sources", g(ALL, "knowledge:read"), wrap(async (req, res) => {
  res.json({ items: await prisma.knowledgeSource.findMany({ where: { tenantId: tid(req) }, orderBy: { name: "asc" } }) });
}));
r.post("/knowledge-sources", g(BUILD), validate(z.object({ name: z.string().min(1).max(100) })), wrap(async (req, res) => {
  const s = await prisma.knowledgeSource.create({ data: { tenantId: tid(req), name: req.body.name } }).catch((e) => { if (e.code === "P2002") throw new HttpError(409, "conflict", "Source already exists"); throw e; });
  res.status(201).json(s);
}));
const MAX_UPLOAD = 5 * 1024 * 1024;
const docIn = z.object({ sourceId: z.string().uuid(), filename: z.string().min(1).max(200).regex(/^[\w .()-]+\.(txt|pdf|docx)$/i, "unsupported file name/type"), contentBase64: z.string().min(1).max(MAX_UPLOAD * 2) });
r.post("/documents", g(BUILD), validate(docIn), wrap(async (req, res) => {
  const b = req.body as z.infer<typeof docIn>;
  const src = await prisma.knowledgeSource.findFirst({ where: { id: b.sourceId, tenantId: tid(req) } });
  if (!src) throw new HttpError(404, "not_found", "Knowledge source not found");
  const raw = Buffer.from(b.contentBase64, "base64");
  if (raw.length === 0) throw new HttpError(400, "empty_file", "File is empty");
  if (raw.length > MAX_UPLOAD) throw new HttpError(413, "too_large", "File exceeds 5 MB");
  const out = await prisma.$transaction(async (tx) => {
    const doc = await tx.document.create({ data: { tenantId: tid(req), sourceId: src.id, filename: b.filename, mimeType: "application/octet-stream", sizeBytes: raw.length, contentHash: sha256(raw.toString("base64")), raw } });
    const job = await tx.ingestionJob.create({ data: { tenantId: tid(req), documentId: doc.id } });
    return { doc, job };
  }).catch((e) => { if (e.code === "P2002") throw new HttpError(409, "duplicate_document", "This exact file is already in the source"); throw e; });
  await enqueueIngestion(out.job.id);
  await audit({ tenantId: tid(req), actorId: uid(req), action: "document.upload", resource: out.doc.id, requestId: req.id });
  const { raw: _r, ...safe } = out.doc;
  res.status(202).json({ ...safe, jobId: out.job.id });
}));
r.get("/documents", g(ALL, "knowledge:read"), validate(pageQ, "query"), wrap(async (req, res) => {
  const { limit, offset, q, status, sourceId } = req.query;
  const where: any = { tenantId: tid(req), ...(status ? { status } : {}), ...(sourceId ? { sourceId } : {}), ...(q ? { filename: { contains: q, mode: "insensitive" } } : {}) };
  const [items, total] = await Promise.all([prisma.document.findMany({ where, take: limit, skip: offset, orderBy: { createdAt: "desc" }, select: { id: true, sourceId: true, filename: true, sizeBytes: true, status: true, chunkCount: true, indexVersion: true, errorMessage: true, metadata: true, createdAt: true } }), prisma.document.count({ where })]);
  res.json({ items, total, limit, offset });
}));
r.get("/documents/:id/chunks", g(ALL, "knowledge:read"), validate(pageQ, "query"), wrap(async (req, res) => {
  const doc = await prisma.document.findFirst({ where: { id: uuidParam(req.params.id), tenantId: tid(req) } });
  if (!doc) throw new HttpError(404, "not_found", "Document not found");
  res.json({ items: await prisma.chunk.findMany({ where: { documentId: doc.id, tenantId: tid(req) }, orderBy: { ordinal: "asc" }, take: req.query.limit, skip: req.query.offset, select: { ordinal: true, text: true } }) });
}));
r.post("/documents/:id/reindex", g(BUILD), wrap(async (req, res) => {
  const doc = await prisma.document.findFirst({ where: { id: uuidParam(req.params.id), tenantId: tid(req) } });
  if (!doc) throw new HttpError(404, "not_found", "Document not found");
  const job = await prisma.ingestionJob.create({ data: { tenantId: tid(req), documentId: doc.id } }).catch((e) => { if (e.code === "P2002" || e.code === "P2010") throw new HttpError(409, "job_active", "An ingestion job is already active"); throw e; });
  await enqueueIngestion(job.id);
  await audit({ tenantId: tid(req), actorId: uid(req), action: "document.reindex", resource: doc.id, requestId: req.id });
  res.status(202).json({ jobId: job.id });
}));
r.get("/ingestion-jobs", g(ALL), validate(pageQ, "query"), wrap(async (req, res) => {
  const { limit, offset, status } = req.query;
  const where: any = { tenantId: tid(req), ...(status ? { status } : {}) };
  const [items, total] = await Promise.all([prisma.ingestionJob.findMany({ where, take: limit, skip: offset, orderBy: { createdAt: "desc" }, include: { document: { select: { filename: true } } } }), prisma.ingestionJob.count({ where })]);
  res.json({ items, total, limit, offset });
}));
r.post("/ingestion-jobs/:id/retry", g(BUILD), wrap(async (req, res) => { // controlled failed-job recovery
  const old = await prisma.ingestionJob.findFirst({ where: { id: uuidParam(req.params.id), tenantId: tid(req), status: "FAILED" } });
  if (!old) throw new HttpError(404, "not_found", "No failed job with that id");
  const job = await prisma.ingestionJob.create({ data: { tenantId: tid(req), documentId: old.documentId } }).catch((e) => { if (e.code === "P2002" || e.code === "P2010") throw new HttpError(409, "job_active", "An ingestion job is already active"); throw e; });
  await enqueueIngestion(job.id);
  await audit({ tenantId: tid(req), actorId: uid(req), action: "ingestion.retry", resource: old.id, requestId: req.id });
  res.status(202).json({ jobId: job.id });
}));
r.post("/knowledge/search", g(ALL, "knowledge:read"), validate(z.object({ query: z.string().min(1).max(500), k: z.number().int().min(1).max(10).default(4) })), wrap(async (req, res) => {
  // tenant id comes ONLY from the credential; the vector store additionally filters by it
  const out = await aiPost<any>("/v1/search", { tenant_id: tid(req), query: req.body.query, k: req.body.k, provider: EMBED_PROVIDER() }, 60_000, { tenantId: tid(req) }).catch(() => { throw new HttpError(502, "search_unavailable", "Search unavailable"); });
  if (out.status !== 200) throw new HttpError(502, "search_unavailable", "Search unavailable");
  res.json(out.body);
}));

// ======== Executions ========
const execIn = z.object({ agentId: z.string().uuid(), input: z.string().min(1).max(4000), tokenBudget: z.number().int().min(50).max(20000).default(2000), timeoutSeconds: z.number().int().min(5).max(600).default(120) });
r.post("/executions", g(RUN), validate(execIn), wrap(async (req, res) => {
  const b = req.body as z.infer<typeof execIn>;
  const agent = await prisma.agent.findFirst({ where: { id: b.agentId, tenantId: tid(req), archived: false } });
  if (!agent) throw new HttpError(404, "not_found", "Agent not found");
  if (!workflowSchema.safeParse(agent.workflow).success) throw new HttpError(409, "invalid_workflow", "Agent has no valid workflow");
  const idem = req.header("idempotency-key");
  if (idem && !/^[\w-]{8,100}$/.test(idem)) throw new HttpError(400, "bad_idempotency_key", "Invalid Idempotency-Key");
  const { execution, created } = await createExecution({ tenantId: tid(req), agentId: agent.id, input: b.input, createdBy: uid(req), tokenBudget: b.tokenBudget, timeoutSeconds: b.timeoutSeconds, idempotencyKey: idem ?? undefined });
  if (created) {
    await enqueueExecution(execution.id);
    await audit({ tenantId: tid(req), actorId: uid(req), action: "execution.create", resource: execution.id, requestId: req.id });
  }
  res.status(created ? 202 : 200).json({ id: execution.id, status: execution.status, replayed: !created });
}));
r.get("/executions", g(ALL, "executions:read"), validate(pageQ, "query"), wrap(async (req, res) => {
  const { limit, offset, status, agentId } = req.query;
  const where: any = { tenantId: tid(req), ...(status ? { status } : {}), ...(agentId ? { agentId } : {}) };
  const [items, total] = await Promise.all([prisma.execution.findMany({ where, take: limit, skip: offset, orderBy: { createdAt: "desc" }, select: { id: true, agentId: true, status: true, input: true, stepCount: true, tokensUsed: true, tokenBudget: true, error: true, createdAt: true, finishedAt: true, agent: { select: { name: true } } } }), prisma.execution.count({ where })]);
  res.json({ items, total, limit, offset });
}));
r.get("/executions/:id", g(ALL, "executions:read"), wrap(async (req, res) => {
  const e = await prisma.execution.findFirst({ where: { id: uuidParam(req.params.id), tenantId: tid(req) }, include: { approvalEvents: { orderBy: { createdAt: "asc" } }, toolActions: { select: { stepIdx: true, toolName: true, status: true, output: true } } } });
  if (!e) throw new HttpError(404, "not_found", "Execution not found");
  const { lockedUntil, leaseOwner, ...safe } = e;
  res.json({ ...safe, costMicros: e.costMicros.toString() });
}));
r.post("/executions/:id/cancel", g(RUN), wrap(async (req, res) => {
  const id = uuidParam(req.params.id);
  const e = await prisma.execution.findFirst({ where: { id, tenantId: tid(req) } });
  if (!e) throw new HttpError(404, "not_found", "Execution not found");
  if (isTerminal(e.status)) throw new HttpError(409, "already_finished", "Execution already finished");
  // try each legal source state; the conditional update makes this race-safe against the worker
  let ok = false;
  for (const from of ["QUEUED", "RUNNING", "WAITING_APPROVAL"] as const) { if (!ok) ok = await transition(id, from, "CANCELLED", { finishedAt: new Date(), error: "cancelled" }); }
  if (!ok) throw new HttpError(409, "already_finished", "Execution already finished");
  await audit({ tenantId: tid(req), actorId: uid(req), action: "execution.cancel", resource: id, requestId: req.id });
  res.json({ status: "CANCELLED" });
}));

// ======== Approvals ========
r.get("/approvals", g(["ORG_OWNER", "WORKFLOW_OPERATOR", "AUDITOR"]), wrap(async (req, res) => {
  const items = await prisma.execution.findMany({ where: { tenantId: tid(req), status: "WAITING_APPROVAL" }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, input: true, createdBy: true, createdAt: true, agent: { select: { name: true } }, approvalEvents: { where: { decision: "REQUESTED" }, orderBy: { createdAt: "desc" }, take: 1, select: { reason: true, stepIdx: true } } } });
  res.json({ items });
}));
r.post("/approvals/:id/decision", g(OPS), validate(z.object({ decision: z.enum(["APPROVED", "REJECTED"]), reason: z.string().max(300).optional() })), wrap(async (req, res) => {
  const id = uuidParam(req.params.id);
  const { decision, reason } = req.body as { decision: "APPROVED" | "REJECTED"; reason?: string };
  const out = await prisma.$transaction(async (tx) => {
    const e = await tx.execution.findFirst({ where: { id, tenantId: tid(req) } });
    if (!e) throw new HttpError(404, "not_found", "Execution not found");
    if (e.createdBy && e.createdBy === uid(req)) throw new HttpError(403, "self_approval", "Requesters cannot approve their own execution");
    const reqEv = await tx.approvalEvent.findFirst({ where: { executionId: id, decision: "REQUESTED" }, orderBy: { createdAt: "desc" } });
    const next = decision === "APPROVED" ? "QUEUED" : "CANCELLED";
    const moved = await tx.execution.updateMany({ where: { id, tenantId: tid(req), status: "WAITING_APPROVAL" }, data: { status: next, lockedUntil: null, ...(decision === "REJECTED" ? { finishedAt: new Date(), error: "approval_rejected" } : {}) } });
    if (moved.count !== 1 || !reqEv) throw new HttpError(409, "not_pending", "Execution is not awaiting approval"); // double decisions / bypass attempts end here
    await tx.approvalEvent.create({ data: { tenantId: tid(req), executionId: id, decision, actorId: uid(req), reason, stepIdx: reqEv.stepIdx, snapshotHash: reqEv.snapshotHash, snapshot: (reqEv.snapshot ?? undefined) as any } });
    return next;
  });
  if (out === "QUEUED") await enqueueExecution(id);
  await audit({ tenantId: tid(req), actorId: uid(req), action: `approval.${decision.toLowerCase()}`, resource: id, requestId: req.id });
  res.json({ status: out });
}));

// ======== Usage, limits, subscription (billing is SIMULATED) ========
const PLANS = { FREE: { maxTokensPerDay: 20000, maxExecutionsPerDay: 20, usd: 0 }, PRO: { maxTokensPerDay: 200000, maxExecutionsPerDay: 500, usd: 29 }, ENTERPRISE: { maxTokensPerDay: 1000000, maxExecutionsPerDay: 5000, usd: 299 } } as const;
r.get("/usage", g(ALL, "executions:read"), validate(z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }), "query"), wrap(async (req, res) => {
  const days = req.query.days as number;
  const since = new Date(Date.now() - days * 864e5);
  const [daily, totals, limit, sub] = await Promise.all([
    prisma.$queryRaw<any[]>`SELECT to_char(date_trunc('day',"createdAt"),'YYYY-MM-DD') AS day, SUM("promptTokens"+"completionTokens")::int AS tokens, SUM("costMicros")::bigint AS cost FROM "TokenUsage" WHERE "tenantId"=${tid(req)} AND "createdAt">=${since} GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<any[]>`SELECT COUNT(*)::int AS executions, COUNT(*) FILTER (WHERE status='FAILED')::int AS failed FROM "Execution" WHERE "tenantId"=${tid(req)} AND "createdAt">=${since}`,
    prisma.usageLimit.findUnique({ where: { tenantId: tid(req) } }),
    prisma.subscription.findUnique({ where: { tenantId: tid(req) } }),
  ]);
  res.json({ days, daily: daily.map((d) => ({ day: d.day, tokens: d.tokens, costMicros: String(d.cost) })), totals: totals[0], limits: limit && { ...limit, maxCostMicrosPerMonth: limit.maxCostMicrosPerMonth.toString() }, subscription: sub, simulated: true, rateMicrosPerToken: RATE_MICROS_PER_TOKEN });
}));
r.put("/usage/limits", g(OWNER), validate(z.object({ maxExecutionsPerDay: z.number().int().min(0).max(100000), maxTokensPerDay: z.number().int().min(0).max(10_000_000), maxCostMicrosPerMonth: z.number().int().min(0).max(1e12) })), wrap(async (req, res) => {
  const b = req.body;
  await prisma.usageLimit.upsert({ where: { tenantId: tid(req) }, update: { ...b, maxCostMicrosPerMonth: BigInt(b.maxCostMicrosPerMonth) }, create: { tenantId: tid(req), ...b, maxCostMicrosPerMonth: BigInt(b.maxCostMicrosPerMonth) } });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "usage.limits_update", requestId: req.id, meta: b });
  res.json({ ok: true });
}));
r.get("/subscription", g(ALL), wrap(async (req, res) => { res.json({ subscription: await prisma.subscription.findUnique({ where: { tenantId: tid(req) } }), plans: PLANS, simulated: true }); }));
r.post("/subscription/change", g(OWNER), validate(z.object({ plan: z.enum(["FREE", "PRO", "ENTERPRISE"]) })), wrap(async (req, res) => {
  const p = PLANS[req.body.plan as keyof typeof PLANS];
  await prisma.$transaction(async (tx) => {
    await tx.subscription.upsert({ where: { tenantId: tid(req) }, update: { plan: req.body.plan, renewsAt: new Date(Date.now() + 30 * 864e5) }, create: { tenantId: tid(req), plan: req.body.plan } });
    await tx.usageLimit.upsert({ where: { tenantId: tid(req) }, update: { maxTokensPerDay: p.maxTokensPerDay, maxExecutionsPerDay: p.maxExecutionsPerDay }, create: { tenantId: tid(req), maxTokensPerDay: p.maxTokensPerDay, maxExecutionsPerDay: p.maxExecutionsPerDay } });
  });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "subscription.change", requestId: req.id, meta: { plan: req.body.plan } });
  res.json({ plan: req.body.plan, simulated: true, note: "No payment is taken; this is a simulation." });
}));

// ======== Provider configuration (secret references must belong to the tenant) ========
const pcIn = z.object({ provider: z.enum(["ollama", "mock"]), model: z.string().min(1).max(100), secretId: z.string().uuid().optional() });
r.get("/provider-configs", g(ALL), wrap(async (req, res) => { res.json({ items: await prisma.providerConfig.findMany({ where: { tenantId: tid(req) } }) }); }));
r.post("/provider-configs", g(OWNER), validate(pcIn), wrap(async (req, res) => {
  const b = req.body as z.infer<typeof pcIn>;
  if (b.secretId && !(await prisma.secret.findFirst({ where: { id: b.secretId, tenantId: tid(req) } }))) throw new HttpError(404, "not_found", "Secret not found");
  const pc = await prisma.providerConfig.create({ data: { tenantId: tid(req), ...b } }).catch((e) => { if (e.code === "P2002") throw new HttpError(409, "conflict", "Provider config exists"); throw e; });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "provider.configure", resource: pc.id, requestId: req.id });
  res.status(201).json(pc);
}));

// ======== Platform admin: anomaly detection and containment ========
/** Platform-admin exception: the ONLY way to reach the cross-tenant (BYPASSRLS) role. Requires PLATFORM_ADMIN and writes an `admin.exception` audit row first. */
const platformOnly = async (req: any, action?: string) => {
  if (req.principal.role !== "PLATFORM_ADMIN") throw new HttpError(403, "forbidden", "Insufficient permissions");
  await audit({ tenantId: req.principal.tenantId, actorId: req.principal.userId, action: "admin.exception", resource: action ?? req.path, requestId: req.id, meta: { method: req.method } });
};
// Platform administration deliberately spans tenants, so it uses the owner-role client (bypasses RLS); every action is audited.
r.get("/admin/anomalies", g([]), wrap(async (req, res) => {
  await platformOnly(req);
  const threshold = Number(req.query.threshold ?? 5000);
  const rows = await system.$queryRaw<any[]>`SELECT t.id, t.slug, t.suspended, COALESCE(SUM(u."promptTokens"+u."completionTokens"),0)::int AS tokens_last_hour, COUNT(DISTINCT u."executionId")::int AS executions FROM "Tenant" t LEFT JOIN "TokenUsage" u ON u."tenantId"=t.id AND u."createdAt" > now() - interval '1 hour' GROUP BY t.id ORDER BY 4 DESC`;
  res.json({ threshold, items: rows.map((x) => ({ ...x, anomalous: x.tokens_last_hour > threshold })) });
}));
for (const action of ["suspend", "resume"] as const) {
  r.post(`/admin/tenants/:id/${action}`, g([]), wrap(async (req, res) => {
    await platformOnly(req);
    const id = uuidParam(req.params.id);
    const t = await system.tenant.update({ where: { id }, data: { suspended: action === "suspend" } }).catch(() => { throw new HttpError(404, "not_found", "Tenant not found"); });
    let cancelled = 0;
    if (action === "suspend") cancelled = (await system.execution.updateMany({ where: { tenantId: id, status: { in: ["QUEUED", "RUNNING", "WAITING_APPROVAL"] } }, data: { status: "CANCELLED", error: "tenant_suspended", finishedAt: new Date() } })).count;
    await audit({ tenantId: id, actorId: uid(req), action: `tenant.${action}`, requestId: req.id, meta: { cancelled } });
    res.json({ slug: t.slug, suspended: t.suspended, cancelledExecutions: cancelled });
  }));
}
r.get("/admin/failed-jobs", g([]), wrap(async (req, res) => { await platformOnly(req); res.json({ items: await system.failedJob.findMany({ orderBy: { createdAt: "desc" }, take: 50 }) }); }));
r.post("/admin/secrets/rotate", g([]), wrap(async (req, res) => { await platformOnly(req); const out = await rotateSecrets(); await audit({ tenantId: tid(req), actorId: uid(req), action: "secrets.rotate", requestId: req.id, meta: out }); res.json(out); }));
const tenantIn = z.object({ slug: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/), name: z.string().min(1).max(100), ownerEmail: z.string().email().max(254), ownerPassword: z.string().min(12).max(200) });
r.post("/admin/tenants", g([]), validate(tenantIn), wrap(async (req, res) => {
  await platformOnly(req);
  const b = req.body as z.infer<typeof tenantIn>;
  const out = await system.$transaction(async (tx) => {
    const t = await tx.tenant.create({ data: { slug: b.slug, name: b.name } });
    await tx.user.create({ data: { tenantId: t.id, email: b.ownerEmail.toLowerCase(), role: "ORG_OWNER", passwordHash: await bcrypt.hash(b.ownerPassword, 10) } });
    await tx.usageLimit.create({ data: { tenantId: t.id } });
    await tx.subscription.create({ data: { tenantId: t.id, plan: "FREE" } });
    return t;
  }).catch((e) => { if (e.code === "P2002") throw new HttpError(409, "conflict", "Tenant slug already exists"); throw e; });
  await audit({ tenantId: out.id, actorId: uid(req), action: "tenant.create", requestId: req.id });
  res.status(201).json({ id: out.id, slug: out.slug, name: out.name });
}));
r.patch("/tenant", g(OWNER), validate(z.object({ name: z.string().min(1).max(100) })), wrap(async (req, res) => {
  await prisma.tenant.update({ where: { id: tid(req) }, data: { name: req.body.name } });
  await audit({ tenantId: tid(req), actorId: uid(req), action: "tenant.rename", requestId: req.id, meta: { name: req.body.name } });
  res.json({ ok: true });
}));

export const _unused = crypto;
