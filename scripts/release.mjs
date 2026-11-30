// Reproducible release manifest. Scheme (v0.3.0+):  S = clean source commit;  R = S + releases/<version>.json ONLY;  tag vX.Y.Z -> R.
// The manifest records sourceCommit (S) and content hashes. scripts/verify-release.mjs proves R differs from S only by the manifest.
// Usage: node scripts/release.mjs 0.3.0   (requires a clean working tree)   then: git add releases && git commit && git tag -a v0.3.0
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) { console.error("usage: release.mjs X.Y.Z"); process.exit(1); }
const git = (c) => execSync(`git ${c}`, { encoding: "utf8" }).trim();
// hash the COMMITTED blob (not the working-tree file, whose line endings may differ on Windows)
const sha = (p) => createHash("sha256").update(execSync(`git show HEAD:${p}`, { encoding: "buffer" })).digest("hex");
if (git("status --porcelain").length > 0) { console.error("refusing: working tree is dirty. Commit everything first so the manifest describes a real commit."); process.exit(1); }
const migDir = "apps/api/prisma/migrations";
const migrations = Object.fromEntries(readdirSync(migDir).filter((d) => /^\d/.test(d)).sort().map((d) => [d, sha(`${migDir}/${d}/migration.sql`)]));
const manifest = {
  version, sourceCommit: git("rev-parse HEAD"), sourceTree: git("rev-parse \"HEAD^{tree}\""), createdAt: new Date().toISOString(),
  scheme: "tag target = sourceCommit + releases/<version>.json only (verify with scripts/verify-release.mjs)",
  lockfiles: { api: sha("apps/api/package-lock.json"), web: sha("apps/web/package-lock.json"), ai: sha("services/ai/requirements.txt") },
  migrations,
  promptAndOutputRegressionDataset: sha("apps/api/evals/regression.json"),
  openapi: sha("docs/api/openapi.json"),
  composeFiles: { base: sha("docker-compose.yml"), prod: sha("docker-compose.prod.yml") },
  governance: "Prompt versions and tool schema versions are immutable DB rows (triggers); activation requires a different approver. This manifest covers repository artifacts only; no image digests (no registry).",
};
mkdirSync("releases", { recursive: true });
writeFileSync(`releases/${version}.json`, JSON.stringify(manifest, null, 1));
console.log(`releases/${version}.json written for source commit ${manifest.sourceCommit.slice(0, 8)}`);
