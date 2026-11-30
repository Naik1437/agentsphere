#!/usr/bin/env bash
# Logical backup of the agentsphere database (custom format) into ./backups (git-ignored). Does not touch volumes.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
f="backups/agentsphere-$(date +%Y%m%d-%H%M%S).dump"
docker compose exec -T postgres pg_dump -U agentsphere -d agentsphere -Fc > "$f"
echo "$f $(wc -c < "$f") bytes sha256=$(sha256sum "$f" | cut -d' ' -f1)"
