"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { loginSchema } from "../lib/schemas";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4009";

export default function Home() {
  const [token, setToken] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const ready = useQuery({ queryKey: ["ready"], queryFn: async () => (await fetch(`${API}/ready`)).json(), refetchInterval: 15000 });
  const login = useMutation({
    mutationFn: async (v: unknown) => {
      const r = await fetch(`${API}/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(v) });
      const b = await r.json();
      if (!r.ok) throw new Error(b?.error?.message ?? "Login failed");
      return b as { accessToken: string; role: string };
    },
    onSuccess: (d) => setToken(d.accessToken),
  });
  const me = useQuery({ queryKey: ["me", token], enabled: !!token, queryFn: async () => (await fetch(`${API}/v1/auth/me`, { headers: { Authorization: `Bearer ${token}` } })).json() });

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const parsed = loginSchema.safeParse(data);
    if (!parsed.success) { setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]))); return; }
    setErrors({});
    login.mutate(parsed.data);
  }

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="text-2xl font-semibold">AgentSphere</h1>
      <p className="mb-4 text-sm text-slate-600">Foundation build — API status: <span data-testid="api-status">{ready.isLoading ? "checking…" : ready.data?.status ?? "unreachable"}</span></p>
      {!token ? (
        <form onSubmit={onSubmit} className="space-y-3" noValidate>
          {(["tenantSlug", "email", "password"] as const).map((f) => (
            <div key={f}>
              <label htmlFor={f} className="block text-sm font-medium">{f === "tenantSlug" ? "Tenant" : f[0].toUpperCase() + f.slice(1)}</label>
              <input id={f} name={f} type={f === "password" ? "password" : "text"} aria-invalid={!!errors[f]} className="w-full rounded border p-2" />
              {errors[f] && <p role="alert" className="text-sm text-red-700">{errors[f]}</p>}
            </div>
          ))}
          {login.isError && <p role="alert" className="text-sm text-red-700">{(login.error as Error).message}</p>}
          <button disabled={login.isPending} className="rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-50">{login.isPending ? "Signing in…" : "Sign in"}</button>
        </form>
      ) : (
        <pre className="rounded bg-white p-3 text-xs">{JSON.stringify(me.data ?? "loading", null, 2)}</pre>
      )}
    </main>
  );
}
