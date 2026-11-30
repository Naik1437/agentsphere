-- AlterTable
ALTER TABLE "Secret" ADD COLUMN     "keyId" TEXT NOT NULL DEFAULT 'legacy';

-- CreateTable
CREATE TABLE "ToolSchemaProposal" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "schemaJson" JSONB NOT NULL,
    "proposedBy" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolSchemaProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ToolSchemaProposal_tenantId_status_idx" ON "ToolSchemaProposal"("tenantId", "status");

-- AddForeignKey
ALTER TABLE "ToolSchemaProposal" ADD CONSTRAINT "ToolSchemaProposal_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolSchemaProposal" ADD CONSTRAINT "ToolSchemaProposal_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "Tool"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ===== Row-level security =====
-- Non-superuser application role (password is set at start-up from the environment, never stored here).
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'agentsphere_app') THEN
    CREATE ROLE agentsphere_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO agentsphere_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO agentsphere_app;
REVOKE ALL ON "_prisma_migrations" FROM agentsphere_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO agentsphere_app;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['User','RefreshToken','ApiKey','Secret','ProviderConfig','Agent','PromptVersion','Tool','AgentTool','KnowledgeSource','Document','Chunk','Execution','TokenUsage','ApprovalEvent','UsageLimit','Subscription','AuditLog','FailedJob','ToolVersion','IngestionJob','ToolAction','ToolSchemaProposal'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING ("tenantId" = current_setting(''app.tenant_id'', true)) WITH CHECK ("tenantId" = current_setting(''app.tenant_id'', true))', t);
  END LOOP;
END $$;
ALTER TABLE "Tenant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Tenant" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Tenant" USING ("id" = current_setting('app.tenant_id', true)) WITH CHECK ("id" = current_setting('app.tenant_id', true));
