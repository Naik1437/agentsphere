import type { Role } from "./api";
export interface NavItem { href: string; label: string }
const ALL: Record<string, NavItem> = {
  dashboard: { href: "/dashboard", label: "Dashboard" }, agents: { href: "/agents", label: "Agents" }, tools: { href: "/tools", label: "Tools" },
  knowledge: { href: "/knowledge", label: "Knowledge" }, executions: { href: "/executions", label: "Executions" }, approvals: { href: "/approvals", label: "Approvals" },
  usage: { href: "/usage", label: "Usage & billing" }, members: { href: "/members", label: "Members" }, audit: { href: "/audit", label: "Audit log" }, providers: { href: "/providers", label: "Providers" }, admin: { href: "/admin", label: "Platform admin" },
};
const BY_ROLE: Record<Role, string[]> = {
  ORG_OWNER: ["dashboard", "agents", "tools", "knowledge", "providers", "executions", "approvals", "usage", "members", "audit"],
  AI_BUILDER: ["dashboard", "agents", "tools", "knowledge", "providers", "executions", "usage"],
  WORKFLOW_OPERATOR: ["dashboard", "executions", "approvals", "providers", "usage"],
  AUDITOR: ["dashboard", "executions", "usage", "members", "audit"],
  PLATFORM_ADMIN: ["dashboard", "admin", "agents", "executions", "usage", "audit"],
};
export const navFor = (role: Role): NavItem[] => BY_ROLE[role].map((k) => ALL[k]);
// UI affordances only; the API enforces every one of these server-side.
export const can = {
  build: (r?: Role) => r === "ORG_OWNER" || r === "AI_BUILDER" || r === "PLATFORM_ADMIN",
  run: (r?: Role) => r === "ORG_OWNER" || r === "AI_BUILDER" || r === "WORKFLOW_OPERATOR" || r === "PLATFORM_ADMIN",
  owner: (r?: Role) => r === "ORG_OWNER" || r === "PLATFORM_ADMIN",
  approve: (r?: Role) => r === "ORG_OWNER" || r === "WORKFLOW_OPERATOR" || r === "PLATFORM_ADMIN",
};
