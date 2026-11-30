"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { api, getSession, Session, setSession } from "../../lib/api";
import { navFor } from "../../lib/nav";

export default function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [session, setS] = useState<Session | null | undefined>(undefined);
  useEffect(() => { const s = getSession(); if (!s) router.replace("/"); setS(s); }, [router]);
  if (!session) return <p role="status" className="p-6">Loading…</p>;
  async function logout() {
    await api("/v1/auth/logout", { method: "POST", body: { refreshToken: session!.refreshToken } }).catch(() => undefined);
    setSession(null); router.replace("/");
  }
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:bg-white focus:p-2">Skip to content</a>
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 p-3">
          <span className="font-semibold">AgentSphere</span>
          <nav aria-label="Main" className="flex flex-1 flex-wrap gap-1">
            {navFor(session.role).map((n) => (
              <Link key={n.href} href={n.href} aria-current={path.startsWith(n.href) ? "page" : undefined}
                className={`rounded px-2 py-1 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 ${path.startsWith(n.href) ? "bg-slate-900 text-white" : "hover:bg-slate-100"}`}>{n.label}</Link>))}
          </nav>
          <span data-testid="role" className="rounded bg-slate-100 px-2 py-1 text-xs">{session.role}</span>
          <button onClick={logout} className="rounded border px-2 py-1 text-sm hover:bg-slate-100">Sign out</button>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl p-4">{children}</main>
    </div>
  );
}
