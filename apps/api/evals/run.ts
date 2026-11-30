// Prompt/output regression runner. Usage: npx tsx evals/run.ts [--gateway mock|ollama]
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseModelOutput } from "../src/lib/model-output";

const ds = JSON.parse(readFileSync(new URL("./regression.json", import.meta.url), "utf8"));
const gw = process.argv.includes("--gateway") ? process.argv[process.argv.indexOf("--gateway") + 1] : null;
function signed(url: string, body: string) {
  const ts = Math.floor(Date.now() / 1000).toString(), nonce = randomUUID();
  const canon = ["POST", new URL(url).pathname, ts, nonce, "-", createHash("sha256").update(body).digest("hex")].join(String.fromCharCode(10));
  return { "x-internal-tenant": "-", "x-internal-kid": createHash("sha256").update(process.env.INTERNAL_SIGNING_KEY!).digest("hex").slice(0, 8), "x-internal-ts": ts, "x-internal-nonce": nonce, "x-internal-sig": createHmac("sha256", process.env.INTERNAL_SIGNING_KEY!).update(canon).digest("hex") };
}
const re = (s: string) => new RegExp(s.replace(/^\(\?i\)/, ""), s.startsWith("(?i)") ? "i" : "");

(async () => {
  const results: any[] = [];
  for (const c of ds.cases) {
    if (c.kind === "schema") {
      const ok = (parseModelOutput(c.text) !== null) === c.valid;
      results.push({ id: c.id, kind: c.kind, pass: ok });
    } else if (gw) {
      const base = process.env.AI_URL ?? "http://localhost:8009";
      const u = `${base}/v1/generate`, payload = JSON.stringify({ prompt: c.prompt, provider: gw, max_tokens: 24, allow_fallback: false });
      const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json", ...signed(u, payload) }, body: payload });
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
