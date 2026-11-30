# Security status

## Controls implemented and tested
Tenant scoping on every query (credential-derived tenant id; 404 for foreign ids) · per-tenant Qdrant collection + mandatory tenant payload filter + result re-check · AES-256-GCM secrets · hashed, scoped, revocable API keys · bcrypt + refresh rotation/reuse detection · RBAC (5 roles) + resource ownership checks (agents, tools, secrets, provider configs, documents, executions, approvals) · tool allowlist per agent + JSON-schema argument validation + approval gate · SSRF guard (allowlist, DNS resolution, private ranges, no redirects, no credentials) · untrusted-content wrapping + injection flagging for retrieved text · output sanitization/secret redaction · upload validation (extension + magic bytes, size, zip-bomb, page limits) · rate limiting · audit log (append-only) · request IDs · helmet.

## Known weaknesses (not hidden)
- `npm audit` (prod deps) after `npm audit fix`: **api 5 high** (`deepmerge-ts`/`effect` via Prisma CLI config, `zod` <4.6.6) and **web 2** (`postcss` bundled by Next). Fixes need major upgrades (Prisma 7, Zod 4, Next). Evidence: `evidence/phase2/security/`. `pip-audit` could not run locally (a Windows application-control policy blocked a DLL); it runs in CI with `continue-on-error`.
- The AI service trusts the tenant id sent by the API (INC-04); it relies on the network boundary + service token, with no per-tenant credential.
- Prompt-injection defense is delimiting + flagging + allowlist/approval, not a classifier; a determined injection can still influence model text output (it cannot trigger unapproved sensitive tools).
- Access/refresh tokens are kept in `localStorage` in the web app (XSS exposure; a hardened deployment would use httpOnly cookies).
- No Postgres row-level security (application-level scoping only); no encryption-key rotation; HTTPS is a self-signed local certificate.
- Docker `read_only`/`cap_drop` hardening in `docker-compose.prod.yml` was validated syntactically, not run.
