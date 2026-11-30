import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

// Synthetic data only. Password comes from SEED_PASSWORD (generated locally, never committed).
const prisma = new PrismaClient();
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
      where: { tenantId_name: { tenantId: t.id, name: `${slug}-support-agent` } }, update: {},
      create: { tenantId: t.id, name: `${slug}-support-agent`, description: `Synthetic support agent for ${name}` },
    });
    await prisma.promptVersion.upsert({
      where: { agentId_version: { agentId: agent.id, version: 1 } }, update: {},
      create: { tenantId: t.id, agentId: agent.id, version: 1, active: true, content: `You are the ${name} assistant. Answer briefly.` },
    });
    const tool = await prisma.tool.upsert({
      where: { tenantId_name: { tenantId: t.id, name: "lookup_order" } }, update: {},
      create: { tenantId: t.id, name: "lookup_order", description: "Synthetic order lookup", schemaJson: { type: "object", properties: { orderId: { type: "string" } }, required: ["orderId"] } },
    });
    await prisma.agentTool.upsert({ where: { agentId_toolId: { agentId: agent.id, toolId: tool.id } }, update: {}, create: { tenantId: t.id, agentId: agent.id, toolId: tool.id } });
    const ks = await prisma.knowledgeSource.upsert({ where: { tenantId_name: { tenantId: t.id, name: "handbook" } }, update: {}, create: { tenantId: t.id, name: "handbook" } });
    await prisma.document.upsert({
      where: { tenantId_sourceId_contentHash: { tenantId: t.id, sourceId: ks.id, contentHash: `seed-${slug}` } }, update: {},
      create: { tenantId: t.id, sourceId: ks.id, filename: `${slug}-handbook.txt`, mimeType: "text/plain", sizeBytes: 120, contentHash: `seed-${slug}`, status: "INDEXED" },
    });
  }
  console.log("seed complete");
}
main().finally(() => prisma.$disconnect());
