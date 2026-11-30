# Architecture

> Current as of the audit-remediation commit. Diagrams and the trust model are maintained here and in the README.

```mermaid
flowchart LR
  B[Browser] -->|HTTPS 8449| N[Nginx gateway]
  N --> W[Next.js web :3009]
  N -->|/api| A[Express API :4009]
  A -->|role agentsphere_app + RLS (tenant per request)| P[(PostgreSQL)]
  WK[BullMQ worker] -->|role agentsphere_app + RLS (tenant per job)| P
  A --> R[(Redis)]
  WK --> R
  A -->|HMAC(method,path,ts,nonce,tenant,body)| F[FastAPI gateway :8009]
  WK -->|same| F
  F --> Q[(Qdrant, collection per tenant)]
  F -->|host.docker.internal:11434| O[Ollama on the host]
  F -.-> M[mock provider]
  A -->|signed, durable idempotency in Postgres| SR[/internal/sandbox/refunds/]
  A -->|allowlist + DNS + no redirects| X[api.frankfurter.dev]
  SW[sweeper in worker] -->|agentsphere_system: ids only| P
```

## Services and data ownership
PostgreSQL (owned by the API via Prisma) is the only system of record. FastAPI keeps vectors in Qdrant (derived data, rebuildable from `Chunk` rows by re-indexing) and no business state. Redis holds counters, queues and the worker heartbeat.

## Database roles (least privilege)
| Role | Used by | Rights |
|---|---|---|
| owner (superuser) | migrations, seed, start-up role setup only | everything |
| `agentsphere_app` (no BYPASSRLS) | API requests and worker jobs, always with `app.tenant_id` set | CRUD under RLS policies on every tenant table; no access to `_prisma_migrations`; no UPDATE/DELETE on `AuditLog` |
| `agentsphere_system` (BYPASSRLS, not superuser) | pre-auth lookups, recovery sweeper, cross-tenant audit writes, **audited** platform-admin exceptions | SELECT everywhere; INSERT/UPDATE only on Tenant, User, RefreshToken, ApiKey, UsageLimit, Subscription, FailedJob, Execution, IngestionJob, Secret, SandboxRefund; INSERT on AuditLog; no DELETE anywhere |
Every platform-admin call first writes an `admin.exception` audit row.

## Tenant consistency
`tenantId` is on every tenant-owned table; RLS filters rows; composite foreign keys `(parentId, tenantId)` make a child row of tenant A impossible to attach to a parent of tenant B even for the owner role (tested directly in SQL).

## Entity relationships (summary)
Tenant 1-n User, Agent, Tool, KnowledgeSource, Secret, ProviderConfig, Execution, AuditLog · Agent 1-n PromptVersion, Execution; Agent n-n Tool (AgentTool allowlist) · Tool 1-n ToolVersion, ToolSchemaProposal · KnowledgeSource 1-n Document 1-n Chunk, IngestionJob · Execution 1-n TokenUsage, ApprovalEvent (snapshot-bound), ToolAction (durable intent) · InferenceReservation (direct-inference quota holds) · SandboxRefund (receiver idempotency).

## Execution, spending and approvals
Executions reserve their whole token budget atomically at creation (UsageLimit row lock); direct `/providers/generate` and streaming calls reserve (prompt estimate + max output) before any provider call and settle afterwards, including interrupted streams. Each model/tool call gets an abort signal tied to the execution deadline and to cancellation. Sensitive tools require an approval bound to a hash of the exact action; any change invalidates it and it is single-use. Tool intent is persisted before the outbound call and replayed with the same idempotency key after a crash.

## Retrieval and re-indexing
Chunks are embedded first, written as a new version, and only then are older versions deleted (build-then-swap), so a failed re-index leaves the previous index searchable.

## Trade-offs
Prisma (typed models + SQL for constraints); application scoping plus RLS plus composite FKs (three layers); a shared HMAC secret for internal calls (simple, rotatable, but not per-service identity); app-level JWT rather than an IdP; mock provider for deterministic tests and as a labelled fallback.
