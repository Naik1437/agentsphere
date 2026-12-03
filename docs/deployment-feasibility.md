# Deployment feasibility (₹0 constraint) — hosted demo verified; full production acceptance unresolved

> **Current status (4 December 2026):** [the HTTPS assessment demo](https://agentsphere-iota.vercel.app/) is live. The historical feasibility assessments below predate Vercel Services deployment and the dedicated Neon, Valkey and Qdrant resources; their “not deployed” conclusions are superseded for the demo only. Always-on production, real hosted Ollama, off-host backup/restore and monitoring remain unverified.

The brief requires a persistent, HTTPS-fronted deployment with PostgreSQL, Redis, Qdrant, a worker and a Python service, plus backups and monitoring.

| Option | Verdict |
|---|---|
| Vercel / similar serverless | Can host the Next.js UI only. Cannot run Redis, Qdrant, BullMQ workers, Postgres or long-lived Express/FastAPI. **Not** a substitute for the full stack; not used. |
| Free-tier PaaS / VM (various) | Free tiers change and often require a card or sleep idle services; not verified here. No account was created and no billing details supplied. |
| Local machine + tunnel | Possible for demonstration (Docker Compose here: 16 GB RAM host, containers use ~200 MB total, Ollama on GPU). A free tunnel would expose a laptop-hosted URL and gives a non-persistent URL; not set up. |
| Oracle/other always-free VM | Potentially suitable but needs account/card verification, which is outside the strict ₹0 / no-payment-details rule. Unverified. |

**Status:** BLOCKED for the live URL, public DNS/HTTPS evidence and hosted backups. Local HTTPS with a self-signed certificate at https://localhost:8449 is demonstrated only. Ollama cannot run on a typical free VM (no GPU), so a hosted deployment would use the mock provider unless a human supplies an approved alternative.

GitHub Actions on a private repo: free quota applies (2,000 min/month for personal accounts); the CI here runs four short jobs per push.

## Phase 2 update (still UNRESOLVED)
No new hosting was activated. Prepared and verified locally: production-like compose override (config validated), monitoring (Prometheus verified locally), backup/restore verification on an isolated scratch database, release manifests. **Remaining blockers for a public deployment:** (1) a free always-on host able to run Postgres+Redis+Qdrant+worker+FastAPI+Next+Nginx without a card  -  none verified; (2) a domain + trusted TLS certificate (free options exist, e.g. Let's Encrypt, but need a host and a domain); (3) Ollama needs a GPU/large-RAM host  -  a free VM would run the mock provider only; (4) off-host backups; (5) GitHub Pro for branch protection / environment reviewers on a private repo (or public visibility). Local HTTPS with a self-signed certificate, mock fallback and the local Docker stack must **not** be presented as a production deployment.

## Message 4 assessment (time-boxed web check, 2026-11-30; secondary sources, verify against official pages)
Requirement: full persistent stack (Postgres, Redis, Qdrant, worker, FastAPI, Next.js, Nginx) at no cost, no payment details, always on.
| Option | Finding |
|---|---|
| Render free | Free web services sleep after idle and have an ephemeral filesystem; free Postgres is time-limited. Not always-on/persistent. |
| Fly.io | Sources say no real free tier any more (card required / trial only). |
| Koyeb | Sources conflict; free compute appears removed. Treated as paid. |
| SnapDeploy (one vendor claim) | "4 containers, 512 MB, 0.25 vCPU, no card" - unverified, and far below the stack's need (Qdrant + Postgres + Redis + 4 app services). |
| Oracle Always Free | Not confirmed in this search; historically needs card verification, which violates the no-payment-details rule. Not attempted. |
| Vercel | UI only; cannot host the stateful services. Not a substitute. |
| Home/laptop + free tunnel | Technically possible (e.g. a free Cloudflare tunnel) but it would expose a personal machine, is not persistent, and would be a demo, not a production deployment. Not done. |
**Conclusion:** no verified zero-cost, no-card, persistent host for the full stack. Nothing was deployed; there is no deployment URL. Ollama would additionally need a GPU/large-RAM host, so any hosted variant would run the mock provider.
Sources: https://render.com/articles/platforms-with-a-real-free-tier-for-developers-in-2026 , https://flaviocopes.com/hosting-free-tiers/ , https://dev.to/snapdeploy/free-backend-hosting-7-platforms-that-wont-kill-your-api-2026-1i1g

## Message 4 assessment (time-boxed web check, 2026-11-30; secondary sources, verify against official pages)
Requirement: full persistent stack (Postgres, Redis, Qdrant, worker, FastAPI, Next.js, Nginx) at no cost, no payment details, always on.
| Option | Finding |
|---|---|
| Render free | Free web services sleep after idle and have an ephemeral filesystem; free Postgres is time-limited. Not always-on/persistent. |
| Fly.io | Sources say no real free tier any more (card required / trial only). |
| Koyeb | Sources conflict; free compute appears removed. Treated as paid. |
| SnapDeploy (one vendor claim) | "4 containers, 512 MB, 0.25 vCPU, no card" - unverified, and far below the stack's need (Qdrant + Postgres + Redis + 4 app services). |
| Oracle Always Free | Not confirmed in this search; historically needs card verification, which violates the no-payment-details rule. Not attempted. |
| Vercel | UI only; cannot host the stateful services. Not a substitute. |
| Home/laptop + free tunnel | Technically possible (e.g. a free Cloudflare tunnel) but it would expose a personal machine, is not persistent, and would be a demo, not a production deployment. Not done. |
**Conclusion:** no verified zero-cost, no-card, persistent host for the full stack. Nothing was deployed; there is no deployment URL. Ollama would additionally need a GPU/large-RAM host, so any hosted variant would run the mock provider.
Sources: https://render.com/articles/platforms-with-a-real-free-tier-for-developers-in-2026 , https://flaviocopes.com/hosting-free-tiers/ , https://dev.to/snapdeploy/free-backend-hosting-7-platforms-that-wont-kill-your-api-2026-1i1g

## Vercel hosting preparation (2026-12-04)

The repository now includes a Vercel Services (beta) deployment definition for the actual Next.js frontend, Express API and private FastAPI service. The frontend uses same-origin API paths. The local Docker Compose configuration is unchanged. A ready Vercel build or reachable login page alone is **not** evidence of a working production stack.

The following remain required before this can be considered a complete deployment:

- An isolated PostgreSQL project and a verified migration, with separate application and system roles as specified by the existing RLS design. Configure `DATABASE_URL`, `APP_DATABASE_URL`, `SYSTEM_DATABASE_URL`, `APP_DB_PASSWORD` and `SYSTEM_DB_PASSWORD` securely.
- An isolated, TLS-capable Redis instance (`REDIS_URL`) suitable for BullMQ; validate its command limits before enabling a continuously polling worker. The worker is deliberately not activated in this initial Vercel configuration.
- An authenticated Qdrant endpoint (`QDRANT_URL`, `QDRANT_API_KEY`). Local unauthenticated Qdrant remains supported.
- Deployment-generated, server-only `AI_SERVICE_TOKEN`, `INTERNAL_SIGNING_KEY`, `JWT_ACCESS_SECRET`, `ENCRYPTION_KEY` and an appropriate `CORS_ORIGIN`. Vercel supplies `AI_SERVICE_URL` through the private service binding; do not hardcode it.
- A supported inference provider; mock inference is not real-model production evidence. Verify migrations, login, tenant isolation, RAG, queue processing, backups, monitoring and HTTPS on the hosted environment before claiming completion.

Do not place credentials in source control. Do not share databases or queues with other assessment projects. This configuration does not activate paid resources or change the existing manual release workflow.

## Free-tier hosted demonstration update

The production Vercel project now uses a dedicated Neon database with the two existing RLS roles, a dedicated ACL-restricted Valkey account, and a free Qdrant Cloud cluster. PostgreSQL and Redis readiness, all seven migrations, and authenticated synthetic owner sign-in were verified on December 4, 2026. The hosted Docker entrypoint does not rotate database-role passwords on concurrent cold starts. The private Python service uses Vercel's injected PORT. Hosted queue processing is explicitly on demand: when an authenticated request enqueues work it drains a small BullMQ batch using the same tenant-scoped processors; local Compose retains the continuous worker. A permanent daemon cannot fit a full month in the Hobby quota (minimum 1 GiB, 420 GB-hours/month). This is a free assessment demonstration, not an always-on production worker or a verified hosted real Ollama deployment. Mock inference/embedding must be labelled. Live queue processing and retrieval were verified after PRs #5 and #6 fixed the private HMAC service routing and strict-mode Qdrant filter indexes: the Acme synthetic handbook was INDEXED, its ingestion job SUCCEEDED, and a tenant-scoped retrieve-and-generate workflow SUCCEEDED using mock-deterministic. Both owner and AI-builder logins worked; comprehensive hosted cross-tenant adversarial testing, backups and monitoring remain necessary. No cloud credentials belong in the README.

Authenticated owners, builders and operators may also request a bounded queue batch through `POST /v1/worker/drain` on the hosted build. Interrupted or delayed work may require another request; the continuous recovery sweeper is only part of Compose. The hosted sample agents use the clearly labeled `mock-deterministic` model configuration.
