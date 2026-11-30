"use client";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LoginForm } from "../components/LoginForm";
import { API, getSession, setSession } from "../lib/api";

export default function Home() {
  const router = useRouter();
  const ready = useQuery({ queryKey: ["ready"], queryFn: async () => (await fetch(`${API}/ready`)).json(), refetchInterval: 15000 });
  useEffect(() => { if (getSession()) router.replace("/dashboard"); }, [router]);
  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="text-2xl font-semibold">AgentSphere</h1>
      <p className="mb-4 text-sm text-slate-600">API status: <span data-testid="api-status">{ready.isLoading ? "checking…" : ready.data?.status ?? "unreachable"}</span></p>
      <LoginForm onSuccess={(s) => { setSession(s); router.push("/dashboard"); }} />
    </main>
  );
}
