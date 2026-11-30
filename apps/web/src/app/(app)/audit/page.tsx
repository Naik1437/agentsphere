"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Async, Card, H1, Pager, Table } from "../../../components/ui";
import { api } from "../../../lib/api";

export default function Audit() {
  const [offset, setOffset] = useState(0); const limit = 20;
  const q = useQuery({ queryKey: ["audit", offset], queryFn: () => api(`/v1/audit?limit=${limit}&offset=${offset}`) });
  return (
    <>
      <H1>Audit log</H1>
      <Card>
        <Async q={q} empty={(d: any) => d.items.length === 0}>{(d: any) => (<>
          <Table label="Audit log" head={["Time", "Action", "Actor", "Resource", "Request"]}>
            {d.items.map((a: any) => <tr key={a.id} className="border-b"><td className="p-2">{new Date(a.createdAt).toLocaleString()}</td><td className="p-2">{a.action}</td><td className="p-2">{a.actorId?.slice(0, 8)}</td><td className="p-2">{a.resource?.slice(0, 8)}</td><td className="p-2">{a.requestId?.slice(0, 8)}</td></tr>)}
          </Table>
          <Pager total={d.items.length < limit ? offset + d.items.length : offset + limit + 1} limit={limit} offset={offset} onChange={setOffset} /></>)}</Async>
      </Card>
    </>
  );
}
