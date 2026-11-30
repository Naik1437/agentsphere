# AgentSphere — foundation

Multi-tenant AI agent, knowledge and workflow platform (educational project, synthetic data only, ₹0 infrastructure).
**Status: foundation only.** Business modules (agent builder UI, orchestration, ingestion, approvals, billing simulation, …) are not implemented; see `docs/requirements-status.md`.

## Stack
Next.js 15 (App Router, React 19, TS, Tailwind 3, TanStack Query, Zod) · Express 4 + Prisma 6 + PostgreSQL 16 · FastAPI + Pydantic + HTTPX + pytest · Redis 7 + BullMQ worker · Qdrant · Nginx (HTTPS) · Ollama on the host (`qwen2.5:1.5b`, `nomic-embed-text`) with a deterministic mock provider.

## Ports (localhost only)
| Service | URL |
|---|---|
| Frontend | http://localhost:3009 |
| API | http://localhost:4009 (`/health`, `/ready`, `/v1/...`) |
| FastAPI | http://localhost:8009 (`/health`, `/ready`, `/v1/...` needs `x-service-token`) |
| HTTPS gateway | https://localhost:8449 (self-signed dev cert; `/` web, `/api/` API) |
PostgreSQL, Redis and Qdrant are on an internal Docker network and publish no ports.

## Prerequisites
Docker Desktop, Node 22, Python 3.11 (tests only), Ollama running on the host with the two models pulled.

## Run
```bash
node scripts/gen-env.mjs                      # creates .env with random secrets (git-ignored)
docker run --rm -v "$PWD/infra/certs:/certs" alpine/openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout /certs/dev.key -out /certs/dev.crt -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
docker compose up -d --build                  # project name: agentsphere; API container runs `prisma migrate deploy`
docker compose exec api npm run seed          # idempotent synthetic data: tenants acme + globex (+ platform)
```
Seed users: `{owner,builder,operator,auditor}@{acme,globex}.test` and `admin@platform.test` (tenant slug `platform`); password = `SEED_PASSWORD` in your `.env`.

## Test
```bash
docker compose exec api npx vitest run        # API: auth, RBAC, isolation, secrets, API keys, audit, constraints
docker compose exec ai python -m pytest -q    # gateway
(cd apps/web && npx vitest run)               # web
```
Ollama reachability from containers: `curl -H "x-service-token: $AI_SERVICE_TOKEN" localhost:8009/v1/providers/health`.

## Security notes
Access JWT (15 min) + opaque refresh tokens stored hashed, rotated on use, family revoked on reuse; bcrypt passwords; RBAC (`ORG_OWNER, AI_BUILDER, WORKFLOW_OPERATOR, AUDITOR, PLATFORM_ADMIN`); tenant id always taken from the credential; AES-256-GCM secret storage; API keys hashed with scopes; Redis rate limiting; Zod validation; append-only audit log (DB trigger).

## Honest limitations
See `docs/architecture.md` and `docs/deployment-feasibility.md`. Public hosting is **unresolved**; the gateway cert is self-signed; no metrics endpoint, Playwright, OpenAPI/Postman, backup/restore evidence yet; Qdrant is running but not yet used; the worker is a skeleton.
