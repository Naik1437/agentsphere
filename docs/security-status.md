# Security status

## Controls implemented and tested
Tenant scoping on every query (credential-derived tenant id; 404 for foreign ids) · per-tenant Qdrant collection + mandatory tenant payload filter + result re-check · AES-256-GCM secrets · hashed, scoped, revocable API keys · bcrypt + refresh rotation/reuse detection · RBAC (5 roles) + resource ownership checks (agents, tools, secrets, provider configs, documents, executions, approvals) · tool allowlist per agent + JSON-schema argument validation + approval gate · SSRF guard (allowlist, DNS resolution, private ranges, no redirects, no credentials) · untrusted-content wrapping + injection flagging for retrieved text · output sanitization/secret redaction · upload validation (extension + magic bytes, size, zip-bomb, page limits) · rate limiting · audit log (append-only) · request IDs · helmet.

## Closed in message 3 (executed, see evidence/phase3/)
- **Row-level security**: `FORCE ROW LEVEL SECURITY` policies on every tenant table; the API request path connects as the non-superuser role `agentsphere_app` and sets `app.tenant_id` per query/transaction from the authenticated credential (scoped `AsyncLocalStorage.run`, never `enterWith`: the first attempt leaked context across requests and was caught by the test suite). Without a context the database returns zero rows. Workers, pre-auth lookups (login/refresh/API-key/JWT user lookup), audit writes for other tenants and platform-admin routes use the owner role by design.
- **httpOnly cookies**: tokens are set as `HttpOnly; SameSite=Strict` cookies (refresh cookie path-scoped to `/v1/auth`, `Secure` behind HTTPS); the web app keeps only the role in localStorage. Cookie-authenticated writes require `x-csrf-token`. Bearer/API-key clients are unchanged.
- **Key rotation**: ciphertexts carry a key id; `ENCRYPTION_KEY` + `ENCRYPTION_KEY_PREVIOUS` allow dual-key reads; `POST /v1/admin/secrets/rotate` re-encrypts all secrets under the current key (tested: old key alone no longer decrypts afterwards). JWT secret rotation is not implemented.
- **Tool-schema second approver**: schema changes are proposals; a different `ORG_OWNER` must approve (self-approval and builder approval are refused).
- **Dependencies**: `npm audit` (prod) reports 0 vulnerabilities for api and web after Zod 4 and npm `overrides` (`effect`, `deepmerge-ts`, `postcss`). Prisma stays on 6.x (its own advisory fix is the 7.x major, not taken). `pip-audit` still cannot run on this Windows host (application-control policy); it runs in CI.

## Known weaknesses (not hidden)
- The AI service trusts the tenant id sent by the API (INC-04); it relies on the network boundary + service token.
- Prompt-injection defense is delimiting + flagging + allowlist/approval, not a classifier.
- RLS is **not** applied to the worker/engine path (owner role) or to the platform-admin routes; those rely on code-level scoping. The Postgres owner role is a superuser (Docker image default).
- Cross-site cookie model assumes web and API are same-site (localhost/ same registrable domain behind the gateway).
- No Alertmanager notification channel beyond the API webhook (logs); no pager/email.
- HTTPS is a self-signed local certificate; Docker `read_only`/`cap_drop` hardening is exercised only in the isolated rehearsal project.
