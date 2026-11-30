"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Async, Badge, btn2Cls, btnCls, Card, ErrorNote, Field, H1, inputCls } from "../../../../components/ui";
import { Step, WorkflowBuilder } from "../../../../components/WorkflowBuilder";
import { api, getSession } from "../../../../lib/api";
import { can } from "../../../../lib/nav";

export default function AgentDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [role, setRole] = useState<any>();
  useEffect(() => setRole(getSession()?.role), []);
  const agent = useQuery({ queryKey: ["agent", id], queryFn: () => api(`/v1/agents/${id}/detail`) });
  const provs = useQuery({ queryKey: ["prov-cfg"], queryFn: () => api("/v1/provider-configs") });
  const [provCfg, setProvCfg] = useState<string>("");
  const tools = useQuery({ queryKey: ["tools-all"], queryFn: () => api("/v1/tools?limit=100") });
  const [steps, setSteps] = useState<Step[]>([]);
  const [maxSteps, setMaxSteps] = useState(8);
  const [attached, setAttached] = useState<string[]>([]);
  const [prompt, setPrompt] = useState("");
  const [input, setInput] = useState(""); const [budget, setBudget] = useState(2000);
  const [msg, setMsg] = useState("");
  useEffect(() => { if (agent.data) { setSteps(agent.data.workflow ?? []); setMaxSteps(agent.data.maxSteps); setProvCfg(agent.data.providerConfigId ?? ""); setAttached(agent.data.agentTools.map((t: any) => t.tool.id)); } }, [agent.data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["agent", id] });
  const save = useMutation({ mutationFn: async () => { await api(`/v1/agents/${id}`, { method: "PATCH", body: { workflow: steps, maxSteps, providerConfigId: provCfg || null } }); await api(`/v1/agents/${id}/tools`, { method: "PUT", body: { toolIds: attached } }); }, onSuccess: () => { setMsg("Saved"); refresh(); } });
  const addPrompt = useMutation({ mutationFn: () => api(`/v1/agents/${id}/prompts`, { body: { content: prompt } }), onSuccess: () => { setPrompt(""); refresh(); } });
  const act = useMutation({ mutationFn: ({ v, a }: { v: number; a: string }) => api(`/v1/agents/${id}/prompts/${v}/${a}`, { method: "POST" }), onSuccess: refresh });
  const run = useMutation({ mutationFn: () => api("/v1/executions", { body: { agentId: id, input, tokenBudget: budget }, headers: { "Idempotency-Key": crypto.randomUUID() } }), onSuccess: (r: any) => router.push(`/executions/${r.id}`) });
  const names = (tools.data?.items ?? []).filter((t: any) => attached.includes(t.id)).map((t: any) => t.name);
  const edit = can.build(role);
  return (
    <>
      <Async q={agent}>{(a: any) => <H1>{a.name}</H1>}</Async>
      <Card title="Workflow (structured builder)">
        <WorkflowBuilder steps={steps} tools={names} onChange={setSteps} readOnly={!edit} />
        <Field label="Maximum steps (hard bound)">{(i) => <input id={i} type="number" min={1} max={50} value={maxSteps} disabled={!edit} onChange={(e) => setMaxSteps(Number(e.target.value))} className={inputCls} />}</Field>
        <Field label="Provider configuration">{(i) => <select id={i} disabled={!edit} value={provCfg} onChange={(e) => setProvCfg(e.target.value)} className={inputCls}><option value="">(default provider)</option>{(provs.data?.items ?? []).map((c: any) => <option key={c.id} value={c.id}>{c.provider} / {c.model}</option>)}</select>}</Field>
        <fieldset className="mb-3"><legend className="text-sm font-medium">Tool allowlist</legend>
          {(tools.data?.items ?? []).map((t: any) => (
            <label key={t.id} className="mr-4 inline-flex items-center gap-1 text-sm"><input type="checkbox" disabled={!edit} checked={attached.includes(t.id)} onChange={(e) => setAttached(e.target.checked ? [...attached, t.id] : attached.filter((x) => x !== t.id))} />{t.name}{t.requiresApproval && " (approval)"}</label>))}
        </fieldset>
        <ErrorNote error={save.error} />
        {msg && <p role="status" className="text-sm text-green-800">{msg}</p>}
        {edit && <button className={btnCls} onClick={() => save.mutate()} disabled={save.isPending}>Save workflow</button>}
      </Card>
      <Card title="Prompt versions (immutable)">
        <Async q={agent} empty={() => false}>{(a: any) => (
          <ul className="mb-3 space-y-2">
            {a.promptVersions.length === 0 && <li className="text-sm text-slate-600">No versions yet.</li>}
            {a.promptVersions.map((p: any) => (
              <li key={p.id} className="rounded border p-2 text-sm">
                <div className="flex flex-wrap items-center gap-2"><strong>v{p.version}</strong><Badge s={p.status} />{p.active && <Badge s="RUNNING" />}
                  {can.owner(role) && p.status === "DRAFT" && <button className={btn2Cls} onClick={() => act.mutate({ v: p.version, a: "approve" })}>Approve</button>}
                  {edit && p.status === "APPROVED" && !p.active && <button className={btn2Cls} onClick={() => act.mutate({ v: p.version, a: "activate" })}>Activate</button>}</div>
                <pre className="mt-1 whitespace-pre-wrap">{p.content}</pre></li>))}
          </ul>)}</Async>
        <ErrorNote error={act.error ?? addPrompt.error} />
        {edit && <form onSubmit={(e) => { e.preventDefault(); addPrompt.mutate(); }}>
          <Field label="New prompt version">{(i) => <textarea id={i} required rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} className={inputCls} />}</Field>
          <button className={btnCls}>Create version</button></form>}
        <p className="mt-2 text-xs text-slate-600">Approval must come from an owner other than the author (separation of duties).</p>
      </Card>
      {can.run(role) && (
        <Card title="Run agent">
          <form onSubmit={(e) => { e.preventDefault(); run.mutate(); }}>
            <Field label="Input">{(i) => <textarea id={i} required rows={2} value={input} onChange={(e) => setInput(e.target.value)} className={inputCls} />}</Field>
            <Field label="Token budget">{(i) => <input id={i} type="number" min={50} max={20000} value={budget} onChange={(e) => setBudget(Number(e.target.value))} className={inputCls} />}</Field>
            <ErrorNote error={run.error} />
            <button className={btnCls} disabled={run.isPending}>Run</button>
          </form>
        </Card>)}
    </>
  );
}
