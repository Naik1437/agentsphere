"use client";
import { btn2Cls, inputCls } from "./ui";

export type Step = { type: "retrieve" | "generate" | "tool" | "approval" | "react"; [k: string]: any };
const TYPES: Step["type"][] = ["retrieve", "generate", "tool", "approval", "react"];

/** Structured (non-canvas) workflow builder: ordered steps with typed fields. No free-form code or shell steps exist. */
export function WorkflowBuilder({ steps, tools, onChange, readOnly }: { steps: Step[]; tools: string[]; onChange: (s: Step[]) => void; readOnly?: boolean }) {
  const set = (i: number, patch: object) => onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: number) => { const n = [...steps]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; onChange(n); };
  return (
    <div>
      <ol className="space-y-2" aria-label="Workflow steps">
        {steps.map((s, i) => (
          <li key={i} className="rounded border border-slate-300 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{i + 1}. {s.type}</span>
              {!readOnly && <>
                <button className={btn2Cls} aria-label={`Move step ${i + 1} up`} onClick={() => move(i, -1)}>↑</button>
                <button className={btn2Cls} aria-label={`Move step ${i + 1} down`} onClick={() => move(i, 1)}>↓</button>
                <button className={btn2Cls} aria-label={`Remove step ${i + 1}`} onClick={() => onChange(steps.filter((_, j) => j !== i))}>Remove</button></>}
            </div>
            {s.type === "tool" && (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <label className="text-sm">Tool
                  <select className={inputCls} disabled={readOnly} value={s.tool ?? ""} onChange={(e) => set(i, { tool: e.target.value })}>
                    <option value="">Select…</option>{tools.map((t) => <option key={t}>{t}</option>)}
                  </select></label>
                <label className="text-sm">Arguments (JSON; values may be $input or $last)
                  <input className={inputCls} disabled={readOnly} defaultValue={JSON.stringify(s.args ?? {})} onBlur={(e) => { try { set(i, { args: JSON.parse(e.target.value) }); } catch { /* keep previous */ } }} /></label>
              </div>)}
            {s.type === "generate" && <label className="mt-2 block text-sm">Instruction<input className={inputCls} disabled={readOnly} value={s.instruction ?? ""} onChange={(e) => set(i, { instruction: e.target.value })} /></label>}
            {s.type === "retrieve" && <label className="mt-2 block text-sm">Query (blank = user input)<input className={inputCls} disabled={readOnly} value={s.query ?? ""} onChange={(e) => set(i, { query: e.target.value || undefined })} /></label>}
            {s.type === "approval" && <label className="mt-2 block text-sm">Reason shown to approver<input className={inputCls} disabled={readOnly} value={s.reason ?? ""} onChange={(e) => set(i, { reason: e.target.value })} /></label>}
          </li>))}
        {steps.length === 0 && <li className="text-sm text-slate-600">No steps yet.</li>}
      </ol>
      {!readOnly && (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Add step">
          {TYPES.map((t) => <button key={t} className={btn2Cls} onClick={() => onChange([...steps, t === "tool" ? { type: t, tool: "", args: {} } : { type: t }])}>+ {t}</button>)}
        </div>)}
    </div>);
}
