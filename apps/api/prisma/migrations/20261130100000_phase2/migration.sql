-- CreateEnum
CREATE TYPE "PromptStatus" AS ENUM ('DRAFT', 'APPROVED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "suspended" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Agent" ADD COLUMN     "workflow" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "PromptVersion" ADD COLUMN     "approvedBy" TEXT,
ADD COLUMN     "status" "PromptStatus" NOT NULL DEFAULT 'DRAFT';

-- AlterTable
ALTER TABLE "Tool" ADD COLUMN     "config" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "chunkCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "errorMessage" TEXT,
ADD COLUMN     "indexVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "raw" BYTEA;

-- AlterTable
ALTER TABLE "Execution" ADD COLUMN     "costMicros" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "createdBy" TEXT,
ADD COLUMN     "cursor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "deadlineAt" TIMESTAMP(3),
ADD COLUMN     "error" TEXT,
ADD COLUMN     "lockedUntil" TIMESTAMP(3),
ADD COLUMN     "reservedTokens" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "timeoutSeconds" INTEGER NOT NULL DEFAULT 120,
ADD COLUMN     "tokenBudget" INTEGER NOT NULL DEFAULT 2000,
ADD COLUMN     "tokensUsed" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ApprovalEvent" ADD COLUMN     "stepIdx" INTEGER;

-- CreateTable
CREATE TABLE "ToolVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "schemaJson" JSONB NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestionJob" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IngestionJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolAction" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "executionId" TEXT NOT NULL,
    "stepIdx" INTEGER NOT NULL,
    "toolId" TEXT,
    "toolName" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "output" JSONB,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ToolVersion_tenantId_idx" ON "ToolVersion"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ToolVersion_toolId_version_key" ON "ToolVersion"("toolId", "version");

-- CreateIndex
CREATE INDEX "IngestionJob_tenantId_status_idx" ON "IngestionJob"("tenantId", "status");

-- CreateIndex
CREATE INDEX "IngestionJob_documentId_idx" ON "IngestionJob"("documentId");

-- CreateIndex
CREATE UNIQUE INDEX "ToolAction_executionId_stepIdx_key" ON "ToolAction"("executionId", "stepIdx");

-- AddForeignKey
ALTER TABLE "ToolVersion" ADD CONSTRAINT "ToolVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolVersion" ADD CONSTRAINT "ToolVersion_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "Tool"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionJob" ADD CONSTRAINT "IngestionJob_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestionJob" ADD CONSTRAINT "IngestionJob_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolAction" ADD CONSTRAINT "ToolAction_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolAction" ADD CONSTRAINT "ToolAction_executionId_fkey" FOREIGN KEY ("executionId") REFERENCES "Execution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolAction" ADD CONSTRAINT "ToolAction_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "Tool"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Governance / integrity constraints
CREATE UNIQUE INDEX "IngestionJob_one_active_per_doc" ON "IngestionJob"("documentId") WHERE "status" IN ('QUEUED','RUNNING');
ALTER TABLE "Execution" ADD CONSTRAINT "Execution_budget_positive" CHECK ("tokenBudget" > 0 AND "reservedTokens" >= 0 AND "tokensUsed" >= 0);
CREATE INDEX "Execution_status_lock_idx" ON "Execution"("status", "lockedUntil");

-- Prompt versions are immutable except activation/approval metadata
CREATE OR REPLACE FUNCTION prompt_version_immutable() RETURNS trigger AS $$
BEGIN
  IF NEW."content" <> OLD."content" OR NEW."version" <> OLD."version" OR NEW."agentId" <> OLD."agentId" OR NEW."tenantId" <> OLD."tenantId" THEN
    RAISE EXCEPTION 'PromptVersion content is immutable';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER prompt_version_no_edit BEFORE UPDATE ON "PromptVersion" FOR EACH ROW EXECUTE FUNCTION prompt_version_immutable();

CREATE OR REPLACE FUNCTION tool_version_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'ToolVersion is immutable'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER tool_version_no_update BEFORE UPDATE ON "ToolVersion" FOR EACH ROW EXECUTE FUNCTION tool_version_immutable();
