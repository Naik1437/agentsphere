// Executable Postman collection (assertions + variable chaining). Run: node scripts/gen-newman.mjs && npx newman run docs/api/agentsphere.newman.postman_collection.json --env-var ...
import { writeFileSync } from "node:fs";

const test = (lines) => ({ listen: "test", script: { type: "text/javascript", exec: lines } });
const req = (name, method, path, { body, auth = true, tests = [], pre } = {}) => ({
  name,
  event: [...(pre ? [{ listen: "prerequest", script: { type: "text/javascript", exec: pre } }] : []), test([`pm.test(${JSON.stringify(name)}, function () {`, ...tests.map((t) => "  " + t), "});"])],
  request: {
    method,
    header: [{ key: "Content-Type", value: "application/json" }],
    ...(auth ? {} : { auth: { type: "noauth" } }),
    url: { raw: `{{baseUrl}}${path}`, host: ["{{baseUrl}}"], path: path.split("?")[0].split("/").filter(Boolean), ...(path.includes("?") ? { query: path.split("?")[1].split("&").map((q) => ({ key: q.split("=")[0], value: q.split("=")[1] })) } : {}) },
    ...(body ? { body: { mode: "raw", raw: JSON.stringify(body) } } : {}),
  },
});

const items = [
  req("health", "GET", "/health", { auth: false, tests: ["pm.response.to.have.status(200);"] }),
  req("ready", "GET", "/ready", { auth: false, tests: ["pm.response.to.have.status(200);", "pm.expect(pm.response.json().checks.postgres).to.eql('ok');"] }),
  req("unauthenticated request is refused", "GET", "/v1/agents", { auth: false, tests: ["pm.response.to.have.status(401);"] }),
  { ...req("login (bearer mode)", "POST", "/v1/auth/login", { auth: false, body: { tenantSlug: "{{tenantSlug}}", email: "{{email}}", password: "{{password}}" }, tests: ["pm.response.to.have.status(200);", "const j = pm.response.json();", "pm.expect(j.accessToken).to.be.a('string');", "pm.collectionVariables.set('accessToken', j.accessToken);", "pm.collectionVariables.set('refreshToken', j.refreshToken);"] }) },
  req("me", "GET", "/v1/auth/me", { tests: ["pm.response.to.have.status(200);", "pm.expect(pm.response.json().role).to.eql('ORG_OWNER');"] }),
  req("create agent", "POST", "/v1/agents", { pre: ["pm.collectionVariables.set('agentName', 'newman-' + Date.now());"], body: { name: "{{agentName}}", description: "created by newman" }, tests: ["pm.response.to.have.status(201);", "pm.collectionVariables.set('agentId', pm.response.json().id);"] }),
  req("get agent", "GET", "/v1/agents/{{agentId}}", { tests: ["pm.response.to.have.status(200);", "pm.expect(pm.response.json().name).to.eql(pm.collectionVariables.get('agentName'));"] }),
  req("update workflow (structured)", "PATCH", "/v1/agents/{{agentId}}", { body: { workflow: [{ type: "retrieve" }, { type: "generate" }] }, tests: ["pm.response.to.have.status(200);"] }),
  req("reject non-structured workflow step", "PATCH", "/v1/agents/{{agentId}}", { body: { workflow: [{ type: "shell", cmd: "id" }] }, tests: ["pm.response.to.have.status(400);"] }),
  req("create prompt version", "POST", "/v1/agents/{{agentId}}/prompts", { body: { content: "You are a test agent." }, tests: ["pm.response.to.have.status(201);", "pm.expect(pm.response.json().version).to.eql(1);"] }),
  req("author cannot approve own prompt", "POST", "/v1/agents/{{agentId}}/prompts/1/approve", { tests: ["pm.response.to.have.status(403);", "pm.expect(pm.response.json().error.code).to.eql('separation_of_duties');"] }),
  req("list tools", "GET", "/v1/tools?limit=5", { tests: ["pm.response.to.have.status(200);", "pm.expect(pm.response.json().items.length).to.be.above(0);"] }),
  req("reject unsafe tool URL", "POST", "/v1/tools", { body: { name: "newman_bad", schema: { type: "object", properties: {} }, config: { kind: "http", method: "GET", urlTemplate: "http://169.254.169.254/x", allowedHosts: ["evil.example"] } }, tests: ["pm.response.to.have.status(400);"] }),
  req("list knowledge sources", "GET", "/v1/knowledge-sources", { tests: ["pm.response.to.have.status(200);"] }),
  req("tenant-scoped search (real Ollama embeddings + Qdrant)", "POST", "/v1/knowledge/search", { body: { query: "refund policy", k: 3 }, tests: ["pm.response.to.have.status(200);", "pm.expect(pm.response.json().hits).to.be.an('array');"] }),
  req("provider health", "GET", "/v1/providers/health", { tests: ["pm.response.to.have.status(200);", "pm.expect(pm.response.json().ollama.status).to.eql('ok');"] }),
  req("generate (mock provider is labeled)", "POST", "/v1/providers/generate", { body: { prompt: "hello", provider: "mock" }, tests: ["pm.response.to.have.status(200);", "pm.expect(pm.response.json().mock).to.eql(true);", "pm.expect(pm.response.json().usage.source).to.eql('estimate');"] }),
  req("generate (real Ollama reports provider token counts)", "POST", "/v1/providers/generate", { body: { prompt: "Reply with the word ok", provider: "ollama" }, tests: ["pm.response.to.have.status(200);", "const j = pm.response.json();", "pm.expect(j.mock).to.eql(false);", "pm.expect(j.usage.source).to.eql('provider');"] }),
  req("list executions (filter + pagination)", "GET", "/v1/executions?limit=2&offset=0", { tests: ["pm.response.to.have.status(200);", "pm.expect(pm.response.json().items.length).to.be.at.most(2);"] }),
  req("usage dashboard is flagged simulated", "GET", "/v1/usage?days=7", { tests: ["pm.response.to.have.status(200);", "pm.expect(pm.response.json().simulated).to.eql(true);"] }),
  req("approvals inbox", "GET", "/v1/approvals", { tests: ["pm.response.to.have.status(200);"] }),
  req("invalid execution input is a safe 400", "POST", "/v1/executions", { body: { agentId: "not-a-uuid" }, tests: ["pm.response.to.have.status(400);", "pm.expect(pm.response.text()).to.not.include('at ');"] }),
  req("unknown id is 404 (no cross-tenant disclosure)", "GET", "/v1/agents/00000000-0000-4000-8000-000000000000", { tests: ["pm.response.to.have.status(404);"] }),
  req("owner is not platform admin", "GET", "/v1/admin/anomalies", { tests: ["pm.response.to.have.status(403);"] }),
  req("metrics", "GET", "/metrics", { auth: false, tests: ["pm.response.to.have.status(200);", "pm.expect(pm.response.text()).to.include('api_http_request_duration_seconds_count');"] }),
  req("logout", "POST", "/v1/auth/logout", { auth: false, body: { refreshToken: "{{refreshToken}}" }, tests: ["pm.response.to.have.status(204);"] }),
  req("refresh after logout is refused", "POST", "/v1/auth/refresh", { auth: false, body: { refreshToken: "{{refreshToken}}" }, tests: ["pm.response.to.have.status(401);"] }),
];
const col = {
  info: { name: "AgentSphere API (executable)", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
  auth: { type: "bearer", bearer: [{ key: "token", value: "{{accessToken}}", type: "string" }] },
  variable: ["baseUrl", "tenantSlug", "email", "password", "accessToken", "refreshToken", "agentId", "agentName"].map((key) => ({ key, value: "" })),
  item: items,
};
writeFileSync("docs/api/agentsphere.newman.postman_collection.json", JSON.stringify(col, null, 1));
console.log(`newman collection: ${items.length} requests`);
