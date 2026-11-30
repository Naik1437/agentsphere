"use client";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { API, Role, Session } from "../lib/api";
import { loginSchema } from "../lib/schemas";
import { btnCls, ErrorNote, Field, inputCls } from "./ui";

export function LoginForm({ onSuccess }: { onSuccess: (s: Session) => void }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const login = useMutation({
    mutationFn: async (v: unknown) => {
      const r = await fetch(`${API}/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(v) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b?.error?.message ?? "Login failed");
      return { accessToken: b.accessToken as string, refreshToken: b.refreshToken as string, role: b.role as Role };
    },
    onSuccess,
  });

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const parsed = loginSchema.safeParse(data);
    if (!parsed.success) { setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]))); return; }
    setErrors({});
    login.mutate(parsed.data);
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Sign in">
      <Field label="Tenant" error={errors.tenantSlug}>{(id, d) => <input id={id} name="tenantSlug" autoComplete="organization" aria-invalid={!!errors.tenantSlug} aria-describedby={d} className={inputCls} />}</Field>
      <Field label="Email" error={errors.email}>{(id, d) => <input id={id} name="email" type="email" autoComplete="username" aria-invalid={!!errors.email} aria-describedby={d} className={inputCls} />}</Field>
      <Field label="Password" error={errors.password}>{(id, d) => <input id={id} name="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} aria-describedby={d} className={inputCls} />}</Field>
      <ErrorNote error={login.error} />
      <button className={btnCls} disabled={login.isPending}>{login.isPending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
