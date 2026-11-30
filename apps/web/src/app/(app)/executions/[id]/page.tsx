"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Async, Badge, btn2Cls, Card, ErrorNote, H1 } from "../../../../components/ui";
import { api, getSession } from "../../../../lib/api";
import { can } from "../../../../lib/nav";

const ACTIVE = ["QUEUED", "RUNNING", "WAITING_APPROVAL"];
export default function ExecutionDetail() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [role, setRole] = useState<any>(); useEffect(() => setRole(getSession()?.role), []);
  const q = useQuery({ queryKey: ["exec", id], queryFn: () => api(`/v1/executions/${id}`), refetchInterval: (s) => (s.state.data && ACTIVE.includes(s.state.data.status) ? 2000 : false) });
  const cancel = useMutation({ mutationFn: () => api(`/v1/executions/${id}/cancel`, { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["exec", id] }) });
  return (
    <>
      <H1>Execution trace</H1>
      <Async q={q}>{(e: any) => (<>
        <Card>
          <p className="flex flex-wrap items-center gap-3"><Badge s={e.status} /><span>Tokens {e.tokensUsed}/{e.tokenBudget}</span><span>Steps {e.stepCount}</span><span>Simulated cost {e.costMicros} µ-units</span>{e.error && <span className="text-red-800">Error: {e.error}</span>}</p>
          <p className="mt-2"><strong>Input:</strong> {e.input}</p>
          {e.output && <p className="mt-2"><strong>Output:</strong> {e.output}</p>}
          {can.run(role) && ACTIVE.includes(e.status) && <button className={btn2Cls + " mt-2"} onClick={() => cancel.mutate()}>Cancel execution</button>}
          <ErrorNote error={cancel.error} />
        </Card>
        <Card title="Steps">
          <ol className="space-y-2">
            {(e.trace ?? []).map((t: any, i: number) => (
              <li key={i} className="rounded border p-2 text-sm">
                <strong>{t.type}</strong> {t.provider && <span className="text-xs">({t.provider}{t.mock ? ", mock" : ""}{t.fallback ? `, fallback from ${t.fallback}` : ""}; {t.usage?.source} tokens)</span>}
                {t.injectionSuspected && <span className="ml-2 rounded bg-amber-100 px-1 text-xs">possible prompt injection in retrieved text</span>}
                {t.hits && <ul className="ml-4 list-disc">{t.hits.map((h: any, j: number) => <li key={j}>{h.text} <em>({h.score?.toFixed(2)})</em></li>)}</ul>}
                {t.output && <pre className="whitespace-pre-wrap">{t.output}</pre>}
                {t.iterations && <ol className="ml-4 list-decimal">{t.iterations.map((it: any, j: number) => <li key={j}>{it.action} {it.tool} {it.result}</li>)}</ol>}
                {t.reason && <p>{t.reason}</p>}
              </li>))}
          </ol>
          {(e.trace ?? []).length === 0 && <p className="text-sm text-slate-600">No steps recorded yet.</p>}
        </Card>
        <Card title="Tool actions & approvals">
          <ul className="text-sm">{e.toolActions.map((t: any) => <li key={t.stepIdx}>{t.toolName}: {t.status} {JSON.stringify(t.output)}</li>)}
            {e.approvalEvents.map((a: any) => <li key={a.id}>approval {a.decision} {a.reason}</li>)}</ul>
        </Card></>)}</Async>
    </>
  );
}
