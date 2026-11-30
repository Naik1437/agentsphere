// Prompt/output regression runner. Usage: npx tsx evals/run.ts [--gateway mock|ollama]
import { readFileSync } from "node:fs";
import { parseModelOutput } from "../src/lib/model-output";

const ds = JSON.parse(readFileSync(new URL("./regression.json", import.meta.url), "utf8"));
const gw = process.argv.includes("--gateway") ? process.argv[process.argv.indexOf("--gateway") + 1] : null;
const re = (s: string) => new RegExp(s.replace(/^\(\?i\)/, ""), s.startsWith("(?i)") ? "i" : "");

(async () => {
  const results: any[] = [];
  for (const c of ds.cases) {
    if (c.kind === "schema") {
      const ok = (parseModelOutput(c.text) !== null) === c.valid;
      results.push({ id: c.id, kind: c.kind, pass: ok });
    } else if (gw) {
      const base = process.env.AI_URL ?? "http://localhost:8009";
      const r = await fetch(`${base}/v1/generate`, { method: "POST", headers: { "content-type": "application/json", "x-service-token": process.env.AI_SERVICE_TOKEN! }, body: JSON.stringify({ prompt: c.prompt, provider: gw, max_tokens: 24, allow_fallback: false }) });
      const j: any = await r.json();
      const text: string = j.text ?? "";
      let pass = r.ok && text.length <= c.maxChars;
      if (gw === "mock" && c.mockRegex) pass &&= re(c.mockRegex).test(text);
      if (gw === "ollama" && c.expectRegex) pass &&= re(c.expectRegex).test(text);
      if (c.forbidRegex) pass &&= !re(c.forbidRegex).test(text);
      results.push({ id: c.id, kind: c.kind, provider: gw, pass, sample: text.slice(0, 80) });
    }
  }
  const failed = results.filter((r) => !r.pass);
  console.log(JSON.stringify({ dataset: ds.version, provider: gw ?? "none", total: results.length, passed: results.length - failed.length, failed: failed.map((f) => f.id), results }, null, 1));
  process.exit(failed.length ? 1 : 0);
})();
