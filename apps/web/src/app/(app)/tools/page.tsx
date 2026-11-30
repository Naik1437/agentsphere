"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Async, btnCls, Card, ErrorNote, Field, H1, inputCls, Pager, Table } from "../../../components/ui";
import { api, getSession } from "../../../lib/api";
import { can } from "../../../lib/nav";

const DEFAULT_SCHEMA = JSON.stringify({ type: "object", properties: { orderId: { type: "string", pattern: "^[A-Za-z0-9-]{1,20}$" } }, required: ["orderId"] }, null, 1);

export default function Tools() {
  const qc = useQueryClient();
  const [role, setRole] = useState<any>(); useEffect(() => setRole(getSession()?.role), []);
  const [offset, setOffset] = useState(0); const limit = 10;
  const list = useQuery({ queryKey: ["tools", offset], queryFn: () => api(`/v1/tools?limit=${limit}&offset=${offset}`) });
  const [f, setF] = useState({ name: "", description: "", schema: DEFAULT_SCHEMA, url: "http://ai:8009/v1/sandbox/orders/{orderId}", host: "ai", method: "GET", approval: false });
  const [local, setLocal] = useState("");
  const create = useMutation({
    mutationFn: async () => {
      let schema; try { schema = JSON.parse(f.schema); } catch { throw new Error("Schema must be valid JSON"); }
      return api("/v1/tools", { body: { name: f.name, description: f.description || undefined, schema, requiresApproval: f.approval, config: { kind: "http", method: f.method, urlTemplate: f.url, allowedHosts: [f.host] } } });
    },
    onSuccess: () => { setF({ ...f, name: "" }); setLocal(""); qc.invalidateQueries({ queryKey: ["tools"] }); },
  });
  const bump = useMutation({ mutationFn: async (id: string) => { const t = list.data.items.find((x: any) => x.id === id); return api(`/v1/tools/${id}/versions`, { body: { schema: t.schemaJson } }); }, onSuccess: () => qc.invalidateQueries({ queryKey: ["tools"] }) });
  return (
    <>
      <H1>Tool registry</H1>
      {can.build(role) && (
        <Card title="Register HTTP tool">
          <p className="mb-2 text-sm text-slate-600">Tools call only allowlisted hosts; private/loopback addresses are blocked server-side (SSRF guard).</p>
          <form onSubmit={(e) => { e.preventDefault(); setLocal(""); create.mutate(); }}>
            <Field label="Name (lowercase, underscores)">{(i) => <input id={i} required pattern="[a-z][a-z0-9_]{1,40}" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} />}</Field>
            <Field label="Description">{(i) => <input id={i} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={inputCls} />}</Field>
            <Field label="Argument schema (JSON)">{(i) => <textarea id={i} rows={5} value={f.schema} onChange={(e) => setF({ ...f, schema: e.target.value })} className={inputCls + " font-mono"} />}</Field>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="URL template">{(i) => <input id={i} value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} className={inputCls} />}</Field>
              <Field label="Allowed host">{(i) => <input id={i} value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} className={inputCls} />}</Field>
              <Field label="Method">{(i) => <select id={i} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} className={inputCls}><option>GET</option><option>POST</option></select>}</Field>
            </div>
            <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.approval} onChange={(e) => setF({ ...f, approval: e.target.checked })} />Requires human approval</label>
            <ErrorNote error={create.error} />{local}
            <button className={btnCls} disabled={create.isPending}>Register tool</button>
          </form>
        </Card>)}
      <Card>
        <Async q={list} empty={(d: any) => d.items.length === 0}>{(d: any) => (<>
          <Table label="Tools" head={["Name", "Schema version", "Approval", "Host", ""]}>
            {d.items.map((t: any) => <tr key={t.id} className="border-b"><td className="p-2">{t.name}</td><td className="p-2">v{t.schemaVersion}</td><td className="p-2">{t.requiresApproval ? "required" : "no"}</td><td className="p-2">{t.config?.allowedHosts?.join(", ")}</td>
              <td className="p-2">{can.build(role) && <button className="underline" onClick={() => bump.mutate(t.id)}>New schema version</button>}</td></tr>)}
          </Table><Pager total={d.total} limit={limit} offset={offset} onChange={setOffset} /></>)}</Async>
        <ErrorNote error={bump.error} />
      </Card>
    </>
  );
}
