"use client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Async, btn2Cls, Card, ErrorNote, Field, H1, inputCls } from "../../../components/ui";
import { api, getSession } from "../../../lib/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";

export default function Dashboard() {
  const qc = useQueryClient();
  const [role, setRole] = useState<string>(); useEffect(() => setRole(getSession()?.role), []);
  const tenant = useQuery({ queryKey: ["tenant"], queryFn: () => api("/v1/tenant") });
  const [orgName, setOrgName] = useState("");
  useEffect(() => { if (tenant.data) setOrgName(tenant.data.name); }, [tenant.data]);
  const rename = useMutation({ mutationFn: () => api("/v1/tenant", { method: "PATCH", body: { name: orgName } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["tenant"] }) });
  const me = useQuery({ queryKey: ["me"], queryFn: () => api("/v1/auth/me") });
  const usage = useQuery({ queryKey: ["usage", 7], queryFn: () => api("/v1/usage?days=7") });
  const approvals = useQuery({ queryKey: ["approvals"], queryFn: () => api("/v1/approvals"), retry: false });
  return (
    <>
      <H1>Dashboard</H1>
      <Card title="Your session"><Async q={me}>{(m: any) => <p>Role <strong>{m.role}</strong> · tenant <code>{m.tenantId}</code></p>}</Async></Card>
      <Card title="Organization">
        <Async q={tenant}>{(t: any) => (<>
          <p>Name: <strong data-testid="org-name">{t.name}</strong> · slug <code>{t.slug}</code>{t.suspended && <span className="ml-2 text-red-800">(suspended)</span>}</p>
          {role === "ORG_OWNER" && (
            <form className="mt-2" onSubmit={(e) => { e.preventDefault(); rename.mutate(); }}>
              <Field label="Rename organization">{(i) => <input id={i} required value={orgName} onChange={(e) => setOrgName(e.target.value)} className={inputCls} />}</Field>
              <ErrorNote error={rename.error} /><button className={btn2Cls}>Save name</button>
            </form>)}</>)}</Async>
      </Card>
      <Card title="Last 7 days">
        <Async q={usage}>{(u: any) => (
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-sm text-slate-600">Executions</dt><dd className="text-2xl">{u.totals.executions}</dd></div>
            <div><dt className="text-sm text-slate-600">Failed</dt><dd className="text-2xl">{u.totals.failed}</dd></div>
            <div><dt className="text-sm text-slate-600">Tokens</dt><dd className="text-2xl">{u.daily.reduce((a: number, d: any) => a + d.tokens, 0)}</dd></div>
            <div><dt className="text-sm text-slate-600">Plan (simulated)</dt><dd className="text-2xl">{u.subscription?.plan}</dd></div>
          </dl>)}</Async>
      </Card>
      {approvals.data && <Card title="Pending approvals"><p>{approvals.data.items.length} waiting</p></Card>}
    </>
  );
}
