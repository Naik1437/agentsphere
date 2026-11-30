"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Async, btn2Cls, btnCls, Card, ErrorNote, Field, H1, inputCls, Pager, Table } from "../../../components/ui";
import { api, getSession } from "../../../lib/api";
import { can } from "../../../lib/nav";

const ROLES = ["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR", "AUDITOR"];
export default function Members() {
  const qc = useQueryClient();
  const [role, setRole] = useState<any>(); useEffect(() => setRole(getSession()?.role), []);
  const [offset, setOffset] = useState(0); const limit = 10;
  const list = useQuery({ queryKey: ["members", offset], queryFn: () => api(`/v1/members?limit=${limit}&offset=${offset}`) });
  const [f, setF] = useState({ email: "", role: "AI_BUILDER", password: "" });
  const add = useMutation({ mutationFn: () => api("/v1/members", { body: f }), onSuccess: () => { setF({ email: "", role: "AI_BUILDER", password: "" }); qc.invalidateQueries({ queryKey: ["members"] }); } });
  const patch = useMutation({ mutationFn: ({ id, body }: { id: string; body: object }) => api(`/v1/members/${id}`, { method: "PATCH", body }), onSuccess: () => qc.invalidateQueries({ queryKey: ["members"] }) });
  return (
    <>
      <H1>Members</H1>
      {can.owner(role) && (
        <Card title="Add member">
          <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <Field label="Email">{(i) => <input id={i} type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={inputCls} />}</Field>
            <Field label="Role">{(i) => <select id={i} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} className={inputCls}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>}</Field>
            <Field label="Initial password (min 12 chars)">{(i) => <input id={i} type="password" minLength={12} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className={inputCls} />}</Field>
            <ErrorNote error={add.error} /><button className={btnCls}>Add member</button>
          </form>
        </Card>)}
      <Card>
        <ErrorNote error={patch.error} />
        <Async q={list} empty={(d: any) => d.items.length === 0}>{(d: any) => (<>
          <Table label="Members" head={["Email", "Role", "Active", ""]}>
            {d.items.map((m: any) => <tr key={m.id} className="border-b"><td className="p-2">{m.email}</td>
              <td className="p-2">{can.owner(role) ? <select aria-label={`Role for ${m.email}`} value={m.role} onChange={(e) => patch.mutate({ id: m.id, body: { role: e.target.value } })} className="rounded border p-1">{ROLES.map((r) => <option key={r}>{r}</option>)}</select> : m.role}</td>
              <td className="p-2">{m.active ? "yes" : "no"}</td>
              <td className="p-2">{can.owner(role) && <button className={btn2Cls} onClick={() => patch.mutate({ id: m.id, body: { active: !m.active } })}>{m.active ? "Deactivate" : "Reactivate"}</button>}</td></tr>)}
          </Table><Pager total={d.total} limit={limit} offset={offset} onChange={setOffset} /></>)}</Async>
      </Card>
    </>
  );
}
