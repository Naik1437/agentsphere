# Final evidence closure

All results below were produced on the local Docker host (Windows 11, Ryzen 7 7445HS, 16 GB, RTX 3050 4 GB, Ollama on GPU). Nothing is publicly deployed.

## Executed in this closure (evidence/phase5/)
| Check | Result | Evidence |
|---|---|---|
| Clean clone (`git clone` of `1a4edf7` into a separate directory, project `agentsphere-clean2`, host ports 3109/4109/8109/8549, own volumes) following README steps: `gen-env`, TLS cert, `docker compose up -d --build`, seed | 8/8 services healthy, seed complete, login 200, `/ready` ok, HTTPS gateway 200; secrets taken from the clone's own `.env`; original stack and volumes untouched | `clean-clone-ps.txt`, `clean-clone-up.log` |
| One consolidated Playwright run, all 14 browser tests (5 roles, providers, tools, traces, tenants, cookies), against the clean clone | **14 passed** in 46.6 s | `playwright-consolidated.txt` |
| Critical guarantees with the real BullMQ worker (queue enabled) | 3/3: an approval for an action changed before the worker resumed is invalidated and re-requested; refund runs once after re-approval; 6 duplicate jobs -> 1 refund row; concurrent submissions: 3 accepted, 5 refused (429), 219 tokens used <= 1000 limit | `queue-enabled.txt` |
| Benchmarks (A05/A06) | TXT extraction 45 ms median for 1.2 MB (32 MB/s); DOCX 9.9 ms; PDF 1 ms; chunking 1.35 ms for 2,098 chunks, word coverage 1.0, deterministic; Ollama `qwen2.5:1.5b` generate 48 ms median (provider token counts); mock 3.4 ms; stream time-to-first-token 58.6 ms; `nomic-embed-text` 32 ms, 768 dims | `benchmarks.json` |

### Defects found and fixed during closure
- Benchmark harness: `httpx.Client.stream()` bypassed the signing wrapper, so the streaming figure was 0 frames (401). Fixed; streaming re-measured.
- Browser test fragility: a fixed execution input matched leftovers from an aborted run (two list items). The test now uses a unique input.
- Environment pitfall (not a code defect): variables exported in the shell override `.env` during compose interpolation, so a second stack silently inherits the first stack's secrets and API URL. Documented in the README troubleshooting table. The clean-clone run was repeated with those variables cleared.

## Human-action checklist for the 33 PENDING requirements
| Requirement IDs | What only a human can do |
|---|---|
| A01-016, A02-017, A03-020, A04-016, A05-017, A06-017, A07-017, A08-015, A09-019, A10-014, A11-016, A12-018, A13-016, A14-016, A15-017 | In the live review, explain each assessment's design, demonstrate it (the README "Evaluator quick path" is the script), and make a small change requested by the evaluator |
| GLOBAL-055, GLOBAL-056, GLOBAL-067 | Trace one journey browser -> API -> PostgreSQL -> back (e.g. agent run with retrieval), and change a requirement / add a test / debug a defect on request |
| GLOBAL-054 | Record a short demo video (or book the live demo). Not recorded: no recording was made in this environment |
| GLOBAL-060 | Learner self-attestation that all 15 assessments can be demonstrated |
| GLOBAL-018 ... GLOBAL-025 | Learning outcomes: assessed by the evaluator from the review, not by tests |
| GLOBAL-001 | Overall product judgement by the evaluator |
| GLOBAL-058 | Learner confirms cohort policy on AI assistants and takes responsibility for correctness, security, licensing and explaining every component |
| GLOBAL-068, GLOBAL-069 | Context; GLOBAL-069 needs evaluator approval for the local-only hosting deviation (see docs/deployment-feasibility.md) |
| GLOBAL-081 | Scoring is done by the evaluator. No marks are claimed |

## Remaining limitations (not hidden)
| Area | Status | What would close it |
|---|---|---|
| Public hosting (GLOBAL-046/053/065/080, A14-001..006) | BLOCKED. No verified zero-cost, no-card, always-on host for Postgres+Redis+Qdrant+worker+FastAPI+Next+Nginx; Ollama needs a GPU host | An approved host (owner decision/budget). `deploy.yml` is ready and fails closed without secrets |
| GitHub governance (A10-004, A11-006) | BLOCKED. Branch protection, rulesets and required reviewers return 403/422 on the free plan for a private repo | Owner approval to make the repo public, or a paid plan. Visibility was **not** changed |
| External reviewers | None. Single maintainer; no reviews or approvals were created | A second person reviewing PRs |
| Trivy vulnerability scan | Runs in CI but non-blocking (`--ignore-unfixed`); npm audit, pip-audit (0 findings) and the Trivy secret scan are blocking | Make it blocking after triaging base-image findings |
| Remote keyed providers | Provider config + encrypted key are passed in a signed internal request and sent as `Authorization: Bearer` to the provider; only local Ollama (no key) and the mock were exercised end to end; the header injection is unit-tested | A real keyed provider (paid; out of scope) |
| Pager/email alerting | Prometheus -> Alertmanager -> API webhook verified automatically; no email/pager receiver | A free SMTP/pager integration with credentials |
| Exactly-once external effects | Not claimed: durable intent + stable idempotency key + receiver dedup | Receiver guarantees from each third party |
| Internal service identity | Shared HMAC key (rotatable), no mTLS/per-service identity | mTLS or per-service keys |
