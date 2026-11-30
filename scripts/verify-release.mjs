// Verifies a release tag against its manifest. Usage: node scripts/verify-release.mjs 0.3.0
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";

const v = process.argv[2];
const git = (c) => execSync(`git ${c}`, { encoding: "utf8" }).trim();
const show = (rev, p) => execSync(`git show ${rev}:${p}`, { encoding: "buffer" });
const sha = (rev, p) => createHash("sha256").update(show(rev, p)).digest("hex");
const tag = `v${v}`;
const R = git(`rev-list -n 1 ${tag}`);
const m = JSON.parse(show(R, `releases/${v}.json`).toString());
const problems = [];
const changed = git(`diff --name-status ${m.sourceCommit} ${R}`).split("\n").filter(Boolean);
if (changed.length !== 1 || changed[0] !== `A\treleases/${v}.json`) problems.push(`tag commit differs from source commit by more than the manifest: ${JSON.stringify(changed)}`);
if (git(`rev-parse "${m.sourceCommit}^{tree}"`) !== m.sourceTree) problems.push("sourceTree mismatch");
for (const [k, p] of Object.entries({ api: "apps/api/package-lock.json", web: "apps/web/package-lock.json", ai: "services/ai/requirements.txt" })) if (sha(R, p) !== m.lockfiles[k]) problems.push(`lockfile ${k} hash mismatch`);
for (const [d, h] of Object.entries(m.migrations)) if (sha(R, `apps/api/prisma/migrations/${d}/migration.sql`) !== h) problems.push(`migration ${d} hash mismatch`);
if (sha(R, "apps/api/evals/regression.json") !== m.promptAndOutputRegressionDataset) problems.push("eval dataset hash mismatch");
console.log(JSON.stringify({ tag, tagCommit: R.slice(0, 8), sourceCommit: m.sourceCommit.slice(0, 8), onlyManifestDiffers: changed.length === 1, problems }, null, 1));
process.exit(problems.length ? 1 : 0);
