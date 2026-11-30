"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Async, btn2Cls, Card, ErrorNote, Field, H1, inputCls, Table } from "../../../components/ui";
import { api } from "../../../lib/api";

export default function Admin() {
  const qc = useQueryClient();
  const [threshold, setThreshold] = useState(5000);
  const q = useQuery({ queryKey: ["anomalies", threshold], queryFn: () => api(`/v1/admin/anomalies?threshold=${threshold}`) });
  const act = useMutation({ mutationFn: ({ id, a }: { id: string; a: string }) => api(`/v1/admin/tenants/${id}/${a}`, { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["anomalies"] }) });
  return (
    <>
      <H1>Platform admin</H1>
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
