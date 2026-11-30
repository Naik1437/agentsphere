# Releases

| Tag | Status |
|---|---|
| `v0.2.0` | Published and **left unchanged** (no tag rewrite). Its manifest has two known inconsistencies, kept for history: it was generated with a dirty working tree (`dirtyWorkingTree: true`) and its `commit` field names the feature commit `41859083`, while the tag points at the following manifest-only commit `9a33577`. The two commits differ only by `releases/0.2.0.json`, so the content is equivalent, but the manifest does not say so. |
| `v0.3.0` | First release using the verifiable scheme below. |

## Scheme (v0.3.0 onward)
1. Commit everything (clean tree is enforced by `scripts/release.mjs`).
2. `node scripts/release.mjs X.Y.Z` records `sourceCommit`, `sourceTree` and hashes of lockfiles, migrations, eval dataset, OpenAPI and compose files.
3. Commit only `releases/X.Y.Z.json`; tag that commit `vX.Y.Z` (annotated).
4. `node scripts/verify-release.mjs X.Y.Z` proves the tag commit differs from `sourceCommit` by exactly the manifest and that all recorded hashes match the tagged tree.
