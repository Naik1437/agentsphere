# Architecture (foundation)

```mermaid
flowchart LR
  B[Browser] -->|HTTPS 8449| N[Nginx gateway]
  N --> W[Next.js web :3009]
  N -->|/api| A[Express API :4009]
  W -.->|fetch| A
  A --> P[(PostgreSQL)]
  A --> R[(Redis)]
  WK[BullMQ worker] --> R
  WK --> P
  A -->|x-service-token| F[FastAPI gateway :8009]
  F --> Q[(Qdrant)]
  F -->|host.docker.internal:11434| O[Ollama on host]
  F -.->|fallback / explicit| M[mock provider]
```
Networks: `private` (internal, no egress) holds Postgres/Redis/Qdrant/API/worker/AI; `edge` holds web, gateway and the published API/AI. The AI service sits on both only to reach host Ollama. Published ports bind 127.0.0.1.

## Data ownership
PostgreSQL (owned by the Express API via Prisma) is the only system of record. FastAPI is stateless except Qdrant vectors it will own (derived data, keyed by tenant). Redis holds rate-limit counters, job queues, worker heartbeat — no authoritative data.

## ER overview
```mermaid
erDiagram
  Tenant ||--o{ User : has
  Tenant ||--o{ Agent : owns
  Agent ||--o{ PromptVersion : versions
  Agent ||--o{ AgentTool : permits
  Tool ||--o{ AgentTool : in
  Tenant ||--o{ KnowledgeSource : owns
  KnowledgeSource ||--o{ Document : has
  Document ||--o{ Chunk : splits
  Agent ||--o{ Execution : runs
  Execution ||--o{ TokenUsage : meters
  Execution ||--o{ ApprovalEvent : gates
  Tenant ||--o{ AuditLog : records
  Tenant ||--o{ Secret : stores
  Tenant ||--o{ ApiKey : issues
  User ||--o{ RefreshToken : holds
  Tenant ||--|| UsageLimit : limits
  Tenant ||--|| Subscription : simulated
```
Every tenant-owned table carries `tenantId`; every query in the API filters by the credential's tenant. Not-found (404) is returned for other tenants' ids. DB-level: CHECK constraints, one active prompt version per agent (partial unique index), append-only audit trigger.

## Decisions / trade-offs
- **Prisma** over raw SQL/Knex: typed models and migrations; raw SQL is appended for constraints Prisma cannot express. App-level tenant scoping rather than Postgres RLS (RLS is a candidate hardening step; not done).
- **bcryptjs** (pure JS) avoids native build issues in Docker; slower than argon2.
- **Refresh tokens** opaque + hashed, rotation with reuse detection; **access JWT** HS256 short-lived.
- **Rate limiter** is a small Redis fixed-window counter (fails open and logs if Redis is down) — burstier than sliding window.
- **Provider gateway in FastAPI**; Ollama is real, `mock` is deterministic and always labeled `mock: true`; automatic fallback is flagged `fallback_from`.
- The Express↔FastAPI hop uses a shared service token over the private network.

## Known foundation limitations
No metrics endpoint; no streaming; no OpenAPI/Postman; web UI is login + status only; Qdrant unused; worker is a skeleton (BullMQ wiring, failed-job table); no backup/restore evidence; no Playwright/RTL tests; dev TLS cert self-signed.
