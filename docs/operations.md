# Operations runbook (local / production-like)

> Everything here was exercised on the local Docker host unless marked **not executed**. No public deployment exists (see `deployment-feasibility.md`).

## Environments
| | file | notes |
|---|---|---|
| local | `.env` (from `node scripts/gen-env.mjs`) + `docker-compose.yml` | ports bound to 127.0.0.1; seeded synthetic data |
| staging-like | `.env.staging.example` → `.env.staging` + `-f docker-compose.prod.yml` | config validated with `docker compose config`; **not executed** (no staging host) |
| production-like | `.env.production.example` + `-f docker-compose.prod.yml` | only the HTTPS gateway publishes a port; read-only root filesystems, `cap_drop: ALL`, json-file log rotation; **config validated, containers not run with this override** |

## Monitoring
`GET /metrics` on API and AI service (Prometheus text). Optional Prometheus: `docker compose -f docker-compose.yml -f docker-compose.monitoring.yml up -d prometheus` (verified: both targets `up`, 5 alert rules loaded — `evidence/phase2/prometheus-targets.txt`). No Alertmanager/notification channel is configured, so alerts are visible only in the Prometheus UI. Health: `/health`, `/ready` (API, AI), worker readiness = heartbeat key refreshed only while Postgres and Redis are reachable (Docker healthcheck).

## Backup / restore (executed)
```bash
./scripts/backup.sh                       # pg_dump -Fc into ./backups (git-ignored)
./scripts/restore-verify.sh backups/X.dump  # restores into scratch DB agentsphere_restore_test, compares row counts, drops it
```
Result: `evidence/phase2/restore-verify.txt` (14 tables matched, 3 migrations restored). The live database and Docker volumes are never modified. Qdrant vectors are derived data: after a restore run `POST /v1/documents/:id/reindex` (chunks live in Postgres; vectors are rebuilt idempotently). Redis holds only counters/queues. **Not done:** scheduled backups, off-site copies, point-in-time recovery, Qdrant snapshot restore.

## Rollback
1. `git checkout <previous-tag>` (tags carry `releases/<version>.json` manifests: commit, lockfile/migration/dataset hashes).
2. `docker compose up -d --build api worker ai web`.
3. Migrations are forward-only. A rollback that must undo a migration needs a new compensating migration or a restore from backup (taken before every release). **Rollback was not rehearsed end to end.**

## Operational cost controls (₹0 posture)
- All inference is local Ollama; no paid API is configured or contacted.
- Per-tenant limits (executions/day, tokens/day, simulated monthly spend) enforced by atomic reservation; per-run token budget, step bound, deadline.
- Platform-admin anomaly feed + tenant suspend as emergency brake; Prometheus alert rule for token spikes.
- Docker memory/CPU limits on every container (total < 3.5 GB).
- CI uses free GitHub-hosted runners; four short jobs per push.

## Secrets
`.env*` git-ignored; `.env.*.example` placeholders only; tenant secrets AES-256-GCM encrypted at rest (key from `ENCRYPTION_KEY`; **no key rotation procedure yet**). Service-to-service auth uses a shared `AI_SERVICE_TOKEN`.

## Incident handling
`docs/incidents/README.md` (5 simulated incidents with RCAs).
