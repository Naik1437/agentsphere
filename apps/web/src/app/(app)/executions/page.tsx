"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Async, Badge, Card, Field, H1, inputCls, Pager, Table } from "../../../components/ui";
import { api } from "../../../lib/api";

export default function Executions() {
  const [status, setStatus] = useState(""); const [offset, setOffset] = useState(0); const limit = 10;
  const list = useQuery({ queryKey: ["execs", status, offset], queryFn: () => api(`/v1/executions?limit=${limit}&offset=${offset}${status ? `&status=${status}` : ""}`), refetchInterval: 5000 });
  return (
    <>
      <H1>Executions</H1>
      <Card>
        <Field label="Status filter">{(i) => <select id={i} value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }} className={inputCls}><option value="">All</option>{["QUEUED", "RUNNING", "WAITING_APPROVAL", "SUCCEEDED", "FAILED", "CANCELLED"].map((s) => <option key={s}>{s}</option>)}</select>}</Field>
        <Async q={list} empty={(d: any) => d.items.length === 0}>{(d: any) => (<>
          <Table label="Executions" head={["Agent", "Input", "Status", "Tokens", "Error", "Created"]}>
            {d.items.map((e: any) => <tr key={e.id} className="border-b"><td className="p-2"><Link className="text-blue-700 underline" href={`/executions/${e.id}`}>{e.agent.name}</Link></td><td className="max-w-xs truncate p-2">{e.input}</td><td className="p-2"><Badge s={e.status} /></td><td className="p-2">{e.tokensUsed}/{e.tokenBudget}</td><td className="p-2">{e.error}</td><td className="p-2">{new Date(e.createdAt).toLocaleString()}</td></tr>)}
          </Table><Pager total={d.total} limit={limit} offset={offset} onChange={setOffset} /></>)}</Async>
      </Card>
    </>
  );
}
