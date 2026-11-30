import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

// Synthetic data only. Password comes from SEED_PASSWORD (generated locally, never committed).
const prisma = new PrismaClient();
const LOOKUP_SCHEMA = { type: "object", properties: { orderId: { type: "string", pattern: "^[A-Za-z0-9-]{1,20}$" } }, required: ["orderId"] };
const LOOKUP_CFG = { kind: "http", method: "GET", urlTemplate: "http://ai:8009/v1/sandbox/orders/{orderId}", allowedHosts: ["ai"] };
// SANDBOX refund receiver with durable (PostgreSQL) idempotency, hosted by the API itself. Not a real payment provider.
const REFUND_CFG = { kind: "http", method: "POST", urlTemplate: "http://api:4009/internal/sandbox/refunds", allowedHosts: ["api"] };
// GENUINE external integration: public Frankfurter exchange-rate API (free, no key). Read-only GET with allowlisted host, SSRF guard, timeout and retries.
const FX_SCHEMA = { type: "object", properties: { base: { type: "string", pattern: "^[A-Z]{3}$" }, symbols: { type: "string", pattern: "^[A-Z]{3}$" } }, required: ["base", "symbols"] };
const FX_CFG = { kind: "http", method: "GET", urlTemplate: "https://api.frankfurter.dev/v1/latest?base={base}&symbols={symbols}", allowedHosts: ["api.frankfurter.dev"] };
const WORKFLOW = [{ type: "retrieve" }, { type: "generate", instruction: "Answer the user using the handbook excerpts. Be brief." }];
const pw = process.env.SEED_PASSWORD;
if (!pw || pw.length < 12) throw new Error("SEED_PASSWORD (>=12 chars) required");

const roles: [string, Role][] = [
  ["owner", "ORG_OWNER"], ["builder", "AI_BUILDER"], ["operator", "WORKFLOW_OPERATOR"], ["auditor", "AUDITOR"],
];

async function tenant(slug: string, name: string, isPlatform = false) {
  return prisma.tenant.upsert({ where: { slug }, update: {}, create: { slug, name, isPlatform } });
}

async function main() {
  const hash = await bcrypt.hash(pw!, 10);
  const platform = await tenant("platform", "AgentSphere Platform", true);
  await prisma.user.upsert({
    where: { tenantId_email: { tenantId: platform.id, email: "admin@platform.test" } }, update: {},
    create: { tenantId: platform.id, email: "admin@platform.test", passwordHash: hash, role: "PLATFORM_ADMIN" },
  });
  for (const [slug, name] of [["acme", "Acme Synthetic Corp"], ["globex", "Globex Synthetic Ltd"]] as const) {
    const t = await tenant(slug, name);
    for (const [u, role] of roles) {
      await prisma.user.upsert({
        where: { tenantId_email: { tenantId: t.id, email: `${u}@${slug}.test` } }, update: {},
        create: { tenantId: t.id, email: `${u}@${slug}.test`, passwordHash: hash, role },
      });
    }
    await prisma.usageLimit.upsert({ where: { tenantId: t.id }, update: {}, create: { tenantId: t.id } });
    await prisma.subscription.upsert({ where: { tenantId: t.id }, update: {}, create: { tenantId: t.id, plan: slug === "acme" ? "PRO" : "FREE" } });
    const agent = await prisma.agent.upsert({
      where: { tenantId_name: { tenantId: t.id, name: `${slug}-support-agent` } }, update: { workflow: WORKFLOW },
      create: { tenantId: t.id, name: `${slug}-support-agent`, description: `Synthetic support agent for ${name}`, workflow: WORKFLOW },
    });
    await prisma.promptVersion.upsert({
      where: { agentId_version: { agentId: agent.id, version: 1 } }, update: { status: "APPROVED", active: true },
      create: { tenantId: t.id, agentId: agent.id, version: 1, active: true, status: "APPROVED", content: `You are the ${name} assistant. Answer briefly.` },
    });
    const lookup = await prisma.tool.upsert({
      where: { tenantId_name: { tenantId: t.id, name: "lookup_order" } },
      update: { schemaJson: LOOKUP_SCHEMA, config: LOOKUP_CFG },
      create: { tenantId: t.id, name: "lookup_order", description: "Look up a synthetic order in the SANDBOX order service", schemaJson: LOOKUP_SCHEMA, config: LOOKUP_CFG },
    });
    const refund = await prisma.tool.upsert({
      where: { tenantId_name: { tenantId: t.id, name: "issue_refund" } },
      update: { schemaJson: LOOKUP_SCHEMA, config: REFUND_CFG, requiresApproval: true },
      create: { tenantId: t.id, name: "issue_refund", description: "Issue a SANDBOX refund (requires human approval)", schemaJson: LOOKUP_SCHEMA, config: REFUND_CFG, requiresApproval: true },
    });
    const fx = await prisma.tool.upsert({
      where: { tenantId_name: { tenantId: t.id, name: "exchange_rate" } },
      update: { schemaJson: FX_SCHEMA, config: FX_CFG },
      create: { tenantId: t.id, name: "exchange_rate", description: "Live exchange rate from the public Frankfurter API (EXTERNAL, real)", schemaJson: FX_SCHEMA, config: FX_CFG },
    });
    for (const tl of [lookup, refund, fx]) {
      await prisma.toolVersion.upsert({ where: { toolId_version: { toolId: tl.id, version: 1 } }, update: {}, create: { tenantId: t.id, toolId: tl.id, version: 1, schemaJson: tl.name === "exchange_rate" ? FX_SCHEMA : LOOKUP_SCHEMA } });
      await prisma.agentTool.upsert({ where: { agentId_toolId: { agentId: agent.id, toolId: tl.id } }, update: {}, create: { tenantId: t.id, agentId: agent.id, toolId: tl.id } });
    }
    const ks = await prisma.knowledgeSource.upsert({ where: { tenantId_name: { tenantId: t.id, name: "handbook" } }, update: {}, create: { tenantId: t.id, name: "handbook" } });
    const text = `${name} handbook. Refund policy: refunds are processed within five business days after approval. Shipping: standard delivery takes two to four days. Support hours: weekdays nine to five. Escalation: unresolved tickets go to the ${slug} operations team.`;
    const raw = Buffer.from(text);
    const doc = await prisma.document.upsert({
      where: { tenantId_sourceId_contentHash: { tenantId: t.id, sourceId: ks.id, contentHash: `seed-${slug}` } },
      update: { raw, sizeBytes: raw.length },
      create: { tenantId: t.id, sourceId: ks.id, filename: `${slug}-handbook.txt`, mimeType: "text/plain", sizeBytes: raw.length, contentHash: `seed-${slug}`, raw },
    });
    // real indexing happens in the worker (extract -> Ollama embeddings -> Qdrant); the sweeper picks up QUEUED jobs
    if (doc.indexVersion === 0 && !(await prisma.ingestionJob.findFirst({ where: { documentId: doc.id } }))) {
      await prisma.ingestionJob.create({ data: { tenantId: t.id, documentId: doc.id } });
      await prisma.document.update({ where: { id: doc.id }, data: { status: "UPLOADED" } });
    }
  }
  console.log("seed complete");
}
main().finally(() => prisma.$disconnect());
