# Requirement status

Generated from the private requirements matrix (not committed: it quotes confidential assessment text). IDs, statuses and evidence only. Statuses: PENDING, IMPLEMENTED, VERIFIED, BLOCKED. **VERIFIED means a test or check was actually executed** (see `evidence/phase2/regression/` and the CI run noted below); it does not mean production-ready or fully complete. This is not a score.

Latest CI: https://github.com/Naik1437/agentsphere/actions/runs/46383320336 (api, ai, web, docker-build, security jobs green at the time of writing).

| Status | Count |
|---|---|
| VERIFIED | 211 |
| IMPLEMENTED | 137 |
| PENDING | 33 |
| BLOCKED | 12 |
| Total | 393 |

## Requirements not VERIFIED

| ID | Status | Limitation |
|---|---|---|
| GLOBAL-001 | PENDING |  |
| GLOBAL-007 | IMPLEMENTED | Read/list/suspend only; no tenant create/delete UI |
| GLOBAL-018 | PENDING |  |
| GLOBAL-019 | PENDING |  |
| GLOBAL-020 | PENDING |  |
| GLOBAL-021 | PENDING |  |
| GLOBAL-022 | PENDING |  |
| GLOBAL-023 | PENDING |  |
| GLOBAL-024 | PENDING |  |
| GLOBAL-025 | PENDING |  |
| GLOBAL-026 | IMPLEMENTED |  |
| GLOBAL-027 | IMPLEMENTED |  |
| GLOBAL-033 | IMPLEMENTED | Metrics endpoints added; graceful shutdown not tested |
| GLOBAL-034 | IMPLEMENTED |  |
| GLOBAL-035 | IMPLEMENTED | Mocks/sandboxes labeled in docs and API responses |
| A01-005 | IMPLEMENTED | UI built; tool creation exercised via API tests, not Playwright |
| A01-006 | IMPLEMENTED | Trace page built; Playwright checks final status, not each trace element |
| A01-007 | IMPLEMENTED | Simple bar list, no chart library |
| A01-008 | IMPLEMENTED |  |
| A01-011 | IMPLEMENTED |  |
| A01-012 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A01-016 | PENDING | Requires the human learner/live review |
| A01-018 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A01-020 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A02-009 | IMPLEMENTED |  |
| A02-012 | IMPLEMENTED |  |
| A02-013 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A02-017 | PENDING | Requires the human learner/live review |
| A02-019 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A02-021 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A03-011 | IMPLEMENTED |  |
| A03-015 | IMPLEMENTED |  |
| A03-016 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A03-020 | PENDING | Requires the human learner/live review |
| A03-022 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A03-024 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A04-007 | IMPLEMENTED |  |
| A04-011 | IMPLEMENTED |  |
| A04-012 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A04-016 | PENDING | Requires the human learner/live review |
| A04-018 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A04-020 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A05-008 | IMPLEMENTED |  |
| A05-012 | IMPLEMENTED |  |
| A05-013 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A05-017 | PENDING | Requires the human learner/live review |
| A05-019 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A05-021 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A06-008 | IMPLEMENTED |  |
| A06-012 | IMPLEMENTED |  |
| A06-013 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A06-017 | PENDING | Requires the human learner/live review |
| A06-019 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A06-021 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A07-008 | IMPLEMENTED |  |
| A07-012 | IMPLEMENTED |  |
| A07-013 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A07-017 | PENDING | Requires the human learner/live review |
| A07-019 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A07-021 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A08-006 | IMPLEMENTED |  |
| A08-010 | IMPLEMENTED |  |
| A08-011 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A08-015 | PENDING | Requires the human learner/live review |
| A08-017 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A08-019 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A09-010 | IMPLEMENTED |  |
| A09-011 | IMPLEMENTED | Staging/production-like configs validated with `compose config`, not deployed |
| A09-012 | IMPLEMENTED |  |
| A09-013 | IMPLEMENTED |  |
| A09-014 | IMPLEMENTED |  |
| A09-015 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A09-016 | IMPLEMENTED |  |
| A09-017 | IMPLEMENTED |  |
| A09-018 | IMPLEMENTED |  |
| A09-019 | PENDING | Requires the human learner/live review |
| A09-021 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A09-023 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A10-004 | BLOCKED | GitHub returns 403 (Pro required) for branch protection on a private repo |
| A10-005 | IMPLEMENTED | Manifest generated; no registry/image digests |
| A10-006 | IMPLEMENTED |  |
| A10-007 | IMPLEMENTED |  |
| A10-008 | IMPLEMENTED |  |
| A10-009 | IMPLEMENTED |  |
| A10-010 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A10-011 | IMPLEMENTED |  |
| A10-012 | IMPLEMENTED |  |
| A10-013 | IMPLEMENTED |  |
| A10-014 | PENDING | Requires the human learner/live review |
| A10-016 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A10-018 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A11-002 | IMPLEMENTED | Audits report unresolved high findings needing major upgrades; trivy/pip-audit non-blocking |
| A11-003 | IMPLEMENTED |  |
| A11-006 | BLOCKED | Environment 'production' created (main only) but required reviewers need GitHub Pro; no approvals fabricated |
| A11-007 | IMPLEMENTED |  |
| A11-008 | IMPLEMENTED | Staging/production-like configs validated with `compose config`, not deployed |
| A11-009 | IMPLEMENTED |  |
| A11-010 | IMPLEMENTED |  |
| A11-011 | IMPLEMENTED |  |
| A11-012 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A11-013 | IMPLEMENTED |  |
| A11-014 | IMPLEMENTED |  |
| A11-015 | IMPLEMENTED |  |
| A11-016 | PENDING | Requires the human learner/live review |
| A11-018 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A11-020 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A12-009 | IMPLEMENTED |  |
| A12-013 | IMPLEMENTED |  |
| A12-014 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A12-018 | PENDING | Requires the human learner/live review |
| A12-020 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A12-022 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A13-001 | IMPLEMENTED | Generated from a hand-maintained route table; no automated check that it matches the code |
| A13-002 | IMPLEMENTED |  |
| A13-003 | IMPLEMENTED |  |
| A13-004 | IMPLEMENTED |  |
| A13-005 | IMPLEMENTED |  |
| A13-006 | IMPLEMENTED |  |
| A13-007 | IMPLEMENTED | Postman collection generated but not executed with newman |
| A13-008 | IMPLEMENTED |  |
| A13-009 | IMPLEMENTED |  |
| A13-010 | IMPLEMENTED |  |
| A13-011 | IMPLEMENTED |  |
| A13-012 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A13-013 | IMPLEMENTED |  |
| A13-014 | IMPLEMENTED |  |
| A13-015 | IMPLEMENTED |  |
| A13-016 | PENDING | Requires the human learner/live review |
| A13-018 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A13-020 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A14-001 | BLOCKED | Secrets handled locally only; no deployment exists |
| A14-002 | BLOCKED | Verified locally; not deployed |
| A14-003 | BLOCKED | Verified locally; not deployed |
| A14-004 | BLOCKED | Verified locally; not deployed; no Alertmanager |
| A14-005 | BLOCKED | Verified locally; not deployed |
| A14-006 | BLOCKED | Verified locally; not deployed |
| A14-007 | IMPLEMENTED |  |
| A14-008 | IMPLEMENTED | Staging/production-like configs validated with `compose config`, not deployed |
| A14-009 | IMPLEMENTED |  |
| A14-010 | IMPLEMENTED |  |
| A14-011 | IMPLEMENTED |  |
| A14-012 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A14-013 | IMPLEMENTED |  |
| A14-014 | IMPLEMENTED |  |
| A14-015 | IMPLEMENTED |  |
| A14-016 | PENDING | Requires the human learner/live review |
| A14-018 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A14-019 | IMPLEMENTED |  |
| A14-020 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| A15-008 | IMPLEMENTED |  |
| A15-012 | IMPLEMENTED |  |
| A15-013 | IMPLEMENTED | Run locally via Docker Compose; no public deployment |
| A15-017 | PENDING | Requires the human learner/live review |
| A15-019 | IMPLEMENTED | Shared docs rather than one README per assessment |
| A15-021 | IMPLEMENTED | Logs/API collection provided; no screen recording; no live URL |
| GLOBAL-038 | IMPLEMENTED | See docs/security-status.md for known weaknesses |
| GLOBAL-039 | IMPLEMENTED | Retries/timeouts/duplicates/restart tested; dependency outage only for the model provider |
| GLOBAL-040 | IMPLEMENTED | Pagination + indexes; no measured query-plan evidence |
| GLOBAL-041 | IMPLEMENTED | RTL + Playwright keyboard checks; no formal accessibility audit |
| GLOBAL-042 | IMPLEMENTED | TypeScript strict, lockfiles; no linter configured |
| GLOBAL-043 | IMPLEMENTED | Structured logs, request IDs, metrics; no tracing |
| GLOBAL-046 | BLOCKED | No free persistent full-stack hosting verified |
| GLOBAL-047 | IMPLEMENTED | README covers run/test; staging/prod not executed |
| GLOBAL-048 | IMPLEMENTED | Architecture + ER mermaid diagrams |
| GLOBAL-049 | IMPLEMENTED | Postman collection generated, not run |
| GLOBAL-053 | BLOCKED | Backup/restore evidence exists (evidence/phase2/restore-verify.txt); deployment and domain/HTTPS evidence blocked (no free public host) |
| GLOBAL-054 | PENDING |  |
| GLOBAL-055 | PENDING |  |
| GLOBAL-056 | PENDING |  |
| GLOBAL-057 | IMPLEMENTED | Documented in README, security-status, incidents |
| GLOBAL-058 | PENDING |  |
| GLOBAL-060 | PENDING |  |
| GLOBAL-062 | IMPLEMENTED | Run once on this machine |
| GLOBAL-064 | IMPLEMENTED | OpenAPI generated from route table; no automated drift check |
| GLOBAL-065 | BLOCKED | No public deployment; only local self-signed HTTPS |
| GLOBAL-066 | IMPLEMENTED | Limitations documented |
| GLOBAL-067 | PENDING |  |
| GLOBAL-068 | PENDING |  |
| GLOBAL-069 | PENDING |  |
| GLOBAL-079 | IMPLEMENTED | OpenAPI + Postman present; Postman not executed |
| GLOBAL-080 | BLOCKED | Free cloud VM/DNS/HTTPS/backups unresolved |
| GLOBAL-081 | PENDING |  |

## VERIFIED requirements (evidence)

| ID | Evidence | Limitation |
|---|---|---|
| GLOBAL-002 | evidence/foundation/api-tests.txt | Role guards verified; role-specific UI not built |
| GLOBAL-003 | evidence/foundation/api-tests.txt | Role guards verified; role-specific UI not built |
| GLOBAL-004 | evidence/foundation/api-tests.txt | Role guards verified; role-specific UI not built |
| GLOBAL-005 | evidence/foundation/api-tests.txt | Role guards verified; role-specific UI not built |
| GLOBAL-006 | evidence/foundation/api-tests.txt | Role guards verified; role-specific UI not built |
| GLOBAL-008 | evidence/phase2/regression/api-unit.txt |  |
| GLOBAL-009 | evidence/phase2/regression/api-unit.txt |  |
| GLOBAL-010 | evidence/phase2/regression/api-unit.txt |  |
| GLOBAL-011 | evidence/phase2/regression/api-live-incidents.txt |  |
| GLOBAL-012 | evidence/phase2/regression/api-live-incidents.txt |  |
| GLOBAL-013 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| GLOBAL-014 | evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| GLOBAL-015 | evidence/phase2/regression/api-unit.txt |  |
| GLOBAL-016 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| GLOBAL-017 | evidence/phase2/regression/api-unit.txt |  |
| GLOBAL-028 | evidence/phase2/regression/api-unit.txt |  |
| GLOBAL-029 | evidence/phase2/regression/api-unit.txt | Foundation + quota/approval transactions |
| GLOBAL-030 | evidence/phase2/regression/api-unit.txt | Pagination/filtering on main lists; /v1 versioning |
| GLOBAL-031 | evidence/foundation/secret-scan.txt |  |
| GLOBAL-032 | evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/api-unit.txt | Ingestion + execution recovery tested; no dead-letter UI beyond admin list |
| A01-001 | evidence/phase2/regression/playwright.txt |  |
| A01-002 | evidence/phase2/regression/playwright.txt |  |
| A01-003 | evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt | Structured builder, no drag-and-drop canvas |
| A01-004 | evidence/phase2/regression/playwright.txt |  |
| A01-009 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A01-010 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A01-013 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A01-014 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A01-015 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A01-017 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A01-019 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A02-001 | evidence/phase2/regression/api-unit.txt | Tenant APIs limited to read, list, suspend/resume; no tenant create/delete |
| A02-002 | evidence/phase2/regression/api-unit.txt |  |
| A02-003 | evidence/phase2/regression/api-unit.txt |  |
| A02-004 | evidence/phase2/regression/api-unit.txt |  |
| A02-005 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A02-006 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A02-007 | evidence/phase2/regression/api-unit.txt |  |
| A02-008 | evidence/phase2/regression/api-unit.txt | Simulation only; no payments |
| A02-010 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A02-011 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A02-014 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A02-015 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A02-016 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A02-018 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A02-020 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A03-001 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-002 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-003 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-004 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-005 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-006 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-007 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-008 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-009 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-010 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt; evidence/foundation/api-tests.txt | Schema migrated+seeded; entity behaviors not yet exercised |
| A03-012 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A03-013 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A03-014 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A03-017 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A03-018 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A03-019 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A03-021 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A03-023 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A04-001 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A04-002 | evidence/phase2/regression/api-unit.txt | No key rotation |
| A04-003 | evidence/phase2/regression/api-unit.txt |  |
| A04-004 | evidence/phase2/regression/api-unit.txt |  |
| A04-005 | evidence/phase2/regression/api-unit.txt | Delimiting/flagging + allowlist/approval; not a classifier |
| A04-006 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/evals-schema.json |  |
| A04-008 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A04-009 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A04-010 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A04-013 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A04-014 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A04-015 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A04-017 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A04-019 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A05-001 | evidence/phase2/regression/ai-pytest.txt |  |
| A05-002 | evidence/phase2/regression/ai-pytest.txt; docs/samples |  |
| A05-003 | evidence/phase2/regression/ai-pytest.txt; evidence/phase2/benchmarks.json |  |
| A05-004 | evidence/phase2/regression/api-live-incidents.txt |  |
| A05-005 | evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/benchmarks.json |  |
| A05-006 | evidence/phase2/regression/api-live-incidents.txt |  |
| A05-007 | evidence/phase2/regression/api-live-incidents.txt |  |
| A05-009 | evidence/phase2/regression/ai-pytest.txt; evidence/phase2/benchmarks.json | Benchmarks run on one dev machine |
| A05-010 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A05-011 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A05-014 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A05-015 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A05-016 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A05-018 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A05-020 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A06-001 | evidence/phase2/regression/ai-pytest.txt |  |
| A06-002 | evidence/phase2/regression/ai-pytest.txt |  |
| A06-003 | evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/benchmarks.json |  |
| A06-004 | evidence/phase2/regression/ai-pytest.txt | Retry bounded to 2 attempts; no circuit breaker |
| A06-005 | evidence/phase2/regression/ai-pytest.txt |  |
| A06-006 | evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A06-007 | evidence/phase2/regression/ai-pytest.txt; evidence/foundation/ollama-connectivity.txt |  |
| A06-009 | evidence/phase2/regression/ai-pytest.txt; evidence/phase2/benchmarks.json | Benchmarks run on one dev machine |
| A06-010 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A06-011 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A06-014 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A06-015 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A06-016 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A06-018 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A06-020 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A07-001 | evidence/phase2/regression/api-unit.txt |  |
| A07-002 | evidence/phase2/regression/api-unit.txt |  |
| A07-003 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A07-004 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A07-005 | evidence/phase2/regression/api-unit.txt |  |
| A07-006 | evidence/phase2/regression/api-unit.txt |  |
| A07-007 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A07-009 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A07-010 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A07-011 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A07-014 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A07-015 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A07-016 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A07-018 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A07-020 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A08-001 | evidence/phase2/regression/api-live-incidents.txt |  |
| A08-002 | evidence/phase2/regression/ai-pytest.txt |  |
| A08-003 | evidence/phase2/regression/api-live-incidents.txt | Per-tenant collections + tenant filter |
| A08-004 | evidence/phase2/regression/api-unit.txt | Target is a SANDBOX service in this repo, not a third-party API |
| A08-005 | evidence/phase2/secret-scan.txt |  |
| A08-007 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A08-008 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A08-009 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A08-012 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A08-013 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A08-014 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A08-016 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A08-018 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A09-001 | evidence/foundation/compose-ps.txt |  |
| A09-002 | evidence/foundation/compose-ps.txt |  |
| A09-003 | evidence/foundation/compose-ps.txt |  |
| A09-004 | evidence/foundation/compose-ps.txt |  |
| A09-005 | evidence/foundation/compose-ps.txt |  |
| A09-006 | evidence/foundation/compose-ps.txt |  |
| A09-007 | evidence/foundation/compose-ps.txt |  |
| A09-008 | evidence/foundation/resource-limits.txt; evidence/foundation/docker-stats.txt |  |
| A09-009 | evidence/foundation/compose-ps.txt; evidence/foundation/health-checks.txt |  |
| A09-020 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A09-022 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A10-001 | evidence/phase2/regression/api-unit.txt |  |
| A10-002 | evidence/phase2/regression/api-unit.txt |  |
| A10-003 | evidence/phase2/regression/api-unit.txt | Tool schema changes need no second approver |
| A10-015 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A10-017 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A11-001 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A11-004 | evidence/phase2/regression/evals-mock.json |  |
| A11-005 | evidence/phase2/regression/evals-schema.json |  |
| A11-017 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A11-019 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A12-001 | evidence/phase2/regression/api-unit.txt |  |
| A12-002 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A12-003 | evidence/phase2/regression/api-unit.txt |  |
| A12-004 | evidence/phase2/regression/api-unit.txt |  |
| A12-005 | evidence/phase2/regression/api-unit.txt |  |
| A12-006 | evidence/phase2/regression/api-unit.txt |  |
| A12-007 | evidence/phase2/regression/api-unit.txt |  |
| A12-008 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/ai-pytest.txt |  |
| A12-010 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A12-011 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A12-012 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A12-015 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A12-016 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A12-017 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A12-019 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A12-021 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A13-017 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A13-019 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A14-017 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A15-001 | docs/incidents/README.md; evidence/phase2/incidents/inc-1.json | Controlled simulation |
| A15-002 | docs/incidents/README.md; evidence/phase2/incidents/inc-2.json | Controlled simulation |
| A15-003 | docs/incidents/README.md; evidence/phase2/incidents/inc-3.json | Controlled simulation |
| A15-004 | docs/incidents/README.md; evidence/phase2/incidents/inc-4.json | Controlled simulation; AI service trusts caller's tenant id (documented) |
| A15-005 | docs/incidents/README.md; evidence/phase2/incidents/inc-5.json | Controlled simulation |
| A15-006 | docs/incidents/README.md | RCA of simulated incidents |
| A15-007 | docs/incidents/README.md |  |
| A15-009 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt |  |
| A15-010 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A15-011 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A15-014 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A15-015 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A15-016 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt |  |
| A15-018 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 | Single maintainer |
| A15-020 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt; evidence/phase2/regression/ai-pytest.txt; evidence/phase2/regression/web-rtl.txt; evidence/phase2/regression/playwright.txt; https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |
| A15-022 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt | Verified locally |
| GLOBAL-036 | evidence/phase2/regression/api-unit.txt; evidence/phase2/regression/api-live-incidents.txt | Verified locally against stub and real Ollama |
| GLOBAL-037 | docs/incidents/README.md | Controlled simulations, not evaluator-injected |
| GLOBAL-044 | evidence/phase2/regression/api-unit.txt; evidence/phase2/restore-verify.txt |  |
| GLOBAL-045 | https://github.com/Naik1437/agentsphere (private) | Private repo; ~7 commits |
| GLOBAL-050 | evidence/phase2/regression/ |  |
| GLOBAL-051 | evidence/foundation/compose-up.log; evidence/foundation/compose-ps.txt |  |
| GLOBAL-052 | https://github.com/Naik1437/agentsphere/actions/runs/46375719007 | Workflow runs tests/build; no deploy stage |
| GLOBAL-059 | evidence/foundation/secret-scan.txt |  |
| GLOBAL-061 | evidence/phase2/secret-scan.txt |  |
| GLOBAL-063 | evidence/phase2/regression/ | Executed locally and in CI; counts in final report |
| GLOBAL-070 | evidence/foundation/compose-ps.txt; evidence/foundation/web-tests.txt | Foundation UI only (login/status) |
| GLOBAL-071 | evidence/phase2/regression/web-rtl.txt |  |
| GLOBAL-072 | evidence/foundation/api-tests.txt |  |
| GLOBAL-073 | evidence/foundation/ai-tests.txt |  |
| GLOBAL-074 | evidence/foundation/migrations.txt; evidence/foundation/seed.txt |  |
| GLOBAL-075 | evidence/phase2/regression/api-live-incidents.txt |  |
| GLOBAL-076 | evidence/foundation/api-tests.txt | Resource-level authz verified for agents/keys only |
| GLOBAL-077 | evidence/phase2/regression/ | Vitest, RTL, Supertest, pytest, HTTPX, Playwright all executed |
| GLOBAL-078 | https://github.com/Naik1437/agentsphere/actions/runs/46383320336 |  |