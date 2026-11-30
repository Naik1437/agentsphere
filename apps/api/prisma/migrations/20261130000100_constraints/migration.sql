ALTER TABLE "PromptVersion" ADD CONSTRAINT "PromptVersion_version_positive" CHECK ("version" > 0);
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_maxSteps_range" CHECK ("maxSteps" BETWEEN 1 AND 50);
ALTER TABLE "TokenUsage" ADD CONSTRAINT "TokenUsage_nonneg" CHECK ("promptTokens" >= 0 AND "completionTokens" >= 0 AND "costMicros" >= 0);
ALTER TABLE "Execution" ADD CONSTRAINT "Execution_stepCount_nonneg" CHECK ("stepCount" >= 0);
ALTER TABLE "Document" ADD CONSTRAINT "Document_size_nonneg" CHECK ("sizeBytes" >= 0);
ALTER TABLE "UsageLimit" ADD CONSTRAINT "UsageLimit_nonneg" CHECK ("maxExecutionsPerDay" >= 0 AND "maxTokensPerDay" >= 0 AND "maxCostMicrosPerMonth" >= 0);
-- at most one active prompt version per agent
CREATE UNIQUE INDEX "PromptVersion_one_active_per_agent" ON "PromptVersion"("agentId") WHERE "active";
-- audit records are append-only
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'AuditLog is append-only'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();
