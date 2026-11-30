# Governance: prompts, tool schemas, releases, repository

## Prompt versions (enforced in the product)
- Rows are immutable (DB trigger rejects content/version edits); a change is a new version number (unique per agent, allocated race-safely).
- Lifecycle `DRAFT → APPROVED → active`. Approval requires `ORG_OWNER` **and** a different person than the author (`separation_of_duties` 403, tested). Only APPROVED versions can be activated; at most one active version per agent (partial unique index).
- Every create/approve/activate is in the append-only audit log, and each execution trace records the prompt version used.

## Tool schema versions
`ToolVersion` rows are immutable (trigger); updating a schema creates version n+1 atomically (conditional bump arbitrates concurrent editors). Tool URLs are syntax-checked at registration (allowlisted host, no credentials, http/https) and re-checked with DNS resolution on every call (SSRF guard). Schema changes are **proposals** (`POST /v1/tools/:id/versions` returns 202); a different `ORG_OWNER` must approve (`/v1/tool-proposals/:id/approve`) before version n+1 exists (separation of duties, tested).

## Regression datasets
`apps/api/evals/regression.json` — 8 output-schema cases (untrusted model output → validated action) and 3 gateway cases. CI runs the schema cases and the gateway cases against the **mock** provider. Results with the real model are informational (`evidence/phase2/evals/`). The dataset is small; it is a regression harness, not a quality benchmark.

## Releases
`node scripts/release.mjs X.Y.Z` writes `releases/X.Y.Z.json` (commit, lockfile hashes, migration hashes, dataset hash, OpenAPI hash, compose hashes). Tag the same commit `vX.Y.Z`. Images are built from the tagged tree with locked dependencies; image digests are not published (no registry).

## Repository controls
| Control | Status |
|---|---|
| CODEOWNERS, PR template | present |
| CI on push/PR | present (api+evals, ai, web, docker-build, security) |
| Branch protection | **BLOCKED**: GitHub returns 403 "Upgrade to GitHub Pro or make this repository public" for private repos on the free plan; the repo was not made public because it holds work product. |
| `production` environment | created, restricted to `main` deployments. **Required reviewers BLOCKED** (422, plan). |
| Independent code review | **none**: one maintainer. No review approvals have been recorded or simulated. |

## GitHub governance options (verified again 2026-11-30)
`PUT /branches/main/protection` and `POST /rulesets` both return 403 "Upgrade to GitHub Pro or make this repository public". Required environment reviewers return 422 (plan). Evidence: `evidence/phase4/github-governance.txt`. Options, none applied: (a) make the repository public (free, unlocks protection/rulesets/reviewers) - needs the owner's explicit approval and confirmation that the assessment-derived material may be published; (b) upgrade to a paid plan (violates the zero-cost rule); (c) stay private with the controls that do work (CI, CODEOWNERS, PR template, `production` environment limited to `main`). **Repository visibility was not changed.**

## GitHub governance options (verified again 2026-11-30)
`PUT /branches/main/protection` and `POST /rulesets` both return 403 "Upgrade to GitHub Pro or make this repository public". Required environment reviewers return 422 (plan). Evidence: `evidence/phase4/github-governance.txt`. Options, none applied: (a) make the repository public (free, unlocks protection/rulesets/reviewers) - needs the owner's explicit approval and confirmation that the assessment-derived material may be published; (b) upgrade to a paid plan (violates the zero-cost rule); (c) stay private with the controls that do work (CI, CODEOWNERS, PR template, `production` environment limited to `main`). **Repository visibility was not changed.**

## Deployment workflow (message 6)
`.github/workflows/deploy.yml` is a manual (`workflow_dispatch`), version-pinned workflow: it checks out the tag, runs `scripts/verify-release.mjs`, fails closed unless `DEPLOY_HOST/DEPLOY_USER/DEPLOY_SSH_KEY` secrets exist, builds and pushes images to GHCR and deploys over SSH with the production override after a backup. It targets the `production` environment (limited to `main`); **required reviewers are not configurable on this plan and no deployment target exists, so it has never run.** It is configuration, not evidence of deployment.
