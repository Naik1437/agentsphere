import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { navFor, can } from "../lib/nav";
import { LoginForm } from "./LoginForm";
import { Async, Pager } from "./ui";
import { Step, WorkflowBuilder } from "./WorkflowBuilder";

const wrap = (ui: React.ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;

describe("LoginForm", () => {
  it("shows visible, accessible validation errors and does not call the API", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    render(wrap(<LoginForm onSuccess={() => {}} />));
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findAllByRole("alert")).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(f).not.toHaveBeenCalled();
  });
  it("submits valid credentials and reports success with the role", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ role: "AUDITOR" }), { status: 200 })));
    const ok = vi.fn();
    render(wrap(<LoginForm onSuccess={ok} />));
    await userEvent.type(screen.getByLabelText("Tenant"), "acme");
    await userEvent.type(screen.getByLabelText("Email"), "auditor@acme.test");
    await userEvent.type(screen.getByLabelText("Password"), "pw");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(ok).toHaveBeenCalled());
    expect(ok.mock.calls[0][0]).toEqual({ role: "AUDITOR" });
  });
  it("shows the server's safe error message on failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "Invalid credentials" } }), { status: 401 })));
    render(wrap(<LoginForm onSuccess={() => {}} />));
    await userEvent.type(screen.getByLabelText("Tenant"), "acme");
    await userEvent.type(screen.getByLabelText("Email"), "a@b.co");
    await userEvent.type(screen.getByLabelText("Password"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Invalid credentials")).toBeInTheDocument();
  });
});

describe("role navigation and capabilities", () => {
  it("each of the five roles gets its own menu", () => {
    const labels = (r: any) => navFor(r).map((n) => n.label);
    expect(labels("ORG_OWNER")).toContain("Members");
    expect(labels("AI_BUILDER")).toContain("Tools");
    for (const r of ["ORG_OWNER", "AI_BUILDER", "WORKFLOW_OPERATOR"]) expect(labels(r)).toContain("Providers");
    expect(labels("AUDITOR")).not.toContain("Providers");
    expect(labels("AI_BUILDER")).not.toContain("Approvals");
    expect(labels("WORKFLOW_OPERATOR")).toContain("Approvals");
    expect(labels("WORKFLOW_OPERATOR")).not.toContain("Agents");
    expect(labels("AUDITOR")).toContain("Audit log");
    expect(labels("AUDITOR")).not.toContain("Tools");
    expect(labels("PLATFORM_ADMIN")).toContain("Platform admin");
  });
  it("capability flags mirror server rules", () => {
    expect(can.build("AUDITOR")).toBe(false);
    expect(can.approve("AI_BUILDER")).toBe(false);
    expect(can.approve("WORKFLOW_OPERATOR")).toBe(true);
    expect(can.owner("ORG_OWNER")).toBe(true);
  });
});

function Probe({ fn }: { fn: () => Promise<any> }) {
  const [key] = useState(() => Math.random());
  const q = useQuery({ queryKey: ["p", key], queryFn: fn });
  return <Async q={q} empty={(d: any) => d.items.length === 0}>{(d: any) => <ul>{d.items.map((i: string) => <li key={i}>{i}</li>)}</ul>}</Async>;
}
describe("Async states", () => {
  it("loading, error with retry, empty and data", async () => {
    render(wrap(<Probe fn={() => new Promise(() => {})} />));
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    render(wrap(<Probe fn={async () => { throw new Error("boom"); }} />));
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    render(wrap(<Probe fn={async () => ({ items: [] })} />));
    expect(await screen.findByText("Nothing here yet.")).toBeInTheDocument();
    render(wrap(<Probe fn={async () => ({ items: ["alpha"] })} />));
    expect(await screen.findByText("alpha")).toBeInTheDocument();
  });
});

describe("Pager", () => {
  it("is keyboard operable and bounded", async () => {
    const on = vi.fn();
    render(<Pager total={25} limit={10} offset={0} onChange={on} />);
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await userEvent.tab(); // Previous is disabled, so focus lands on Next
    await userEvent.keyboard("{Enter}");
    expect(on).toHaveBeenCalledWith(10);
  });
});

describe("WorkflowBuilder", () => {
  function Host({ onChange }: { onChange?: (s: Step[]) => void }) {
    const [s, set] = useState<Step[]>([]);
    return <WorkflowBuilder steps={s} tools={["lookup_order"]} onChange={(n) => { set(n); onChange?.(n); }} />;
  }
  it("adds, reorders and removes structured steps; offers no free-form code step", async () => {
    const seen = vi.fn();
    render(<Host onChange={seen} />);
    expect(screen.queryByRole("button", { name: /shell|exec|code/i })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "+ retrieve" }));
    await userEvent.click(screen.getByRole("button", { name: "+ generate" }));
    await userEvent.click(screen.getByRole("button", { name: "Move step 2 up" }));
    expect(seen.mock.lastCall![0].map((x: Step) => x.type)).toEqual(["generate", "retrieve"]);
    await userEvent.click(screen.getByRole("button", { name: "Remove step 1" }));
    expect(seen.mock.lastCall![0].map((x: Step) => x.type)).toEqual(["retrieve"]);
  });
  it("tool steps only offer allowlisted tools; read-only hides controls", async () => {
    render(<WorkflowBuilder steps={[{ type: "tool", tool: "", args: {} }]} tools={["lookup_order"]} onChange={() => {}} readOnly />);
    expect(screen.getByRole("option", { name: "lookup_order" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  });
});
