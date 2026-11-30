"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Async, btnCls, Card, ErrorNote, Field, H1, inputCls, Pager, Table } from "../../../components/ui";
import { api, getSession } from "../../../lib/api";
import { can } from "../../../lib/nav";

export default function Agents() {
  const qc = useQueryClient();
  const [role, setRole] = useState<any>();
  useEffect(() => setRole(getSession()?.role), []);
  const [q, setQ] = useState(""); const [offset, setOffset] = useState(0); const limit = 10;
  const list = useQuery({ queryKey: ["agents", q, offset], queryFn: () => api(`/v1/agents?limit=${limit}&offset=${offset}${q ? `&q=${encodeURIComponent(q)}` : ""}`) });
  const [name, setName] = useState(""); const [desc, setDesc] = useState("");
  const create = useMutation({ mutationFn: () => api("/v1/agents", { body: { name, description: desc || undefined } }), onSuccess: () => { setName(""); setDesc(""); qc.invalidateQueries({ queryKey: ["agents"] }); } });
  return (
    <>
      <H1>Agents</H1>
      {can.build(role) && (
        <Card title="New agent">
          <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <Field label="Name">{(id) => <input id={id} required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />}</Field>
            <Field label="Description">{(id) => <input id={id} value={desc} onChange={(e) => setDesc(e.target.value)} className={inputCls} />}</Field>
            <ErrorNote error={create.error} />
            <button className={btnCls} disabled={create.isPending}>Create agent</button>
          </form>
        </Card>)}
      <Card>
        <Field label="Filter by name">{(id) => <input id={id} value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} className={inputCls} />}</Field>
        <Async q={list} empty={(d: any) => d.items.length === 0}>{(d: any) => (<>
          <Table label="Agents" head={["Name", "Description", "Max steps"]}>
            {d.items.map((a: any) => <tr key={a.id} className="border-b"><td className="p-2"><Link className="text-blue-700 underline" href={`/agents/${a.id}`}>{a.name}</Link></td><td className="p-2">{a.description}</td><td className="p-2">{a.maxSteps}</td></tr>)}
          </Table>
          <Pager total={d.total} limit={limit} offset={offset} onChange={setOffset} /></>)}</Async>
      </Card>
    </>
  );
}
