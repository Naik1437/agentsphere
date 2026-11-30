"use client";
import { useQuery } from "@tanstack/react-query";
import { Async, Card, H1 } from "../../../components/ui";
import { api } from "../../../lib/api";

export default function Dashboard() {
  const me = useQuery({ queryKey: ["me"], queryFn: () => api("/v1/auth/me") });
  const usage = useQuery({ queryKey: ["usage", 7], queryFn: () => api("/v1/usage?days=7") });
  const approvals = useQuery({ queryKey: ["approvals"], queryFn: () => api("/v1/approvals"), retry: false });
  return (
    <>
      <H1>Dashboard</H1>
      <Card title="Your session"><Async q={me}>{(m: any) => <p>Role <strong>{m.role}</strong> · tenant <code>{m.tenantId}</code></p>}</Async></Card>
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
