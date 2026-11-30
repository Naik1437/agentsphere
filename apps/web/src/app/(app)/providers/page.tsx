"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Async, Badge, btn2Cls, btnCls, Card, ErrorNote, Field, H1, inputCls, Table } from "../../../components/ui";
import { api, getSession } from "../../../lib/api";
import { can } from "../../../lib/nav";

export default function Providers() {
  const qc = useQueryClient();
  const [role, setRole] = useState<any>(); useEffect(() => setRole(getSession()?.role), []);
  const health = useQuery({ queryKey: ["prov-health"], queryFn: () => api("/v1/providers/health") });
  const list = useQuery({ queryKey: ["prov-cfg"], queryFn: () => api("/v1/provider-configs") });
  const [f, setF] = useState({ provider: "mock", model: "", secretValue: "" });
  const create = useMutation({
    mutationFn: async () => {
      let secretId: string | undefined;
      if (f.secretValue) secretId = (await api("/v1/secrets", { body: { name: `provider-${Date.now()}`, value: f.secretValue } })).id; // stored encrypted; never shown again
      return api("/v1/provider-configs", { body: { provider: f.provider, model: f.model, secretId } });
    },
    onSuccess: () => { setF({ provider: "mock", model: "", secretValue: "" }); qc.invalidateQueries({ queryKey: ["prov-cfg"] }); },
  });
  const [prompt, setPrompt] = useState("Say hello in five words.");
  const [cfgId, setCfgId] = useState("");
  const test = useMutation({ mutationFn: () => api("/v1/providers/generate", { body: { prompt, providerConfigId: cfgId || undefined, provider: "mock", maxTokens: 64 } }) });
  return (
    <>
      <H1>Model providers</H1>
      <Card title="Gateway health">
        <Async q={health}>{(h: any) => <p data-testid="provider-health">Ollama: <strong>{h.ollama?.status}</strong> · mock: <strong>{h.mock?.status}</strong>{h.ollama?.models && <> · models: {h.ollama.models.join(", ")}</>}</p>}</Async>
      </Card>
      {can.owner(role) && (
        <Card title="Add provider configuration">
          <p className="mb-2 text-sm text-slate-600">The selected provider and model are what the gateway actually calls. An optional API key is encrypted at rest and only sent, inside a signed internal request, when this configuration is used.</p>
          <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <Field label="Provider">{(i) => <select id={i} value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })} className={inputCls}><option value="mock">mock (deterministic)</option><option value="ollama">ollama (local)</option></select>}</Field>
            <Field label="Model name">{(i) => <input id={i} required value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} className={inputCls} placeholder="qwen2.5:1.5b" />}</Field>
            <Field label="API key (optional)">{(i) => <input id={i} type="password" autoComplete="off" value={f.secretValue} onChange={(e) => setF({ ...f, secretValue: e.target.value })} className={inputCls} />}</Field>
            <ErrorNote error={create.error} />
            <button className={btnCls} disabled={create.isPending}>Save configuration</button>
          </form>
        </Card>)}
      <Card title="Configurations">
        <Async q={list} empty={(d: any) => d.items.length === 0}>{(d: any) => (
          <Table label="Provider configurations" head={["Provider", "Model", "Secret", "Enabled", "Id"]}>
            {d.items.map((c: any) => <tr key={c.id} className="border-b"><td className="p-2">{c.provider}</td><td className="p-2">{c.model}</td><td className="p-2">{c.secretId ? "attached (encrypted)" : "none"}</td><td className="p-2"><Badge s={c.enabled ? "APPROVED" : "DRAFT"} /></td><td className="p-2"><code className="text-xs">{c.id.slice(0, 8)}</code></td></tr>)}
          </Table>)}</Async>
      </Card>
      {can.run(role) && (
        <Card title="Try a configuration">
          <Async q={list} empty={() => false}>{(d: any) => (
            <form onSubmit={(e) => { e.preventDefault(); test.mutate(); }}>
              <Field label="Configuration">{(i) => <select id={i} value={cfgId} onChange={(e) => setCfgId(e.target.value)} className={inputCls}><option value="">(none: default provider)</option>{d.items.map((c: any) => <option key={c.id} value={c.id}>{c.provider} / {c.model}</option>)}</select>}</Field>
              <Field label="Prompt">{(i) => <input id={i} required value={prompt} onChange={(e) => setPrompt(e.target.value)} className={inputCls} />}</Field>
              <ErrorNote error={test.error} />
              <button className={btn2Cls} disabled={test.isPending}>Run test prompt</button>
            </form>)}</Async>
          {test.data && <p role="status" data-testid="provider-result" className="mt-2 text-sm">Provider <strong>{test.data.provider}</strong> / model <strong>{test.data.model}</strong> ({test.data.mock ? "mock" : "real"}; {test.data.usage?.source} tokens): {test.data.text}</p>}
        </Card>)}
    </>
  );
}
