# Operations runbook (local / production-like)

> Everything here was exercised on the local Docker host unless marked **not executed**. No public deployment exists (see `deployment-feasibility.md`).

## Environments
| | file | notes |
|---|---|---|
| local | `.env` (from `node scripts/gen-env.mjs`) + `docker-compose.yml` | ports bound to 127.0.0.1; seeded synthetic data |
| staging-like | `.env.staging.example` → `.env.staging` + `-f docker-compose.prod.yml` | **Executed** locally as an isolated stack by `scripts/stack-check.sh staging 9450` (evidence `evidence/phase4/staging-check.txt`): config valid, 8 services healthy, TLS gateway login 200, only the gateway publishes a port, runtime DB roles `agentsphere_app` + `agentsphere_system`, unsigned AI call rejected (401). It runs on this laptop, not on a staging host |
| production-like | `.env.production.example` + `-f docker-compose.prod.yml` | only the HTTPS gateway publishes a port; read-only root filesystems, `cap_drop: ALL`, json-file log rotation. **Executed** in an isolated project (`scripts/rollback-rehearsal.sh`): all 8 services healthy under the override; TLS certs are git-ignored and must be provisioned out of band (the first attempt crash-looped the gateway for that reason, `evidence/phase3/rollback-rehearsal-attempt1-gateway-certs-missing.txt`) |

## Monitoring
`GET /metrics` on API and AI service (Prometheus text). Optional Prometheus: `docker compose -f docker-compose.yml -f docker-compose.monitoring.yml up -d prometheus` (verified: both targets `up`, 5 alert rules loaded — `evidence/phase2/prometheus-targets.txt`). Alertmanager (compose monitoring profile) forwards alerts to the API webhook `/internal/alerts` (bearer service token, logged + counted in `api_alerts_received_total`); the Alertmanager→API leg was verified deterministically with a direct alert (message 3). **Open:** the fully automatic Prometheus→Alertmanager→API delivery of the `WatchdogTest` rule was observed once but could NOT be reproduced in four later attempts in message 4 (Alertmanager held the alert, assigned the `agentsphere-api` receiver, logged no error and made no request to the API; root cause not found in the time box; evidence `evidence/phase4/alert-path.txt`). Treat the automatic path as unverified. No pager/email receiver is configured. `WatchdogTest` is an always-firing test alert. Health: `/health`, `/ready` (API, AI), worker readiness = heartbeat key refreshed only while Postgres and Redis are reachable (Docker healthcheck).

## Backup / restore (executed)
```bash
./scripts/backup.sh                       # pg_dump -Fc into ./backups (git-ignored)
./scripts/restore-verify.sh backups/X.dump  # restores into scratch DB agentsphere_restore_test, compares row counts, drops it
```
Result: `evidence/phase2/restore-verify.txt` (14 tables matched, 3 migrations restored). The live database and Docker volumes are never modified. Qdrant vectors are derived data: after a restore run `POST /v1/documents/:id/reindex` (chunks live in Postgres; vectors are rebuilt idempotently). Redis holds only counters/queues. **Not done:** scheduled backups, off-site copies, point-in-time recovery, Qdrant snapshot restore.

## Rollback
1. `git checkout <previous-tag>` (tags carry `releases/<version>.json` manifests: commit, lockfile/migration/dataset hashes).
2. `docker compose up -d --build api worker ai web`.
3. Migrations are forward-only. A rollback that must undo a migration needs a new compensating migration or a restore from backup (taken before every release).
4. **Rehearsed** (`scripts/rollback-rehearsal.sh v0.2.0`, evidence `evidence/phase3/rollback-rehearsal.txt`): v0.2.0 deployed with the production override, backed up, upgraded to the current tree (4th migration, RLS enforced), then rolled back to the v0.2.0 code against the migrated database: login 200, data intact, pre-upgrade backup restored in a scratch database. Rollback works because migrations so far are additive and the old code connects as the owner role. A destructive migration would need a compensating plan.

## Operational cost controls (₹0 posture)
- All inference is local Ollama; no paid API is configured or contacted.
- Per-tenant limits (executions/day, tokens/day, simulated monthly spend) enforced by atomic reservation; per-run token budget, step bound, deadline.
- Platform-admin anomaly feed + tenant suspend as emergency brake; Prometheus alert rule for token spikes.
- Docker memory/CPU limits on every container (total < 3.5 GB).
- CI uses free GitHub-hosted runners; four short jobs per push.

## Secrets
JWT rotation: set the new `JWT_ACCESS_SECRET` and move the old value to `JWT_ACCESS_SECRET_PREVIOUS`; restart api; after the access-token TTL (15 min) remove the previous key. JWT rotation: set the new `JWT_ACCESS_SECRET` and move the old value to `JWT_ACCESS_SECRET_PREVIOUS`; restart api; after the access-token TTL (15 min) remove the previous key. Key rotation: set the new `ENCRYPTION_KEY` and keep the old one in `ENCRYPTION_KEY_PREVIOUS`, restart, call `POST /v1/admin/secrets/rotate`, then drop the previous key. `.env*` git-ignored; `.env.*.example` placeholders only; tenant secrets AES-256-GCM encrypted at rest (key from `ENCRYPTION_KEY`; **no key rotation procedure yet**). Service-to-service auth uses a shared `AI_SERVICE_TOKEN`.

## Internal signing-key rotation (API/worker -> AI)
1. Generate a new key; set `INTERNAL_SIGNING_KEY_PREVIOUS=<old>` and `INTERNAL_SIGNING_KEY=<new>` for **ai** first and restart it (it accepts both; the `x-internal-kid` header selects the key).
2. Set the same values for api and worker and restart them (they sign with the new key).
3. After in-flight work drains (nonce window is 2 minutes), remove `INTERNAL_SIGNING_KEY_PREVIOUS` everywhere. Tested: previous key accepted, then rejected once retired (`services/ai/tests/test_internal_auth.py`).

## Database roles
Passwords for `agentsphere_app` and `agentsphere_system` come from `APP_DB_PASSWORD` / `SYSTEM_DB_PASSWORD` and are applied by the API entrypoint (`setup-role`). Runtime never uses the owner role.

## Alertmanager
Storage is a tmpfs on purpose: a persisted notification log made Alertmanager silently skip delivery after a recreate (root cause of the earlier "not reproducible" delivery). Verified end to end: `evidence/phase4/alert-path-fixed.txt`.

## Incident handling
`docs/incidents/README.md` (5 simulated incidents with RCAs).
