"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Async, btn2Cls, btnCls, Card, ErrorNote, H1 } from "../../../components/ui";
import { api, getSession } from "../../../lib/api";
import { can } from "../../../lib/nav";

export default function Approvals() {
  const qc = useQueryClient();
  const [role, setRole] = useState<any>(); useEffect(() => setRole(getSession()?.role), []);
  const q = useQuery({ queryKey: ["approvals"], queryFn: () => api("/v1/approvals"), refetchInterval: 5000 });
  const decide = useMutation({ mutationFn: ({ id, decision }: { id: string; decision: string }) => api(`/v1/approvals/${id}/decision`, { body: { decision } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["approvals"] }) });
  return (
    <>
      <H1>Approval inbox</H1>
      <ErrorNote error={decide.error} />
      <Async q={q} empty={(d: any) => d.items.length === 0}>{(d: any) => (
        <ul className="space-y-3" aria-label="Pending approvals">
          {d.items.map((x: any) => (
            <li key={x.id}><Card>
              <p><strong>{x.agent.name}</strong> — {x.input}</p>
              <p className="text-sm text-slate-700">{x.approvalEvents[0]?.reason}</p>
              {can.approve(role) ? (
                <div className="mt-2 flex gap-2">
                  <button className={btnCls} onClick={() => decide.mutate({ id: x.id, decision: "APPROVED" })} disabled={decide.isPending}>Approve</button>
                  <button className={btn2Cls} onClick={() => decide.mutate({ id: x.id, decision: "REJECTED" })} disabled={decide.isPending}>Reject</button>
                </div>) : <p className="text-sm">Read-only for your role.</p>}
            </Card></li>))}
        </ul>)}</Async>
    </>
  );
}
