"use client";
import type { UseQueryResult } from "@tanstack/react-query";
import { ReactNode, useId } from "react";

/** Loading / error / empty / data states for any query. */
export function Async<T>({ q, empty, children }: { q: UseQueryResult<T>; empty?: (d: T) => boolean; children: (d: T) => ReactNode }) {
  if (q.isLoading) return <p role="status" aria-live="polite" className="p-4 text-slate-600">Loading…</p>;
  if (q.isError) return (
    <div role="alert" className="rounded border border-red-300 bg-red-50 p-4 text-red-800">
      {(q.error as Error).message} <button className="ml-2 underline" onClick={() => q.refetch()}>Retry</button>
    </div>);
  if (q.data === undefined || (empty && empty(q.data))) return <p className="p-4 text-slate-600">Nothing here yet.</p>;
  return <>{children(q.data)}</>;
}

export function Field({ label, error, children }: { label: string; error?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="mb-3">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      {children(id, error ? `${id}-err` : undefined)}
      {error && <p id={`${id}-err`} role="alert" className="text-sm text-red-700">{error}</p>}
    </div>);
}
export const inputCls = "w-full rounded border border-slate-300 p-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600";
export const btnCls = "rounded bg-slate-900 px-3 py-2 text-sm text-white hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50";
export const btn2Cls = "rounded border border-slate-400 px-3 py-2 text-sm hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50";

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error as any;
  return <p role="alert" className="mb-2 rounded bg-red-50 p-2 text-sm text-red-800">{e.message}{e.details?.length ? ": " + e.details.map((d: any) => `${d.path} ${d.message}`).join("; ") : ""}</p>;
}

export function Pager({ total, limit, offset, onChange }: { total: number; limit: number; offset: number; onChange: (o: number) => void }) {
  return (
    <nav aria-label="Pagination" className="mt-3 flex items-center gap-3 text-sm">
      <button className={btn2Cls} disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>Previous</button>
      <span>{total === 0 ? 0 : offset + 1}–{Math.min(offset + limit, total)} of {total}</span>
      <button className={btn2Cls} disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>Next</button>
    </nav>);
}

const COLORS: Record<string, string> = { SUCCEEDED: "bg-green-100 text-green-900", INDEXED: "bg-green-100 text-green-900", FAILED: "bg-red-100 text-red-900", CANCELLED: "bg-slate-200 text-slate-800", WAITING_APPROVAL: "bg-amber-100 text-amber-900", RUNNING: "bg-blue-100 text-blue-900", QUEUED: "bg-slate-100 text-slate-800", PROCESSING: "bg-blue-100 text-blue-900", UPLOADED: "bg-slate-100 text-slate-800", APPROVED: "bg-green-100 text-green-900", DRAFT: "bg-amber-100 text-amber-900" };
export const Badge = ({ s }: { s: string }) => <span className={`rounded px-2 py-0.5 text-xs font-medium ${COLORS[s] ?? "bg-slate-100"}`}>{s.replace("_", " ")}</span>;

export const H1 = ({ children }: { children: ReactNode }) => <h1 className="mb-4 text-2xl font-semibold">{children}</h1>;
export const Card = ({ title, children }: { title?: string; children: ReactNode }) => <section className="mb-6 rounded border border-slate-200 bg-white p-4">{title && <h2 className="mb-3 text-lg font-medium">{title}</h2>}{children}</section>;
export const Table = ({ head, children, label }: { head: string[]; children: ReactNode; label: string }) => (
  <div className="overflow-x-auto"><table aria-label={label} className="w-full text-left text-sm"><thead><tr className="border-b">{head.map((h) => <th key={h} scope="col" className="p-2">{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>);
