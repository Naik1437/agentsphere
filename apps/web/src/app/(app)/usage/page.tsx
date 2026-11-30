"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Async, btn2Cls, btnCls, Card, ErrorNote, Field, H1, inputCls } from "../../../components/ui";
import { api, getSession } from "../../../lib/api";
import { can } from "../../../lib/nav";

export default function Usage() {
  const qc = useQueryClient();
  const [role, setRole] = useState<any>(); useEffect(() => setRole(getSession()?.role), []);
  const usage = useQuery({ queryKey: ["usage", 14], queryFn: () => api("/v1/usage?days=14") });
  const sub = useQuery({ queryKey: ["sub"], queryFn: () => api("/v1/subscription") });
  const [lim, setLim] = useState({ maxExecutionsPerDay: 100, maxTokensPerDay: 100000, maxCostMicrosPerMonth: 0 });
  useEffect(() => { if (usage.data?.limits) setLim({ maxExecutionsPerDay: usage.data.limits.maxExecutionsPerDay, maxTokensPerDay: usage.data.limits.maxTokensPerDay, maxCostMicrosPerMonth: Number(usage.data.limits.maxCostMicrosPerMonth) }); }, [usage.data]);
  const saveLim = useMutation({ mutationFn: () => api("/v1/usage/limits", { method: "PUT", body: lim }), onSuccess: () => qc.invalidateQueries({ queryKey: ["usage"] }) });
  const change = useMutation({ mutationFn: (plan: string) => api("/v1/subscription/change", { body: { plan } }), onSuccess: () => qc.invalidateQueries() });
  return (
    <>
      <H1>Usage &amp; billing (simulated)</H1>
      <Card title="Tokens per day">
        <Async q={usage} empty={(d: any) => d.daily.length === 0}>{(u: any) => {
          const max = Math.max(1, ...u.daily.map((d: any) => d.tokens));
          return (<>
            <ul className="space-y-1" aria-label="Daily token usage">{u.daily.map((d: any) => (
              <li key={d.day} className="flex items-center gap-2 text-sm"><span className="w-24">{d.day}</span>
                <span role="img" aria-label={`${d.tokens} tokens`} className="h-3 rounded bg-blue-600" style={{ width: `${(d.tokens / max) * 60}%` }} /><span>{d.tokens}</span></li>))}</ul>
            <p className="mt-2 text-sm">Executions {u.totals.executions}, failed {u.totals.failed}. Simulated rate {u.rateMicrosPerToken} µ-units/token — no real charges.</p></>);
        }}</Async>
      </Card>
      <Card title="Subscription (simulation)">
        <Async q={sub}>{(s: any) => (<>
          <p>Current plan: <strong data-testid="plan">{s.subscription?.plan}</strong></p>
          <div className="mt-2 flex gap-2">{Object.entries(s.plans).map(([p, v]: any) => <button key={p} className={btn2Cls} disabled={!can.owner(role) || change.isPending} onClick={() => change.mutate(p)}>{p} (${v.usd}/mo, {v.maxTokensPerDay} tok/day)</button>)}</div>
          <ErrorNote error={change.error} />
          {!can.owner(role) && <p className="mt-1 text-sm text-slate-600">Only owners can change the plan.</p>}</>)}</Async>
      </Card>
      {can.owner(role) && (
        <Card title="Usage limits">
          <form onSubmit={(e) => { e.preventDefault(); saveLim.mutate(); }}>
            <Field label="Max executions per day">{(i) => <input id={i} type="number" min={0} value={lim.maxExecutionsPerDay} onChange={(e) => setLim({ ...lim, maxExecutionsPerDay: Number(e.target.value) })} className={inputCls} />}</Field>
            <Field label="Max tokens per day">{(i) => <input id={i} type="number" min={0} value={lim.maxTokensPerDay} onChange={(e) => setLim({ ...lim, maxTokensPerDay: Number(e.target.value) })} className={inputCls} />}</Field>
            <Field label="Max simulated spend per month (µ-units, 0 = unlimited)">{(i) => <input id={i} type="number" min={0} value={lim.maxCostMicrosPerMonth} onChange={(e) => setLim({ ...lim, maxCostMicrosPerMonth: Number(e.target.value) })} className={inputCls} />}</Field>
            <ErrorNote error={saveLim.error} />
            <button className={btnCls}>Save limits</button>
          </form>
        </Card>)}
    </>
  );
}
