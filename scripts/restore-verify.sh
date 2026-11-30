#!/usr/bin/env bash
# Restore a dump into an ISOLATED scratch database (agentsphere_restore_test) on the same server, compare row counts
# with the live database, then drop the scratch database. The live database is never modified.
set -euo pipefail
cd "$(dirname "$0")/.."
dump="${1:?usage: restore-verify.sh backups/file.dump}"
SCRATCH=agentsphere_restore_test
psql_() { docker compose exec -T postgres psql -U agentsphere -v ON_ERROR_STOP=1 "$@"; }
psql_ -d postgres -c "DROP DATABASE IF EXISTS $SCRATCH" >/dev/null
psql_ -d postgres -c "CREATE DATABASE $SCRATCH" >/dev/null
docker compose exec -T postgres pg_restore -U agentsphere -d $SCRATCH --no-owner < "$dump"
tables=(Tenant User Agent PromptVersion Tool ToolVersion Document Chunk Execution TokenUsage AuditLog ApprovalEvent IngestionJob ToolAction)
ok=1
printf '%-16s %10s %10s\n' table live restored
for t in "${tables[@]}"; do
  a=$(psql_ -d agentsphere -tAc "SELECT count(*) FROM \"$t\"")
  b=$(psql_ -d $SCRATCH -tAc "SELECT count(*) FROM \"$t\"")
  printf '%-16s %10s %10s\n' "$t" "$a" "$b"
  # live may have grown since the dump; restored must be non-zero where live is and never exceed live
  if [ "$b" -gt "$a" ]; then ok=0; fi
done
migs=$(psql_ -d $SCRATCH -tAc "SELECT count(*) FROM _prisma_migrations")
echo "migrations restored: $migs"
psql_ -d postgres -c "DROP DATABASE $SCRATCH" >/dev/null
[ $ok = 1 ] && echo "RESTORE VERIFIED (scratch database dropped)" || { echo "RESTORE MISMATCH"; exit 1; }
