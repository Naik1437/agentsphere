# Requirement status (foundation)

Generated from the private requirements matrix (not committed: it quotes confidential assessment text). IDs only. Statuses: PENDING, IMPLEMENTED, VERIFIED, BLOCKED. VERIFIED means a test or check was actually executed; evidence is under `evidence/foundation/`.

| Status | Count |
|---|---|
| BLOCKED | 4 |
| IMPLEMENTED | 21 |
| PENDING | 327 |
| VERIFIED | 41 |

## Non-PENDING requirements

| ID | Status | Evidence | Limitation |
|---|---|---|---|
| GLOBAL-002 | VERIFIED | evidence/foundation/api-tests.txt | Role guards verified; role-specific UI not built |
| GLOBAL-003 | VERIFIED | evidence/foundation/api-tests.txt | Role guards verified; role-specific UI not built |
| GLOBAL-004 | VERIFIED | evidence/foundation/api-tests.txt | Role guards verified; role-specific UI not built |
| GLOBAL-005 | VERIFIED | evidence/foundation/api-tests.txt | Role guards verified; role-specific UI not built |
| GLOBAL-006 | VERIFIED | evidence/foundation/api-tests.txt | Role guards verified; role-specific UI not built |
| GLOBAL-007 | IMPLEMENTED | evidence/foundation/api-tests.txt | Foundation only: platform admin list + seeded tenants; no tenant CRUD |
| GLOBAL-014 | IMPLEMENTED | evidence/foundation/ollama-connectivity.txt | Foundation: generate/embed/health; no streaming, retry-policy tests or usage limits yet |
| GLOBAL-026 | IMPLEMENTED | docs/architecture.md |  |
| GLOBAL-027 | IMPLEMENTED | docs/architecture.md |  |
| GLOBAL-028 | IMPLEMENTED | evidence/foundation/api-tests.txt | Covers foundation endpoints only |
| GLOBAL-029 | IMPLEMENTED | evidence/foundation/api-tests.txt | Only foundation transactions; concurrency doc pending |
| GLOBAL-030 | IMPLEMENTED | evidence/foundation/api-tests.txt | Pagination on agents/audit only; filtering pending |
| GLOBAL-031 | VERIFIED | evidence/foundation/secret-scan.txt |  |
| GLOBAL-033 | IMPLEMENTED | evidence/foundation/health-checks.txt | No metrics endpoint yet |
| GLOBAL-034 | IMPLEMENTED | docs/architecture.md |  |
| A03-001 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-002 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-003 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-004 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-005 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-006 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-007 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-008 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-009 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-010 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A04-001 | VERIFIED | evidence/foundation/api-tests.txt | Verified for agents/audit/api keys; not yet for knowledge retrieval |
| A04-002 | VERIFIED | evidence/foundation/api-tests.txt |  |
| A04-003 | VERIFIED | evidence/foundation/api-tests.txt |  |
| A06-001 | IMPLEMENTED | evidence/foundation/ollama-connectivity.txt; evidence/foundation/ai-tests.txt |  |
| A06-002 | IMPLEMENTED | evidence/foundation/ai-tests.txt |  |
| A06-005 | IMPLEMENTED | evidence/foundation/ai-tests.txt | Fallback to labeled mock; no multi-provider chain |
| A06-007 | IMPLEMENTED | evidence/foundation/ollama-connectivity.txt |  |
| A08-001 | VERIFIED | evidence/foundation/ollama-connectivity.txt | Local Ollama, no paid API |
| A08-002 | IMPLEMENTED | evidence/foundation/ai-tests.txt |  |
| A08-005 | VERIFIED | evidence/foundation/secret-scan.txt |  |
| A09-001 | VERIFIED | evidence/foundation/compose-ps.txt |  |
| A09-002 | VERIFIED | evidence/foundation/compose-ps.txt |  |
| A09-003 | VERIFIED | evidence/foundation/compose-ps.txt |  |
| A09-004 | VERIFIED | evidence/foundation/compose-ps.txt |  |
| A09-005 | VERIFIED | evidence/foundation/compose-ps.txt |  |
| A09-006 | VERIFIED | evidence/foundation/compose-ps.txt |  |
| A09-007 | VERIFIED | evidence/foundation/compose-ps.txt |  |
| A09-008 | VERIFIED | evidence/foundation/resource-limits.txt; evidence/foundation/docker-stats.txt |  |
| A09-009 | VERIFIED | evidence/foundation/compose-ps.txt; evidence/foundation/health-checks.txt |  |
| A11-001 | VERIFIED | https://github.com/Naik1437/agentsphere/actions/runs/46375719007 | API/AI/web tests only |
| A11-002 | IMPLEMENTED | https://github.com/Naik1437/agentsphere/actions/runs/46375719007 | Only a grep-based hygiene job; no SAST/dependency scanner yet |
| A11-003 | IMPLEMENTED | evidence/foundation/compose-up.log | Docker image build not in CI |
| GLOBAL-045 | VERIFIED | https://github.com/Naik1437/agentsphere (private) | Private repo; ~7 commits |
| GLOBAL-046 | BLOCKED | docs/deployment-feasibility.md | No free persistent full-stack hosting verified |
| GLOBAL-047 | IMPLEMENTED |  | Run steps executed once on this machine |
| GLOBAL-048 | IMPLEMENTED | docs/architecture.md | Architecture + ER diagrams only; no separate data-flow/service diagram beyond architecture flowchart |
| GLOBAL-051 | VERIFIED | evidence/foundation/compose-up.log; evidence/foundation/compose-ps.txt |  |
| GLOBAL-052 | VERIFIED | https://github.com/Naik1437/agentsphere/actions/runs/46375719007 | Workflow runs tests/build; no deploy stage |
| GLOBAL-053 | BLOCKED | docs/deployment-feasibility.md | Deployment, domain/HTTPS and backup/restore evidence not available |
| GLOBAL-059 | VERIFIED | evidence/foundation/secret-scan.txt |  |
| GLOBAL-065 | BLOCKED | docs/deployment-feasibility.md | No public deployment; only local self-signed HTTPS |
| GLOBAL-070 | VERIFIED | evidence/foundation/compose-ps.txt; evidence/foundation/web-tests.txt | Foundation UI only (login/status) |
| GLOBAL-071 | IMPLEMENTED | evidence/foundation/web-tests.txt |  |
| GLOBAL-072 | VERIFIED | evidence/foundation/api-tests.txt |  |
| GLOBAL-073 | VERIFIED | evidence/foundation/ai-tests.txt |  |
| GLOBAL-074 | VERIFIED | evidence/foundation/migrations.txt; evidence/foundation/seed.txt |  |
| GLOBAL-075 | IMPLEMENTED | evidence/foundation/health-checks.txt | Worker is a skeleton; retry-safe jobs pending |
| GLOBAL-076 | VERIFIED | evidence/foundation/api-tests.txt | Resource-level authz verified for agents/keys only |
| GLOBAL-077 | IMPLEMENTED | evidence/foundation/api-tests.txt; evidence/foundation/ai-tests.txt; evidence/foundation/web-tests.txt | Playwright and React Testing Library not yet used |
| GLOBAL-078 | VERIFIED | https://github.com/Naik1437/agentsphere/actions/runs/46375719007; evidence/foundation/compose-ps.txt | GitHub Actions run result recorded in docs/requirements-status.md after CI |
| GLOBAL-080 | BLOCKED | docs/deployment-feasibility.md | Free cloud VM/DNS/HTTPS/backups unresolved |

All other requirements are PENDING (not started or not yet verified). Learning-outcome rows (GLOBAL-018..025) and assessment checklist/evidence rows remain PENDING by design.
