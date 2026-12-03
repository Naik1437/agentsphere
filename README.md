# AgentSphere

Multi-tenant AI agent, knowledge and workflow automation platform: tenants configure agents, versioned prompts and tool schemas, knowledge sources (TXT/PDF/DOCX), model providers, usage limits and human approval, with execution traces and simulated billing.
Educational, **synthetic data only**, with a local Docker + Ollama evaluation stack. Local application and remote CI verification are established. A free hosted assessment demo has verified the frontend, API, PostgreSQL, Redis, private AI gateway, Qdrant document retrieval, on-demand queue processing and authenticated synthetic-user login; full persistent production-stack acceptance remains incomplete (see [Limitations](#limitations-and-honest-status)).

## Evaluator verification — 3 December 2026

- **Verified baseline:** [GitHub Actions run 46582604829](https://github.com/Naik1437/agentsphere/actions/runs/46582604829) passed on commit `e307340`.
- **Current checks:** [GitHub Actions](https://github.com/Naik1437/agentsphere/actions).
- All six CI jobs passed: security, API, web, AI, Docker build and browser E2E. CI uses the deterministic mock provider for its gateway/browser cases; documented real Ollama retrieval and execution tests ran locally.
- Repository is public; `main` has the six required status checks, as recorded in [governance](docs/governance.md). No independent GitHub review or production release approval is claimed.
- [CI run 47189448621](https://github.com/Naik1437/agentsphere/actions/runs/47189448621) passed all six jobs for the final hosted-vector fix ([PR #6](https://github.com/Naik1437/agentsphere/pull/6)). The verified local Compose setup remains the reproducible real-Ollama evaluation path.

## Live assessment demo — 4 December 2026

- [Live AgentSphere](https://agentsphere-iota.vercel.app/) · [API readiness](https://agentsphere-iota.vercel.app/ready) · [GitHub Actions](https://github.com/Naik1437/agentsphere/actions).
- Production Vercel deployment from `main` commit `af3dcc2`: successful build, seven database migrations, PostgreSQL and Redis `ok`, authenticated synthetic owner and AI-builder logins, and private HMAC-authenticated AI gateway. Qdrant Cloud uses strict-mode payload indexes for all filtered fields. Hosted synthetic demo credentials are provided privately, not committed here.
- **Live smoke test:** Acme synthetic handbook became `INDEXED` (one chunk); its ingestion job became `SUCCEEDED`. An agent execution retrieved the refund-policy excerpt from Qdrant and successfully invoked the explicitly labeled `mock-deterministic` provider, showing a `SUCCEEDED` execution trace. The on-demand BullMQ worker processed both jobs. The earlier failed test is retained as history; the corrected workflow succeeded.
- Hosted mock inference/embedding and an on-demand worker are intentionally distinct from real Ollama and the continuous Compose worker. Full hosted real-model inference, continuous recovery, remote backup/restore, monitoring and comprehensive tenant-isolation/production acceptance are not claimed. No real customer data or paid resources are used.

## Stack
Next.js 15 (App Router, React 19, TypeScript, Tailwind, TanStack Query, Zod) · Express 4 + Prisma 6 + PostgreSQL 16 (RLS) · FastAPI + Pydantic + HTTPX + pytest · Redis 7 + BullMQ worker · Qdrant · Nginx (HTTPS) · Ollama on the host (`qwen2.5:1.5b`, `nomic-embed-text`) with a deterministic mock provider.

## Architecture
```mermaid
flowchart LR
  B[Browser] -->|HTTPS 8449| N[Nginx]
  N --> W[Next.js :3009]
  N -->|/api| A[Express API :4009]
  A -->|app role, RLS| P[(PostgreSQL)]
  A --> R[(Redis)]
  WK[BullMQ worker] -->|app role, RLS per job tenant| P
  WK --> R
  A -->|HMAC-signed, tenant-bound| F[FastAPI gateway :8009]
  WK -->|HMAC-signed, tenant-bound| F
  F --> Q[(Qdrant: one collection per tenant)]
  F -->|host.docker.internal:11434| O[Ollama]
  F -.-> M[mock provider]
  A -->|signed| S[sandbox refund receiver in the API, durable in Postgres]
  A -->|allowlisted, SSRF-guarded| X[api.frankfurter.dev: real external API]
```
More: [`docs/architecture.md`](docs/architecture.md) (data ownership, ER, trade-offs), [`docs/security-status.md`](docs/security-status.md), [`docs/governance.md`](docs/governance.md), [`docs/operations.md`](docs/operations.md), [`docs/incidents/README.md`](docs/incidents/README.md).

## Prerequisites
Docker Desktop (Compose v2.24+), Node 22, Python 3.11 (only for local pytest), [Ollama](https://ollama.com) on the host, Git. About 4 GB free RAM for the containers plus the models.

## Install and run
```bash
# 1. Models (one-time, local, free)
ollama pull qwen2.5:1.5b
ollama pull nomic-embed-text
ollama list                                      # both must be listed; Ollama listens on 127.0.0.1:11434 (do not expose it)

# 2. Configuration (random secrets, git-ignored) and a local TLS certificate
node scripts/gen-env.mjs
docker run --rm -v "$PWD/infra/certs:/certs" alpine/openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /certs/dev.key -out /certs/dev.crt -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
# (Git Bash on Windows: prefix with MSYS_NO_PATHCONV=1 and use "$(pwd -W)/infra/certs")

# 3. Start everything (project name: agentsphere). The API container runs `prisma migrate deploy` and creates the DB roles.
docker compose up -d --build
docker compose ps                                # 8 services, all "healthy"

# 4. Synthetic data (idempotent). Ingestion of the seeded handbooks happens in the worker via real Ollama embeddings.
docker compose exec api npm run seed
```
| Service | URL |
|---|---|
| Web UI | http://localhost:3009 (or https://localhost:8449, self-signed) |
| API / Swagger UI / OpenAPI | http://localhost:4009 · `/docs` · `/openapi.json` · `/health` · `/ready` · `/metrics` |
| FastAPI gateway | http://localhost:8009 (`/v1/*` requires an HMAC-signed internal request) |
PostgreSQL, Redis and Qdrant publish no ports.

### Synthetic accounts
Password for every account = `SEED_PASSWORD` in your `.env`.
| Tenant slug | Email | Role |
|---|---|---|
| `acme`, `globex` | `owner@<slug>.test` | ORG_OWNER |
| | `builder@<slug>.test` | AI_BUILDER |
| | `operator@<slug>.test` | WORKFLOW_OPERATOR |
| | `auditor@<slug>.test` | AUDITOR |
| `platform` | `admin@platform.test` | PLATFORM_ADMIN |

## Tests
```bash
# API: unit, engine, RLS, composite FKs, approvals, quotas, SSRF, governance, contract (queues off; fixtures use the owner role)
docker compose exec -e QUEUE_DISABLED=1 -e RATE_LIMIT_PER_MIN=100000 api sh -c 'SYSTEM_DATABASE_URL=$DATABASE_URL npx vitest run'
# API: LIVE (real Ollama + Qdrant + worker + external API + incidents)
docker compose exec -e LIVE=1 -e RATE_LIMIT_PER_MIN=100000 api sh -c 'SYSTEM_DATABASE_URL=$DATABASE_URL npx vitest run test/live.test.ts test/incidents.test.ts test/audit6.test.ts'
docker compose exec ai python -m pytest -q        # gateway, signing, extraction, versioned reindex (needs Qdrant)
(cd apps/web && npx vitest run)                    # React Testing Library
(cd apps/web && SEED_PASSWORD=<from .env> npx playwright test)   # browser tests, all five roles (stack must be up; login is rate limited to 10/min/IP, so run spec files separately if needed)
(cd apps/api && npx tsx evals/run.ts && INTERNAL_SIGNING_KEY=<from .env> npx tsx evals/run.ts --gateway mock)   # prompt/output regression
npx --yes newman run docs/api/agentsphere.newman.postman_collection.json --env-var baseUrl=http://localhost:4009 --env-var tenantSlug=acme --env-var email=owner@acme.test --env-var password=<SEED_PASSWORD>
```
Why `SYSTEM_DATABASE_URL=$DATABASE_URL` for tests: the API runs with two least-privilege roles (`agentsphere_app` with RLS, `agentsphere_system` restricted BYPASSRLS). Test fixtures need to create arbitrary rows, so they connect as the owner; the restricted role itself is tested through `RESTRICTED_SYSTEM_DATABASE_URL`.

## API documentation
`docs/api/openapi.json` (65 operations, response schemas, SSE frames) is served at `/docs`; `docs/api/agentsphere.postman_collection.json` (all routes) and `agentsphere.newman.postman_collection.json` (executable, 27 assertions). `npm`-free regeneration: `node scripts/gen-api-docs.mjs && node scripts/gen-newman.mjs`. Tests: the spec equals the registered routes (drift test) and real responses validate against the schemas (contract test).

## Evaluator quick path (10 minutes)
1. Start the stack as above; log in as `owner@acme.test`.
2. **Knowledge**: upload a `.txt` or `.pdf`; watch it become INDEXED (real Ollama embeddings, per-tenant Qdrant). Search it.
3. **Agents**: open `acme-support-agent`, run "What is the refund policy?" → trace shows retrieval hits and a real `qwen2.5:1.5b` answer with provider token counts.
4. **Approvals**: as builder create an agent whose workflow calls `issue_refund`; as operator approve in **Approvals**; change the tool afterwards and see the approval invalidated.
5. **Providers**: add a provider configuration (model + optional encrypted key), attach it to an agent, run a test prompt.
6. **Tenant isolation**: log in to `globex`, search for an Acme document → nothing. Evidence: `evidence/`.
7. Incidents: `docs/incidents/README.md`; matrix status: `docs/requirements-status.md`.

## Configuration
`.env` (generated; see `.env.example`): `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `AI_SERVICE_TOKEN` (Alertmanager webhook), `INTERNAL_SIGNING_KEY` (API/worker→AI HMAC; `INTERNAL_SIGNING_KEY_PREVIOUS` for rotation), `JWT_ACCESS_SECRET` (+`_PREVIOUS`), `ENCRYPTION_KEY` (+`_PREVIOUS`), `APP_DB_PASSWORD`, `SYSTEM_DB_PASSWORD`, `SEED_PASSWORD`, `OLLAMA_URL`. Production-like override: `docker-compose.prod.yml` (+ `.env.production.example`). Monitoring (Prometheus + Alertmanager): `docker compose -f docker-compose.yml -f docker-compose.monitoring.yml up -d prometheus alertmanager` after `node scripts/prep-alertmanager.mjs`.

## Troubleshooting
| Symptom | Fix |
|---|---|
| `host.docker.internal` unreachable / provider health shows Ollama `down` | Start Ollama; check `curl localhost:11434/api/tags`. Mock provider still works. |
| Gateway container restarting | TLS files missing in `infra/certs` (git-ignored): run step 2. |
| API unhealthy right after rebuild | Wait for migrations (`docker compose logs api`); the entrypoint sets the DB role passwords. |
| `429 Too many requests` on login | Login is limited to 10/min/IP; wait a minute. |
| Documents stay UPLOADED/PROCESSING | Worker needs Ollama embeddings; check `docker compose logs worker`. Failed ones can be retried in Knowledge. |
| Alert never delivered | Alertmanager storage is ephemeral by design; recreate it: `docker compose ... rm -sfv alertmanager && up -d alertmanager`. |
| Second stack uses the first stack's secrets / API URL | Variables exported in your shell override `.env` during compose interpolation. Run from a fresh shell or `env -u SEED_PASSWORD -u NEXT_PUBLIC_API_URL ... docker compose ...`. For a parallel stack set `WEB_PORT`, `API_PORT`, `AI_PORT`, `GATEWAY_PORT`, `NEXT_PUBLIC_API_URL`, `CORS_ORIGIN` in that clone's `.env` and use `docker compose -p <name>`. |
| Playwright login 429 | Run spec files separately or wait a minute. |

## Limitations and honest status
- **Full persistent public-stack deployment remains unverified.** The free public demo has separately verified login, database readiness, private AI authentication, Qdrant indexing/retrieval and on-demand worker processing with the labeled mock provider. It does not prove full persistent production acceptance, always-on queue recovery, hosted Ollama, off-host backups or monitoring. The local Compose setup uses a self-signed certificate; the hosted demo uses Vercel HTTPS. See [`docs/deployment-feasibility.md`](docs/deployment-feasibility.md).
- Mocks/sandboxes are labelled: provider `mock`; the order-lookup and refund sandboxes (no money moves); the **real** external integration is the public Frankfurter exchange-rate API.
- Exactly-once external effects are **not** claimed: the engine persists intent, sends a stable idempotency key and relies on the receiver (the sandbox receiver is durable in PostgreSQL; third parties may not be).
- The repository is now public and has required status checks; the older private-repository notes in final-evidence are historical. Independent review, deployment environment approval and complete remote-stack acceptance remain unverified.
- Final evidence, human-action checklist and remaining limitations: [`docs/final-evidence.md`](docs/final-evidence.md).
- Requirement-level status: [`docs/requirements-status.md`](docs/requirements-status.md). No marks are claimed.
