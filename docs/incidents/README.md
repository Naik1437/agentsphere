# Incident simulations and RCAs (A15)

All five incidents are **controlled simulations** reproduced by `apps/api/test/incidents.test.ts` (run output: `evidence/phase2/incidents/run.txt`, structured evidence `inc-N.json`). They are not production incidents. INC-04 uses the live Qdrant + Ollama stack; INC-01/02/03/05 drive the engine with a scripted model so the fault is deterministic.

Common prevention controls: atomic quota reservation, bounded steps/tokens/time, tool allowlist + schema validation + approval gate, tenant id derived only from the credential, append-only audit log, `/metrics` and `/v1/admin/anomalies` detection feeds, tenant suspend kill-switch.

## INC-01 Token-cost spike

**Symptom:** A faulty prompt makes every model call burn ~900 tokens; six runs in minutes.

**Root cause:** No per-tenant ceiling was set on the platform default (100k tokens/day), and no alert watched hourly tokens.

**Evidence:**
```json
{
 "incident": "INC-01 token-cost spike",
 "detected": {
  "tokensLastHour": 33103,
  "threshold": 5000
 },
 "contained": {
  "cancelled": 1,
  "creationStatus": 423
 },
 "recovered": "resume + per-day token limit",
 "regression": "createExecution -> 429 quota_exceeded"
}
```

**Prevention:** Add alerting on `/v1/admin/anomalies` and `api_tokens_last_hour`; per-plan limits (subscription change sets them); monthly simulated spend cap; suspend as the emergency brake.

## INC-02 Runaway agent loop

**Symptom:** The model keeps requesting the same tool and never emits a final answer.

**Root cause:** The loop relies on the model to terminate; without a bound it would run until the budget or timeout.

**Evidence:**
```json
{
 "incident": "INC-02 runaway loop",
 "stoppedBy": "max_steps_exceeded",
 "stepCount": 5,
 "maxSteps": 5,
 "modelCalls": 0,
 "toolCalls": 2,
 "recovered": "next run SUCCEEDED"
}
```

**Prevention:** Hard `maxSteps` per agent, per-run token budget, wall-clock deadline, FAILED+audit event, metrics gauge on FAILED runs.

## INC-03 Provider outage

**Symptom:** Ollama/gateway unreachable; model calls throw.

**Root cause:** A single provider is a dependency of every run. The gateway falls back to the labeled mock only when allowed; the engine itself must fail cleanly if the call fails.

**Evidence:**
```json
{
 "incident": "INC-03 provider outage",
 "failedWith": "provider_unavailable",
 "tokensCharged": 0,
 "reservationReleased": true,
 "recovered": "run SUCCEEDED after provider returned"
}
```

**Prevention:** Provider errors map to `provider_unavailable` (no charge, reservation released); gateway has bounded retry + labeled fallback; operators resubmit after recovery. Gap: no automatic multi-provider routing or circuit breaker.

## INC-04 Cross-tenant retrieval

**Symptom:** If the retrieval endpoint trusted a tenant id supplied by the caller, tenant B could read tenant A's chunks (reproduced at the vector layer with a canary).

**Root cause:** The AI service trusts the tenant id sent by the API (internal, token-protected); safety therefore rests on the API always deriving it from the credential.

**Evidence:**
```json
{
 "incident": "INC-04 cross-tenant retrieval",
 "reproduced": "vector layer returns data when caller passes foreign tenant id",
 "detection": "canary sweep across tenants",
 "contained": "API derives tenant from credential; client tenant ids ignored",
 "regression": "attack with body/query/header tenant ids returns no canary"
}
```

**Prevention:** API derives tenant only from JWT/API key; per-tenant collections plus a mandatory tenantId payload filter and result re-check; canary sweep test; client-supplied ids ignored (regression test). Gap: no network policy preventing a compromised internal caller from calling the AI service directly.

## INC-05 Incorrect tool execution

**Symptom:** The model chooses `issue_refund` for the wrong order (A-1002 vs requested A-1001).

**Root cause:** Model output is untrusted; the refund tool is sensitive and the model's argument choice cannot be verified automatically.

**Evidence:**
```json
{
 "incident": "INC-05 incorrect tool execution",
 "detection": "Tool issue_refund requires approval: {\"orderId\":\"A-1002\"}",
 "contained": "rejected, 0 tool calls",
 "recovered": "approved correct call executed once",
 "regression": "invalid_tool_args blocks malformed order id"
}
```

**Prevention:** Approval gate shows the exact arguments next to the request; rejection prevents execution; schema patterns reject malformed ids; tool actions are idempotent (same key => one refund).
