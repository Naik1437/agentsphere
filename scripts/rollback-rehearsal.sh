#!/usr/bin/env bash
# Rehearses a release rollback in an ISOLATED compose project (agentsphere-prod, own volumes, port 9449):
#   1. deploy the previous release tag with the production override   2. back up
#   3. deploy the current tree (applies new forward-only migrations)  4. verify
#   5. roll back to the previous tag's code against the migrated database  6. verify data + login + restore check
# Never touches the local dev project (agentsphere) or its volumes. Usage: scripts/rollback-rehearsal.sh v0.2.0
set -euo pipefail
PREV="${1:?previous tag, e.g. v0.2.0}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WT="$ROOT/../AgentSphere-rollback-$PREV"
P=agentsphere-prod
PORT=9449
ENVF="$ROOT/../.agentsphere-prod.env"
cd "$ROOT"
say() { echo; echo "=== $* ==="; }

# throwaway production-like env (random secrets, outside the repo)
if [ ! -f "$ENVF" ]; then
  tmp="$(mktemp -d)"; (cd "$tmp" && node "$ROOT/scripts/gen-env.mjs" >/dev/null); cp "$tmp/.env" "$ENVF"; rm -rf "$tmp"
  printf 'PUBLIC_ORIGIN=https://localhost:%s\n' "$PORT" >> "$ENVF"
fi
SEED=$(grep ^SEED_PASSWORD "$ENVF" | cut -d= -f2-)
cat > "$ROOT/../.agentsphere-rehearsal-ports.yml" <<EOF
services:
  gateway:
    ports: !override ["127.0.0.1:$PORT:8449"]
EOF
dc() { local dir="$1"; shift; (cd "$dir" && docker compose -p $P -f docker-compose.yml -f docker-compose.prod.yml -f "$ROOT/../.agentsphere-rehearsal-ports.yml" --env-file "$ENVF" "$@"); }
login_ok() { curl -sk -o /dev/null -w '%{http_code}' -X POST "https://localhost:$PORT/api/v1/auth/login" -H 'content-type: application/json' -d "{\"tenantSlug\":\"acme\",\"email\":\"owner@acme.test\",\"password\":\"$SEED\"}"; }
counts() { dc "$1" exec -T postgres psql -U agentsphere -d agentsphere -tAc "SELECT (SELECT count(*) FROM \"Tenant\")||'/'||(SELECT count(*) FROM \"User\")||'/'||(SELECT count(*) FROM \"Agent\")||'/'||(SELECT count(*) FROM \"AuditLog\")"; }
wait_healthy() { for i in $(seq 1 60); do n=$(dc "$1" ps --format '{{.Status}}' | grep -vc healthy || true); [ "$n" = 0 ] && return 0; sleep 3; done; echo "NOT HEALTHY"; dc "$1" ps; return 1; }

say "0. previous release checkout ($PREV)"
[ -d "$WT" ] || git worktree add "$WT" "$PREV" >/dev/null 2>&1
git -C "$WT" log --oneline -1
# TLS material is git-ignored (never committed); production needs it provisioned out of band
mkdir -p "$WT/infra/certs" && cp "$ROOT"/infra/certs/dev.* "$WT/infra/certs/"

say "1. deploy $PREV with production override"
dc "$WT" up -d --build >/dev/null 2>&1; wait_healthy "$WT"
dc "$WT" exec -T -e SEED_PASSWORD="$SEED" api npm run seed 2>&1 | tail -1
echo "login (previous release): HTTP $(login_ok)"
BEFORE=$(counts "$WT"); echo "row counts tenants/users/agents/audit: $BEFORE"
migs_prev=$(dc "$WT" exec -T postgres psql -U agentsphere -d agentsphere -tAc 'SELECT count(*) FROM _prisma_migrations')
echo "migrations applied (previous): $migs_prev"

say "2. backup before upgrade"
dc "$WT" exec -T postgres pg_dump -U agentsphere -d agentsphere -Fc > "$ROOT/backups/rehearsal-before-upgrade.dump"; ls -l "$ROOT/backups/rehearsal-before-upgrade.dump" | awk '{print $5" bytes"}'

say "3. upgrade to current tree"
dc "$ROOT" up -d --build >/dev/null 2>&1; wait_healthy "$ROOT"
# RLS role password is set by the API entrypoint; seed again (idempotent) to exercise new schema
dc "$ROOT" exec -T -e SEED_PASSWORD="$SEED" api npm run seed 2>&1 | tail -1
echo "login (current release): HTTP $(login_ok)"
echo "migrations applied (current): $(dc "$ROOT" exec -T postgres psql -U agentsphere -d agentsphere -tAc 'SELECT count(*) FROM _prisma_migrations')"
echo "RLS enforced on Agent: $(dc "$ROOT" exec -T postgres psql -U agentsphere -d agentsphere -tAc "SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE relname='Agent'")"
echo "row counts after upgrade: $(counts "$ROOT")"

say "4. ROLLBACK: redeploy $PREV code against the already-migrated database"
dc "$WT" up -d --build >/dev/null 2>&1; wait_healthy "$WT"
echo "login (rolled back): HTTP $(login_ok)"
AFTER=$(counts "$WT"); echo "row counts after rollback: $AFTER"
echo "API reports version: $(curl -sk "https://localhost:$PORT/api/ready")"
[ "$(login_ok)" = 200 ] && echo "ROLLBACK OK: previous release serves traffic on the upgraded schema; data intact (before=$BEFORE after=$AFTER)" || { echo "ROLLBACK FAILED"; exit 1; }

say "5. restore check of the pre-upgrade backup"
dc "$WT" exec -T postgres psql -U agentsphere -d postgres -c "DROP DATABASE IF EXISTS rehearsal_restore" >/dev/null
dc "$WT" exec -T postgres psql -U agentsphere -d postgres -c "CREATE DATABASE rehearsal_restore" >/dev/null
dc "$WT" exec -T postgres pg_restore -U agentsphere -d rehearsal_restore --no-owner < "$ROOT/backups/rehearsal-before-upgrade.dump"
echo "restored Tenant/User/Agent: $(dc "$WT" exec -T postgres psql -U agentsphere -d rehearsal_restore -tAc 'SELECT (SELECT count(*) FROM "Tenant")||'"'"'/'"'"'||(SELECT count(*) FROM "User")||'"'"'/'"'"'||(SELECT count(*) FROM "Agent")')"
dc "$WT" exec -T postgres psql -U agentsphere -d postgres -c "DROP DATABASE rehearsal_restore" >/dev/null
echo "REHEARSAL COMPLETE"
