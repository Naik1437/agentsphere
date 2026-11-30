// Generates OpenAPI 3.0 + a Postman collection from one route table. Run: node scripts/gen-api-docs.mjs
import { mkdirSync, writeFileSync } from "node:fs";

const R = (method, path, summary, tag, roles, body, extra = {}) => ({ method, path, summary, tag, roles, body, ...extra });
const idp = (name = "id") => ({ name, in: "path", required: true, schema: { type: "string", format: "uuid" } });
const PAGE = [{ name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } }, { name: "offset", in: "query", schema: { type: "integer", minimum: 0 } }];
const Q = (n, s = { type: "string" }) => ({ name: n, in: "query", schema: s });

const routes = [
  R("post", "/v1/auth/login", "Log in (send header x-auth-mode: cookie for httpOnly cookie sessions; otherwise bearer tokens are returned)", "Auth", "public", { tenantSlug: "acme", email: "owner@acme.test", password: "<SEED_PASSWORD>" }, { noAuth: true }),
  R("post", "/v1/auth/refresh", "Rotate refresh token from body or httpOnly cookie (reuse revokes the family)", "Auth", "public", { refreshToken: "<token>" }, { noAuth: true }),
  R("post", "/v1/auth/logout", "Revoke refresh-token family", "Auth", "public", { refreshToken: "<token>" }, { noAuth: true }),
  R("get", "/v1/auth/me", "Current principal", "Auth", "any"),
  R("get", "/v1/tenant", "Own tenant", "Tenants", "all roles"),
  R("get", "/v1/tenants", "List tenants", "Tenants", "PLATFORM_ADMIN"),
  R("get", "/v1/members", "List members", "Members", "ORG_OWNER, AUDITOR", null, { params: PAGE }),
  R("post", "/v1/members", "Add member", "Members", "ORG_OWNER", { email: "new@acme.test", role: "AI_BUILDER", password: "a-long-password-1" }),
  R("patch", "/v1/members/{id}", "Change role / deactivate (revokes sessions)", "Members", "ORG_OWNER", { active: false }, { params: [idp()] }),
  R("get", "/v1/agents", "List agents (filter q, pagination)", "Agents", "all roles / scope agents:read", null, { params: [...PAGE, Q("q")] }),
  R("post", "/v1/agents", "Create agent", "Agents", "ORG_OWNER, AI_BUILDER", { name: "support-agent", maxSteps: 8 }),
  R("get", "/v1/agents/{id}", "Get agent", "Agents", "scope agents:read / roles", null, { params: [idp()] }),
  R("get", "/v1/agents/{id}/detail", "Agent with tools and prompt versions", "Agents", "all roles", null, { params: [idp()] }),
  R("patch", "/v1/agents/{id}", "Update agent / structured workflow", "Agents", "ORG_OWNER, AI_BUILDER", { workflow: [{ type: "retrieve" }, { type: "generate", instruction: "Answer briefly" }], maxSteps: 8 }, { params: [idp()] }),
  R("put", "/v1/agents/{id}/tools", "Set the agent's tool allowlist", "Agents", "ORG_OWNER, AI_BUILDER", { toolIds: ["<tool-uuid>"] }, { params: [idp()] }),
  R("get", "/v1/agents/{id}/prompts", "List prompt versions", "Prompt versions", "all roles", null, { params: [idp()] }),
  R("post", "/v1/agents/{id}/prompts", "Create immutable prompt version (DRAFT)", "Prompt versions", "ORG_OWNER, AI_BUILDER", { content: "You are a support agent." }, { params: [idp()] }),
  R("post", "/v1/agents/{id}/prompts/{version}/approve", "Approve (approver must differ from author)", "Prompt versions", "ORG_OWNER", null, { params: [idp(), { name: "version", in: "path", required: true, schema: { type: "integer" } }] }),
  R("post", "/v1/agents/{id}/prompts/{version}/activate", "Activate an APPROVED version", "Prompt versions", "ORG_OWNER, AI_BUILDER", null, { params: [idp(), { name: "version", in: "path", required: true, schema: { type: "integer" } }] }),
  R("get", "/v1/tools", "List tools", "Tool registry", "all roles", null, { params: [...PAGE, Q("q")] }),
  R("post", "/v1/tools", "Register HTTP tool (SSRF-checked URL, schema v1)", "Tool registry", "ORG_OWNER, AI_BUILDER", { name: "lookup_order", schema: { type: "object", properties: { orderId: { type: "string", pattern: "^[A-Za-z0-9-]{1,20}$" } }, required: ["orderId"] }, requiresApproval: false, config: { kind: "http", method: "GET", urlTemplate: "http://ai:8009/v1/sandbox/orders/{orderId}", allowedHosts: ["ai"] } }),
  R("get", "/v1/tools/{id}/versions", "Schema versions", "Tool registry", "all roles", null, { params: [idp()] }),
  R("post", "/v1/tools/{id}/versions", "Publish a new immutable schema version", "Tool registry", "ORG_OWNER, AI_BUILDER", { schema: { type: "object", properties: {} } }, { params: [idp()] }),
  R("get", "/v1/tool-proposals", "Pending/decided tool schema proposals", "Tool registry", "all roles", null, { params: [...PAGE, Q("status")] }),
  R("post", "/v1/tool-proposals/{id}/approve", "Approve a proposal (must differ from proposer); creates schema version n+1", "Tool registry", "ORG_OWNER", null, { params: [idp()] }),
  R("post", "/v1/tool-proposals/{id}/reject", "Reject a proposal", "Tool registry", "ORG_OWNER", null, { params: [idp()] }),
  R("patch", "/v1/tenant", "Rename own organization", "Tenants", "ORG_OWNER", { name: "Acme Synthetic Corp" }),
  R("post", "/v1/admin/tenants", "Create tenant with an owner", "Platform admin", "PLATFORM_ADMIN", { slug: "newco", name: "NewCo", ownerEmail: "owner@newco.test", ownerPassword: "a-long-password-1" }),
  R("post", "/v1/admin/secrets/rotate", "Re-encrypt all secrets under the current key", "Platform admin", "PLATFORM_ADMIN"),
  R("get", "/v1/knowledge-sources", "List knowledge sources", "Knowledge ingestion", "all roles / scope knowledge:read"),
  R("post", "/v1/knowledge-sources", "Create source", "Knowledge ingestion", "ORG_OWNER, AI_BUILDER", { name: "handbook" }),
  R("post", "/v1/documents", "Upload TXT/PDF/DOCX (base64, max 5 MB) and queue ingestion", "Knowledge ingestion", "ORG_OWNER, AI_BUILDER", { sourceId: "<uuid>", filename: "policy.txt", contentBase64: "<base64>" }),
  R("get", "/v1/documents", "List documents (status, sourceId, q filters)", "Knowledge ingestion", "all roles / scope knowledge:read", null, { params: [...PAGE, Q("status"), Q("q"), Q("sourceId")] }),
  R("get", "/v1/documents/{id}/chunks", "Chunks of a document", "Knowledge ingestion", "all roles / scope knowledge:read", null, { params: [idp(), ...PAGE] }),
  R("post", "/v1/documents/{id}/reindex", "Retry-safe re-index", "Knowledge ingestion", "ORG_OWNER, AI_BUILDER", null, { params: [idp()] }),
  R("get", "/v1/ingestion-jobs", "List ingestion jobs", "Knowledge ingestion", "all roles", null, { params: [...PAGE, Q("status")] }),
  R("post", "/v1/ingestion-jobs/{id}/retry", "Controlled recovery of a FAILED job", "Knowledge ingestion", "ORG_OWNER, AI_BUILDER", null, { params: [idp()] }),
  R("post", "/v1/knowledge/search", "Tenant-scoped semantic retrieval", "Retrieval", "all roles / scope knowledge:read", { query: "refund policy", k: 4 }),
  R("post", "/v1/executions", "Start an execution (atomic quota reservation; Idempotency-Key header supported)", "Executions", "ORG_OWNER, AI_BUILDER, WORKFLOW_OPERATOR", { agentId: "<uuid>", input: "What is the refund policy?", tokenBudget: 2000 }, { headers: [{ name: "Idempotency-Key", in: "header", schema: { type: "string" } }] }),
  R("get", "/v1/executions", "List executions", "Executions", "all roles / scope executions:read", null, { params: [...PAGE, Q("status"), Q("agentId")] }),
  R("get", "/v1/executions/{id}", "Execution with persisted trace", "Executions", "all roles / scope executions:read", null, { params: [idp()] }),
  R("post", "/v1/executions/{id}/cancel", "Cancel (race-safe)", "Executions", "ORG_OWNER, AI_BUILDER, WORKFLOW_OPERATOR", null, { params: [idp()] }),
  R("get", "/v1/approvals", "Pending approvals", "Approvals", "ORG_OWNER, WORKFLOW_OPERATOR, AUDITOR"),
  R("post", "/v1/approvals/{id}/decision", "Approve/reject (requester cannot self-approve)", "Approvals", "ORG_OWNER, WORKFLOW_OPERATOR", { decision: "APPROVED", reason: "verified" }, { params: [idp()] }),
  R("get", "/v1/usage", "Usage dashboard data", "Usage", "all roles / scope executions:read", null, { params: [Q("days", { type: "integer" })] }),
  R("put", "/v1/usage/limits", "Set limits", "Usage", "ORG_OWNER", { maxExecutionsPerDay: 100, maxTokensPerDay: 100000, maxCostMicrosPerMonth: 0 }),
  R("get", "/v1/subscription", "Subscription (simulated)", "Billing simulation", "all roles"),
  R("post", "/v1/subscription/change", "Change plan (simulation; no payment)", "Billing simulation", "ORG_OWNER", { plan: "PRO" }),
  R("get", "/v1/provider-configs", "List provider configs", "Providers", "all roles"),
  R("post", "/v1/provider-configs", "Configure provider (secret must belong to tenant)", "Providers", "ORG_OWNER", { provider: "ollama", model: "qwen2.5:1.5b" }),
  R("get", "/v1/providers/health", "Provider health (Ollama + mock)", "Providers", "all roles"),
  R("post", "/v1/providers/generate", "Generate text (real Ollama or mock; fallback labeled)", "Providers", "ORG_OWNER, AI_BUILDER, WORKFLOW_OPERATOR / scope providers:invoke", { prompt: "Say hi", provider: "ollama" }),
  R("post", "/v1/providers/generate/stream", "Server-sent events stream of tokens; final frame has usage (source: provider|estimate)", "Providers", "ORG_OWNER, AI_BUILDER, WORKFLOW_OPERATOR / scope providers:invoke", { prompt: "Say hi", provider: "ollama", maxTokens: 64 }, { sse: true }),
  R("post", "/v1/secrets", "Store encrypted secret (never returned)", "Security", "ORG_OWNER", { name: "provider-key", value: "secret-value" }),
  R("get", "/v1/secrets", "List secret names", "Security", "ORG_OWNER, AI_BUILDER, AUDITOR"),
  R("post", "/v1/api-keys", "Create scoped API key (shown once)", "Security", "ORG_OWNER", { name: "ci", scopes: ["agents:read"] }),
  R("delete", "/v1/api-keys/{id}", "Revoke API key", "Security", "ORG_OWNER", null, { params: [idp()] }),
  R("get", "/v1/audit", "Audit log", "Security", "ORG_OWNER, AUDITOR", null, { params: PAGE }),
  R("get", "/v1/admin/anomalies", "Token anomaly feed", "Platform admin", "PLATFORM_ADMIN", null, { params: [Q("threshold", { type: "integer" })] }),
  R("post", "/v1/admin/tenants/{id}/suspend", "Suspend tenant (cancels active runs)", "Platform admin", "PLATFORM_ADMIN", null, { params: [idp()] }),
  R("post", "/v1/admin/tenants/{id}/resume", "Resume tenant", "Platform admin", "PLATFORM_ADMIN", null, { params: [idp()] }),
  R("get", "/v1/admin/failed-jobs", "Failed jobs", "Platform admin", "PLATFORM_ADMIN"),
  R("get", "/health", "Liveness", "Operations", "public", null, { noAuth: true }),
  R("get", "/ready", "Readiness (postgres, redis)", "Operations", "public", null, { noAuth: true }),
  R("get", "/metrics", "Prometheus metrics", "Operations", "public (bind to private network in production)", null, { noAuth: true }),
];

const err = { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
const paths = {};
for (const r of routes) {
  paths[r.path] ??= {};
  paths[r.path][r.method] = {
    summary: r.summary, tags: [r.tag], description: `Allowed: ${r.roles}`,
    security: r.noAuth ? [] : [{ bearer: [] }, { apiKey: [] }],
    parameters: [...(r.params ?? []), ...(r.headers ?? [])],
    ...(r.body ? { requestBody: { required: true, content: { "application/json": { schema: { type: "object" }, example: r.body } } } } : {}),
    responses: { "200": r.sse ? { description: "text/event-stream", content: { "text/event-stream": { schema: { type: "string" } } } } : { description: "OK" }, "202": { description: "Accepted (queued)" }, "400": err, "401": err, "403": err, "404": err, "409": err, "429": err },
  };
}
// ---- response schemas (contract-tested against real responses in apps/api/test/contract.test.ts)
const S = {
  Page: { type: "object", required: ["items", "total", "limit", "offset"], properties: { total: { type: "integer" }, limit: { type: "integer" }, offset: { type: "integer" } } },
  Agent: { type: "object", required: ["id", "tenantId", "name", "maxSteps"], properties: { id: { type: "string" }, tenantId: { type: "string" }, name: { type: "string" }, description: { type: ["string", "null"] }, maxSteps: { type: "integer" }, workflow: { type: "array" }, providerConfigId: { type: ["string", "null"] } } },
  ExecutionSummary: { type: "object", required: ["id", "status", "tokensUsed", "tokenBudget"], properties: { id: { type: "string" }, status: { enum: ["QUEUED", "RUNNING", "WAITING_APPROVAL", "SUCCEEDED", "FAILED", "CANCELLED"] }, tokensUsed: { type: "integer" }, tokenBudget: { type: "integer" }, error: { type: ["string", "null"] } } },
  Execution: { type: "object", required: ["id", "status", "stepCount", "costMicros", "trace"], properties: { id: { type: "string" }, status: { enum: ["QUEUED", "RUNNING", "WAITING_APPROVAL", "SUCCEEDED", "FAILED", "CANCELLED"] }, stepCount: { type: "integer" }, costMicros: { type: "string" }, trace: { type: ["array", "null"] }, toolActions: { type: "array" }, approvalEvents: { type: "array" } } },
  Tool: { type: "object", required: ["id", "name", "schemaVersion", "requiresApproval", "config"], properties: { id: { type: "string" }, name: { type: "string" }, schemaVersion: { type: "integer" }, requiresApproval: { type: "boolean" }, config: { type: "object" } } },
  Usage: { type: "object", required: ["days", "daily", "totals", "simulated"], properties: { simulated: { const: true }, daily: { type: "array" }, totals: { type: "object" }, rateMicrosPerToken: { type: "integer" } } },
  GenerateResult: { type: "object", required: ["provider", "model", "mock", "text", "usage"], properties: { provider: { enum: ["ollama", "mock"] }, model: { type: "string" }, mock: { type: "boolean" }, text: { type: "string" }, fallback_from: { type: "string" }, usage: { type: "object", required: ["prompt_tokens", "completion_tokens", "source"], properties: { prompt_tokens: { type: "integer" }, completion_tokens: { type: "integer" }, source: { enum: ["provider", "estimate"] } } } } },
  ProviderConfig: { type: "object", required: ["id", "provider", "model", "enabled"], properties: { id: { type: "string" }, provider: { enum: ["ollama", "mock"] }, model: { type: "string" }, secretId: { type: ["string", "null"] }, enabled: { type: "boolean" } } },
  Ready: { type: "object", required: ["status", "checks"], properties: { status: { enum: ["ready", "not_ready"] }, checks: { type: "object" } } },
  SseFrame: { description: "Each SSE `data:` line is one JSON object: a token frame {token}, then exactly one terminal frame {done:true, provider, model, mock, usage:{prompt_tokens, completion_tokens, source}} or an {error} frame. If the client disconnects, the server settles the reserved quota with a conservative estimate.", oneOf: [{ type: "object", required: ["token"], properties: { token: { type: "string" } } }, { type: "object", required: ["done", "usage"], properties: { done: { const: true }, usage: { type: "object" } } }, { type: "object", required: ["error"], properties: { error: { type: "string" } } }] },
};
const ref = (n) => ({ $ref: `#/components/schemas/${n}` });
const list = (item) => ({ allOf: [ref("Page"), { type: "object", properties: { items: { type: "array", items: ref(item) } } }] });
const ok = (schema, desc = "OK") => ({ description: desc, content: { "application/json": { schema } } });
const R200 = {
  "get /v1/agents": ok(list("Agent")), "post /v1/agents": ok(ref("Agent"), "Created"), "get /v1/agents/{id}": ok(ref("Agent")),
  "get /v1/executions": ok(list("ExecutionSummary")), "get /v1/executions/{id}": ok(ref("Execution")),
  "get /v1/tools": ok(list("Tool")), "get /v1/usage": ok(ref("Usage")), "post /v1/providers/generate": ok(ref("GenerateResult")),
  "get /v1/provider-configs": ok({ type: "object", properties: { items: { type: "array", items: ref("ProviderConfig") } } }), "post /v1/provider-configs": ok(ref("ProviderConfig"), "Created"),
  "get /ready": ok(ref("Ready")),
};
for (const [k, v] of Object.entries(R200)) { const [m, p] = k.split(" "); if (paths[p]?.[m]) paths[p][m].responses["200"] = v; }
if (paths["/v1/providers/generate/stream"]) paths["/v1/providers/generate/stream"].post.responses["200"] = { description: "Server-sent events (text/event-stream). Quota is reserved before the provider is called (429 quota_exceeded otherwise).", content: { "text/event-stream": { schema: { type: "string" }, example: ["data: {\"token\": \"Hello\"}", "", "data: {\"done\": true, \"provider\": \"ollama\", \"model\": \"qwen2.5:1.5b\", \"mock\": false, \"usage\": {\"prompt_tokens\": 33, \"completion_tokens\": 4, \"source\": \"provider\"}}", ""].join(String.fromCharCode(10)) } }, "x-frames": ref("SseFrame") };
const spec = {
  openapi: "3.0.3",
  info: { title: "AgentSphere API", version: "0.2.0", description: "Multi-tenant AI agent platform. Tenant is always derived from the credential. Billing endpoints are simulations. Sandbox tool services are not real third parties." },
  servers: [{ url: "http://localhost:4009" }, { url: "https://localhost:8449/api" }],
  components: {
    securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" }, apiKey: { type: "apiKey", in: "header", name: "X-API-Key" } },
    schemas: { ...S, Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, requestId: { type: "string" }, details: { type: "array", items: { type: "object" } } } } } } },
  },
  paths,
};
mkdirSync("docs/api", { recursive: true });
writeFileSync("docs/api/openapi.json", JSON.stringify(spec, null, 1));
writeFileSync("apps/api/openapi.json", JSON.stringify(spec));

const folders = {};
for (const r of routes) {
  (folders[r.tag] ??= []).push({
    name: `${r.method.toUpperCase()} ${r.path}`,
    request: {
      method: r.method.toUpperCase(),
      header: [{ key: "Content-Type", value: "application/json" }, ...(r.headers ?? []).map((h) => ({ key: h.name, value: "{{$guid}}" }))],
      ...(r.noAuth ? { auth: { type: "noauth" } } : {}),
      url: { raw: `{{baseUrl}}${r.path.replace(/\{(\w+)\}/g, "{{$1}}")}`, host: ["{{baseUrl}}"], path: r.path.split("/").filter(Boolean).map((p) => p.replace(/\{(\w+)\}/g, "{{$1}}")) },
      ...(r.body ? { body: { mode: "raw", raw: JSON.stringify(r.body, null, 2) } } : {}),
      description: `${r.summary}. Allowed: ${r.roles}`,
    },
    ...(r.path === "/v1/auth/login" ? { event: [{ listen: "test", script: { type: "text/javascript", exec: ["const j = pm.response.json(); pm.collectionVariables.set('accessToken', j.accessToken); pm.collectionVariables.set('refreshToken', j.refreshToken);"] } }] } : {}),
  });
}
const pm = {
  info: { name: "AgentSphere API", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
  auth: { type: "bearer", bearer: [{ key: "token", value: "{{accessToken}}", type: "string" }] },
  variable: [{ key: "baseUrl", value: "http://localhost:4009" }, { key: "accessToken", value: "" }, { key: "refreshToken", value: "" }, { key: "id", value: "" }, { key: "version", value: "1" }],
  item: Object.entries(folders).map(([name, item]) => ({ name, item })),
};
writeFileSync("docs/api/agentsphere.postman_collection.json", JSON.stringify(pm, null, 1));
console.log(`routes documented: ${routes.length}`);
