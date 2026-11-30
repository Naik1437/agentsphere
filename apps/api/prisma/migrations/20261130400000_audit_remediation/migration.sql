-- AlterTable
ALTER TABLE "TokenUsage" ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'provider';

-- AlterTable
ALTER TABLE "ApprovalEvent" ADD COLUMN     "consumedAt" TIMESTAMP(3),
ADD COLUMN     "snapshot" JSONB,
ADD COLUMN     "snapshotHash" TEXT;

-- AlterTable
ALTER TABLE "ToolAction" ADD COLUMN     "idempotencyKey" TEXT;

-- CreateTable
CREATE TABLE "InferenceReservation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tokens" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InferenceReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SandboxRefund" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "refundId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SandboxRefund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InferenceReservation_tenantId_status_idx" ON "InferenceReservation"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SandboxRefund_tenantId_idempotencyKey_key" ON "SandboxRefund"("tenantId", "idempotencyKey");


-- ===== tenant-consistent composite foreign keys (a child row can only reference a parent of the SAME tenant) =====
ALTER TABLE "User" ADD CONSTRAINT "User_id_tenant_key" UNIQUE ("id", "tenantId");
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_id_tenant_key" UNIQUE ("id", "tenantId");
ALTER TABLE "Tool" ADD CONSTRAINT "Tool_id_tenant_key" UNIQUE ("id", "tenantId");
ALTER TABLE "KnowledgeSource" ADD CONSTRAINT "KnowledgeSource_id_tenant_key" UNIQUE ("id", "tenantId");
ALTER TABLE "Document" ADD CONSTRAINT "Document_id_tenant_key" UNIQUE ("id", "tenantId");
ALTER TABLE "Execution" ADD CONSTRAINT "Execution_id_tenant_key" UNIQUE ("id", "tenantId");
ALTER TABLE "Secret" ADD CONSTRAINT "Secret_id_tenant_key" UNIQUE ("id", "tenantId");
ALTER TABLE "ProviderConfig" ADD CONSTRAINT "ProviderConfig_id_tenant_key" UNIQUE ("id", "tenantId");

ALTER TABLE "PromptVersion" ADD CONSTRAINT "PromptVersion_agent_tenant_fk" FOREIGN KEY ("agentId", "tenantId") REFERENCES "Agent"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "AgentTool" ADD CONSTRAINT "AgentTool_agent_tenant_fk" FOREIGN KEY ("agentId", "tenantId") REFERENCES "Agent"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "AgentTool" ADD CONSTRAINT "AgentTool_tool_tenant_fk" FOREIGN KEY ("toolId", "tenantId") REFERENCES "Tool"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "Document" ADD CONSTRAINT "Document_source_tenant_fk" FOREIGN KEY ("sourceId", "tenantId") REFERENCES "KnowledgeSource"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "Chunk" ADD CONSTRAINT "Chunk_document_tenant_fk" FOREIGN KEY ("documentId", "tenantId") REFERENCES "Document"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "Execution" ADD CONSTRAINT "Execution_agent_tenant_fk" FOREIGN KEY ("agentId", "tenantId") REFERENCES "Agent"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "TokenUsage" ADD CONSTRAINT "TokenUsage_execution_tenant_fk" FOREIGN KEY ("executionId", "tenantId") REFERENCES "Execution"("id", "tenantId");
ALTER TABLE "ApprovalEvent" ADD CONSTRAINT "ApprovalEvent_execution_tenant_fk" FOREIGN KEY ("executionId", "tenantId") REFERENCES "Execution"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "ToolVersion" ADD CONSTRAINT "ToolVersion_tool_tenant_fk" FOREIGN KEY ("toolId", "tenantId") REFERENCES "Tool"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "IngestionJob" ADD CONSTRAINT "IngestionJob_document_tenant_fk" FOREIGN KEY ("documentId", "tenantId") REFERENCES "Document"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "ToolAction" ADD CONSTRAINT "ToolAction_execution_tenant_fk" FOREIGN KEY ("executionId", "tenantId") REFERENCES "Execution"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "ToolAction" ADD CONSTRAINT "ToolAction_tool_tenant_fk" FOREIGN KEY ("toolId", "tenantId") REFERENCES "Tool"("id", "tenantId");
ALTER TABLE "ToolSchemaProposal" ADD CONSTRAINT "ToolSchemaProposal_tool_tenant_fk" FOREIGN KEY ("toolId", "tenantId") REFERENCES "Tool"("id", "tenantId") ON DELETE CASCADE;
ALTER TABLE "ProviderConfig" ADD CONSTRAINT "ProviderConfig_secret_tenant_fk" FOREIGN KEY ("secretId", "tenantId") REFERENCES "Secret"("id", "tenantId");
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_providerConfig_tenant_fk" FOREIGN KEY ("providerConfigId", "tenantId") REFERENCES "ProviderConfig"("id", "tenantId");
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_user_tenant_fk" FOREIGN KEY ("userId", "tenantId") REFERENCES "User"("id", "tenantId") ON DELETE CASCADE;

-- ===== RLS + grants for the new tables =====
ALTER TABLE "InferenceReservation" ENABLE ROW LEVEL SECURITY; ALTER TABLE "InferenceReservation" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "InferenceReservation" USING ("tenantId" = current_setting('app.tenant_id', true)) WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
ALTER TABLE "SandboxRefund" ENABLE ROW LEVEL SECURITY; ALTER TABLE "SandboxRefund" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "SandboxRefund" USING ("tenantId" = current_setting('app.tenant_id', true)) WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "InferenceReservation", "SandboxRefund" TO agentsphere_app;

-- ===== restrict the cross-tenant (BYPASSRLS) role to the minimum it needs =====
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM agentsphere_system;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM agentsphere_system;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO agentsphere_system;
REVOKE ALL ON "_prisma_migrations" FROM agentsphere_system;
-- pre-auth, admin, sweeper, rotation: write only where those paths need it; no DELETE anywhere; no writes to prompts, tools, documents, chunks, approvals, tool actions
GRANT INSERT, UPDATE ON "Tenant", "User", "RefreshToken", "ApiKey", "UsageLimit", "Subscription", "FailedJob", "Execution", "IngestionJob", "Secret", "SandboxRefund" TO agentsphere_system;
GRANT INSERT ON "AuditLog" TO agentsphere_system;
