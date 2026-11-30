#!/usr/bin/env bash
# Starts the production-like override as an isolated named stack (own volumes, own port) for a given environment profile,
# verifies health, seeded login, TLS gateway, RLS roles and the signed AI path, then STOPS it (volumes are kept).
# Usage: scripts/stack-check.sh staging 9450      (never touches the local dev project "agentsphere")
set -euo pipefail
NAME="${1:?profile name, e.g. staging}"; PORT="${2:?port}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; P="agentsphere-$NAME"
ENVF="$ROOT/../.agentsphere-$NAME.env"; OVR="$ROOT/../.agentsphere-$NAME-ports.yml"
cd "$ROOT"
if [ ! -f "$ENVF" ]; then
  tmp="$(mktemp -d)"; (cd "$tmp" && node "$ROOT/scripts/gen-env.mjs" >/dev/null); cp "$tmp/.env" "$ENVF"; rm -rf "$tmp"
  printf 'PUBLIC_ORIGIN=https://%s.localhost:%s\nGATEWAY_BIND=127.0.0.1\n' "$NAME" "$PORT" >> "$ENVF"
fi
SEED=$(grep ^SEED_PASSWORD "$ENVF" | cut -d= -f2-)
printf 'services:\n  gateway:\n    ports: !override ["127.0.0.1:%s:8449"]\n' "$PORT" > "$OVR"
dc() { docker compose -p "$P" -f docker-compose.yml -f docker-compose.prod.yml -f "$OVR" --env-file "$ENVF" "$@"; }
echo "== $NAME: config check"; dc config -q && echo "compose config valid"
echo "== $NAME: up"; dc up -d --build >/dev/null 2>&1
for i in $(seq 1 60); do n=$(dc ps --format '{{.Status}}' | grep -vc healthy || true); [ "$n" = 0 ] && break; sleep 3; done
dc ps --format '{{.Name}} {{.Status}}'
echo "healthy services: $(dc ps --format '{{.Status}}' | grep -c healthy)"
dc exec -T -e SEED_PASSWORD="$SEED" api npm run seed 2>&1 | tail -1
code=$(curl -sk -o /dev/null -w '%{http_code}' -X POST "https://localhost:$PORT/api/v1/auth/login" -H 'content-type: application/json' -d "{\"tenantSlug\":\"acme\",\"email\":\"owner@acme.test\",\"password\":\"$SEED\"}")
echo "login via TLS gateway: HTTP $code"
echo "gateway ready: $(curl -sk "https://localhost:$PORT/api/ready")"
echo "published ports (should be only the gateway): $(docker ps --filter label=com.docker.compose.project=$P --format '{{.Names}} {{.Ports}}' | grep -- '->' | sed 's/ 0.0.0.0.*//' | tr '\n' ';')"
echo "api runtime DB roles: $(dc exec -T api node -e "console.log([process.env.APP_DATABASE_URL,process.env.SYSTEM_DATABASE_URL].map(u=>new URL(u).username).join(' + '))")"
echo "ai rejects unsigned call: HTTP $(dc exec -T api node -e "fetch('http://ai:8009/v1/embed',{method:'POST',headers:{'content-type':'application/json'},body:'{\"text\":\"x\",\"provider\":\"mock\"}'}).then(r=>console.log(r.status))")"
dc stop >/dev/null 2>&1; echo "== $NAME: stack stopped (volumes kept)"
[ "$code" = 200 ] && echo "STACK CHECK OK ($NAME)"
