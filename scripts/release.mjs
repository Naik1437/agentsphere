// Reproducible release manifest: pins source commit, lockfile/migration/eval-dataset hashes and the image build inputs.
// Usage: node scripts/release.mjs 0.2.0   (writes releases/<version>.json; tag with: git tag -a v<version> -m ...)
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) { console.error("usage: release.mjs X.Y.Z"); process.exit(1); }
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const git = (c) => execSync(`git ${c}`, { encoding: "utf8" }).trim();
const migDir = "apps/api/prisma/migrations";
const migrations = Object.fromEntries(readdirSync(migDir).filter((d) => /^\d/.test(d)).sort().map((d) => [d, sha(`${migDir}/${d}/migration.sql`)]));
const dirty = git("status --porcelain").length > 0;
const manifest = {
  version, commit: git("rev-parse HEAD"), dirtyWorkingTree: dirty, createdAt: new Date().toISOString(),
  lockfiles: { api: sha("apps/api/package-lock.json"), web: sha("apps/web/package-lock.json"), ai: sha("services/ai/requirements.txt") },
  migrations,
  promptAndOutputRegressionDataset: sha("apps/api/evals/regression.json"),
  openapi: sha("docs/api/openapi.json"),
  composeFiles: { base: sha("docker-compose.yml"), prod: sha("docker-compose.prod.yml") },
  governance: "Prompt versions and tool schema versions are immutable DB rows (triggers); activation requires an approval by a different owner. This manifest covers repository artifacts only.",
};
mkdirSync("releases", { recursive: true });
writeFileSync(`releases/${version}.json`, JSON.stringify(manifest, null, 1));
console.log(`releases/${version}.json written (commit ${manifest.commit.slice(0, 8)}${dirty ? ", DIRTY tree" : ""})`);
