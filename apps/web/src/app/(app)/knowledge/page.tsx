"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Async, Badge, btn2Cls, btnCls, Card, ErrorNote, Field, H1, inputCls, Pager, Table } from "../../../components/ui";
import { api, getSession } from "../../../lib/api";
import { can } from "../../../lib/nav";

const MAX = 5 * 1024 * 1024;
const toB64 = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(f); });

export default function Knowledge() {
  const qc = useQueryClient();
  const [role, setRole] = useState<any>(); useEffect(() => setRole(getSession()?.role), []);
  const sources = useQuery({ queryKey: ["sources"], queryFn: () => api("/v1/knowledge-sources") });
  const [status, setStatus] = useState(""); const [offset, setOffset] = useState(0); const limit = 10;
  const docs = useQuery({ queryKey: ["docs", status, offset], queryFn: () => api(`/v1/documents?limit=${limit}&offset=${offset}${status ? `&status=${status}` : ""}`), refetchInterval: 4000 });
  const jobs = useQuery({ queryKey: ["jobs"], queryFn: () => api("/v1/ingestion-jobs?limit=10"), refetchInterval: 4000 });
  const [srcName, setSrcName] = useState(""); const [srcId, setSrcId] = useState(""); const [fileErr, setFileErr] = useState("");
  const addSrc = useMutation({ mutationFn: () => api("/v1/knowledge-sources", { body: { name: srcName } }), onSuccess: () => { setSrcName(""); qc.invalidateQueries({ queryKey: ["sources"] }); } });
  const upload = useMutation({ mutationFn: async (f: File) => api("/v1/documents", { body: { sourceId: srcId || sources.data.items[0]?.id, filename: f.name, contentBase64: await toB64(f) } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["docs"] }) });
  const reindex = useMutation({ mutationFn: (id: string) => api(`/v1/documents/${id}/reindex`, { method: "POST" }), onSuccess: () => qc.invalidateQueries() });
  const retry = useMutation({ mutationFn: (id: string) => api(`/v1/ingestion-jobs/${id}/retry`, { method: "POST" }), onSuccess: () => qc.invalidateQueries() });
  const [query, setQuery] = useState("");
  const search = useMutation({ mutationFn: () => api("/v1/knowledge/search", { body: { query, k: 4 } }) });
  function pick(f?: File) {
    setFileErr("");
    if (!f) return;
    if (!/\.(txt|pdf|docx)$/i.test(f.name)) return setFileErr("Only .txt, .pdf and .docx files are allowed");
    if (f.size > MAX) return setFileErr("File exceeds 5 MB");
    upload.mutate(f);
  }
  return (
    <>
      <H1>Knowledge</H1>
      {can.build(role) && (
        <Card title="Upload">
          <Async q={sources} empty={() => false}>{(s: any) => (<>
            <Field label="Source">{(i) => <select id={i} value={srcId} onChange={(e) => setSrcId(e.target.value)} className={inputCls}>{s.items.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</Field>
            <Field label="Document (.txt, .pdf, .docx — max 5 MB)" error={fileErr}>{(i, d) => <input id={i} aria-describedby={d} type="file" accept=".txt,.pdf,.docx" onChange={(e) => pick(e.target.files?.[0])} className={inputCls} />}</Field></>)}</Async>
          <ErrorNote error={upload.error} />
          {upload.isPending && <p role="status">Uploading…</p>}
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); addSrc.mutate(); }}>
            <label className="sr-only" htmlFor="newsrc">New source name</label>
            <input id="newsrc" required placeholder="New source name" value={srcName} onChange={(e) => setSrcName(e.target.value)} className={inputCls} />
            <button className={btn2Cls}>Add source</button></form>
          <ErrorNote error={addSrc.error} />
        </Card>)}
      <Card title="Documents">
        <Field label="Status filter">{(i) => <select id={i} value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }} className={inputCls}><option value="">All</option>{["UPLOADED", "PROCESSING", "INDEXED", "FAILED"].map((s) => <option key={s}>{s}</option>)}</select>}</Field>
        <Async q={docs} empty={(d: any) => d.items.length === 0}>{(d: any) => (<>
          <Table label="Documents" head={["File", "Status", "Chunks", "Version", "Error", ""]}>
            {d.items.map((x: any) => <tr key={x.id} className="border-b"><td className="p-2">{x.filename}</td><td className="p-2"><Badge s={x.status} /></td><td className="p-2">{x.chunkCount}</td><td className="p-2">{x.indexVersion}</td><td className="p-2 text-red-800">{x.errorMessage}</td>
              <td className="p-2">{can.build(role) && <button className="underline" onClick={() => reindex.mutate(x.id)}>Re-index</button>}</td></tr>)}
          </Table><Pager total={d.total} limit={limit} offset={offset} onChange={setOffset} /></>)}</Async>
        <ErrorNote error={reindex.error} />
      </Card>
      <Card title="Ingestion jobs">
        <Async q={jobs} empty={(d: any) => d.items.length === 0}>{(d: any) => (
          <Table label="Ingestion jobs" head={["Document", "Status", "Attempts", "Error", ""]}>
            {d.items.map((j: any) => <tr key={j.id} className="border-b"><td className="p-2">{j.document.filename}</td><td className="p-2"><Badge s={j.status} /></td><td className="p-2">{j.attempts}</td><td className="p-2">{j.error}</td>
              <td className="p-2">{j.status === "FAILED" && can.build(role) && <button className="underline" onClick={() => retry.mutate(j.id)}>Retry</button>}</td></tr>)}
          </Table>)}</Async>
        <ErrorNote error={retry.error} />
      </Card>
      <Card title="Search (tenant-scoped)">
        <form onSubmit={(e) => { e.preventDefault(); search.mutate(); }} className="flex gap-2">
          <label className="sr-only" htmlFor="q">Query</label>
          <input id="q" required value={query} onChange={(e) => setQuery(e.target.value)} className={inputCls} /><button className={btnCls}>Search</button></form>
        <ErrorNote error={search.error} />
        <ul className="mt-2 space-y-2 text-sm">{search.data?.hits.map((h: any, i: number) => <li key={i} className="rounded border p-2"><span className="text-xs text-slate-600">score {h.score.toFixed(3)}</span><br />{h.text}</li>)}
          {search.data && search.data.hits.length === 0 && <li>No results.</li>}</ul>
      </Card>
    </>
  );
}
