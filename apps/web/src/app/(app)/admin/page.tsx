"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Async, btn2Cls, Card, ErrorNote, Field, H1, inputCls, Table } from "../../../components/ui";
import { api } from "../../../lib/api";

export default function Admin() {
  const qc = useQueryClient();
  const [threshold, setThreshold] = useState(5000);
  const q = useQuery({ queryKey: ["anomalies", threshold], queryFn: () => api(`/v1/admin/anomalies?threshold=${threshold}`) });
  const [f, setF] = useState({ slug: "", name: "", ownerEmail: "", ownerPassword: "" });
  const create = useMutation({ mutationFn: () => api("/v1/admin/tenants", { body: f }), onSuccess: () => { setF({ slug: "", name: "", ownerEmail: "", ownerPassword: "" }); qc.invalidateQueries({ queryKey: ["anomalies"] }); } });
  const rotate = useMutation({ mutationFn: () => api("/v1/admin/secrets/rotate", { method: "POST" }) });
  const act = useMutation({ mutationFn: ({ id, a }: { id: string; a: string }) => api(`/v1/admin/tenants/${id}/${a}`, { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["anomalies"] }) });
  return (
    <>
      <H1>Platform admin</H1>
      <Card title="Create tenant">
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <Field label="Slug (lowercase)">{(i) => <input id={i} required pattern="[a-z][a-z0-9-]{1,40}" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} className={inputCls} />}</Field>
          <Field label="Organization name">{(i) => <input id={i} required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} />}</Field>
          <Field label="Owner email">{(i) => <input id={i} type="email" required value={f.ownerEmail} onChange={(e) => setF({ ...f, ownerEmail: e.target.value })} className={inputCls} />}</Field>
          <Field label="Owner initial password (min 12)">{(i) => <input id={i} type="password" minLength={12} required value={f.ownerPassword} onChange={(e) => setF({ ...f, ownerPassword: e.target.value })} className={inputCls} />}</Field>
          <ErrorNote error={create.error} />
          <button className={btn2Cls}>Create tenant</button>
        </form>
      </Card>
      <Card title="Encryption key rotation">
        <p className="mb-2 text-sm text-slate-600">After setting a new ENCRYPTION_KEY (previous key in ENCRYPTION_KEY_PREVIOUS), re-encrypt stored secrets.</p>
        <button className={btn2Cls} onClick={() => rotate.mutate()}>Re-encrypt secrets with current key</button>
        <ErrorNote error={rotate.error} />
        {rotate.data && <p role="status" className="mt-2 text-sm">Rotated {rotate.data.rotated}, already current {rotate.data.alreadyCurrent} (key {rotate.data.currentKeyId}).</p>}
      </Card>
      <Card title="Token anomalies (last hour)">
        <Field label="Alert threshold (tokens/hour)">{(i) => <input id={i} type="number" min={1} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className={inputCls} />}</Field>
        <ErrorNote error={act.error} />
        <Async q={q} empty={(d: any) => d.items.length === 0}>{(d: any) => (
          <Table label="Tenants" head={["Tenant", "Tokens/hour", "Executions", "Anomalous", "Suspended", ""]}>
            {d.items.map((t: any) => <tr key={t.id} className="border-b"><td className="p-2">{t.slug}</td><td className="p-2">{t.tokens_last_hour}</td><td className="p-2">{t.executions}</td><td className="p-2">{t.anomalous ? "YES" : "no"}</td><td className="p-2">{t.suspended ? "yes" : "no"}</td>
              <td className="p-2"><button className={btn2Cls} onClick={() => act.mutate({ id: t.id, a: t.suspended ? "resume" : "suspend" })}>{t.suspended ? "Resume" : "Suspend"}</button></td></tr>)}
          </Table>)}</Async>
      </Card>
    </>
  );
}
