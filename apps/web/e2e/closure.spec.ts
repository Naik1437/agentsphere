import { expect, Page, test } from "@playwright/test";

const PW = process.env.SEED_PASSWORD!;
const API = process.env.E2E_API_URL ?? "http://localhost:4009";
async function login(page: Page, tenant: string, email: string) {
  await page.goto("/");
  await page.getByLabel("Tenant").fill(tenant);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("role")).toBeVisible();
}
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });

test("auth tokens are httpOnly cookies: invisible to JavaScript and absent from localStorage", async ({ page }) => {
  await login(page, "acme", "owner@acme.test");
  const cookies = await page.context().cookies();
  const at = cookies.find((c) => c.name === "as_at"), rt = cookies.find((c) => c.name === "as_rt");
  expect(at?.httpOnly).toBe(true);
  expect(rt?.httpOnly).toBe(true);
  expect(at?.sameSite).toBe("Strict");
  expect(rt?.path).toBe("/v1/auth");
  expect(await page.evaluate(() => document.cookie)).not.toContain("as_");
  const ls = await page.evaluate(() => JSON.stringify(localStorage));
  expect(ls).not.toMatch(/eyJ|accessToken|refreshToken/);
  await page.reload();
  await expect(page.getByTestId("role")).toHaveText("ORG_OWNER"); // session survives via cookie
});

test("tool configuration: builder registers an HTTP tool, unsafe URLs are refused, schema change needs a second approver", async ({ browser }) => {
  const b = await browser.newPage({ baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3009" });
  await login(b, "acme", "builder@acme.test");
  await nav(b).getByRole("link", { name: "Tools" }).click();
  const name = `e2e_tool_${Date.now().toString(36).replace(/[0-9]/g, "z")}`;
  // unsafe: private address is not allowlisted -> server-side SSRF validation error is shown
  await b.getByLabel("Name (lowercase, underscores)").fill(name);
  await b.getByLabel("URL template").fill("http://169.254.169.254/latest/{orderId}");
  await b.getByLabel("Allowed host").fill("evil.example");
  await b.getByRole("button", { name: "Register tool" }).click();
  await expect(b.getByRole("alert").filter({ hasText: /allowlist|unsafe|host/i })).toBeVisible();
  // safe: sandbox host
  await b.getByLabel("URL template").fill("http://ai:8009/v1/sandbox/orders/{orderId}");
  await b.getByLabel("Allowed host").fill("ai");
  await b.getByRole("button", { name: "Register tool" }).click();
  await b.getByLabel("Filter tools by name").fill(name);
  const row = b.getByRole("table", { name: "Tools" }).getByRole("row", { name: new RegExp(name) });
  await expect(row).toBeVisible();
  await expect(row).toContainText("v1");
  // propose a schema change as the builder
  await row.getByRole("button", { name: "Propose schema change" }).click();
  await b.getByRole("button", { name: "Submit proposal" }).click();
  const pending = b.getByRole("table", { name: "Schema proposals" }).getByRole("row", { name: new RegExp(name) });
  await expect(pending).toBeVisible();
  await expect(pending.getByRole("button", { name: "Approve" })).toHaveCount(0); // builder cannot approve
  // a different person (owner) approves
  const o = await browser.newPage({ baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3009" });
  await login(o, "acme", "owner@acme.test");
  await nav(o).getByRole("link", { name: "Tools" }).click();
  await o.getByLabel("Filter tools by name").fill(name);
  await o.getByRole("table", { name: "Schema proposals" }).getByRole("row", { name: new RegExp(name) }).getByRole("button", { name: "Approve" }).click();
  await expect(o.getByRole("table", { name: "Tools" }).getByRole("row", { name: new RegExp(name) })).toContainText("v2");
  await b.close(); await o.close();
});

test("execution trace: a real tool run shows its steps, output and tool actions", async ({ page, request }) => {
  const tok = async (email: string) => (await (await request.post(`${API}/v1/auth/login`, { data: { tenantSlug: "acme", email, password: PW } })).json()).accessToken;
  const h = { Authorization: `Bearer ${await tok("builder@acme.test")}` };
  const ag = await (await request.post(`${API}/v1/agents`, { headers: h, data: { name: `e2e-trace-${Date.now()}` } })).json();
  const tools = (await (await request.get(`${API}/v1/tools?limit=100&q=lookup_order`, { headers: h })).json()).items;
  await request.put(`${API}/v1/agents/${ag.id}/tools`, { headers: h, data: { toolIds: tools.map((t: any) => t.id) } });
  await request.patch(`${API}/v1/agents/${ag.id}`, { headers: h, data: { workflow: [{ type: "tool", tool: "lookup_order", args: { orderId: "A-1001" } }] } });
  const ex = await (await request.post(`${API}/v1/executions`, { headers: h, data: { agentId: ag.id, input: "trace me" } })).json();
  await login(page, "acme", "auditor@acme.test");
  await page.goto(`/executions/${ex.id}`);
  await expect(page.getByRole("heading", { name: "Execution trace" })).toBeVisible();
  await expect(page.getByText("SUCCEEDED").first()).toBeVisible({ timeout: 60_000 });
  const steps = page.getByRole("heading", { name: "Steps" }).locator("xpath=ancestor::section");
  await expect(steps).toContainText("tool");
  await expect(steps).toContainText("shipped"); // sandbox order lookup result
  const actions = page.getByRole("heading", { name: "Tool actions & approvals" }).locator("xpath=ancestor::section");
  await expect(actions).toContainText("lookup_order");
  await expect(actions).toContainText("done");
  await expect(page.getByRole("button", { name: "Cancel execution" })).toHaveCount(0); // finished runs offer no cancel; auditor is read-only
});

test("tenant workflows: platform admin creates a tenant; its owner signs in, renames the org and sees only its own data", async ({ browser }) => {
  const slug = "e2e" + Date.now().toString(36).replace(/[0-9]/g, "q");
  const a = await browser.newPage({ baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3009" });
  await login(a, "platform", "admin@platform.test");
  await nav(a).getByRole("link", { name: "Platform admin" }).click();
  await a.getByLabel("Slug (lowercase)").fill(slug);
  await a.getByLabel("Organization name").fill("E2E Org");
  await a.getByLabel("Owner email").fill(`owner@${slug}.test`);
  await a.getByLabel("Owner initial password (min 12)").fill("e2e-owner-password-1");
  await a.getByRole("button", { name: "Create tenant" }).click();
  await expect(a.getByRole("table", { name: "Tenants" })).toContainText(slug);
  const o = await browser.newPage({ baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3009" });
  await o.goto("/");
  await o.getByLabel("Tenant").fill(slug);
  await o.getByLabel("Email").fill(`owner@${slug}.test`);
  await o.getByLabel("Password").fill("e2e-owner-password-1");
  await o.getByRole("button", { name: "Sign in" }).click();
  await expect(o.getByTestId("org-name")).toHaveText("E2E Org");
  await o.getByLabel("Rename organization").fill("E2E Org Renamed");
  await o.getByRole("button", { name: "Save name" }).click();
  await expect(o.getByTestId("org-name")).toHaveText("E2E Org Renamed");
  await nav(o).getByRole("link", { name: "Agents" }).click();
  await expect(o.getByText("Nothing here yet.")).toBeVisible(); // none of the other tenants' agents
  await a.close(); await o.close();
});
