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

GitHub API checks on 2026-12-01 confirmed the repository is public and `main` is protected by strict required status checks for security, api, web, ai, docker-build, and e2e. GitHub does not require pull-request reviews or enforce the protection for administrators.

The `production` environment has a branch policy only. Required deployment reviewers and a deployment approval run are outstanding. See [the GitHub API evidence](../evidence/phase6/github-governance.txt).
