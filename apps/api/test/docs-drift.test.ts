import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import "../src/app"; // registers all routes on the shared routers
import { authRouter } from "../src/routes/auth";
import { apiRouter } from "../src/routes/resources";

function routesOf(router: any, prefix: string): string[] {
  return router.stack.filter((l: any) => l.route).flatMap((l: any) => Object.keys(l.route.methods).map((m) => `${m.toUpperCase()} ${prefix}${l.route.path}`.replace(/:(\w+)/g, "{$1}")));
}

describe("OpenAPI documents exactly the routes the code registers", () => {
  const spec = JSON.parse(readFileSync(path.join(__dirname, "..", "openapi.json"), "utf8"));
  const documented = new Set<string>(Object.entries<any>(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`)));
  const implemented = new Set<string>([...routesOf(authRouter, "/v1/auth"), ...routesOf(apiRouter, "/v1")]);
  for (const op of ["GET /health", "GET /ready", "GET /metrics"]) implemented.add(op); // registered directly on the app

  it("every implemented route is documented", () => {
    expect([...implemented].filter((r) => !documented.has(r)).sort()).toEqual([]);
  });
  it("every documented operation is implemented", () => {
    expect([...documented].filter((r) => !implemented.has(r)).sort()).toEqual([]);
  });
});
