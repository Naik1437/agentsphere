import { expect, Page, test } from "@playwright/test";

const PW = process.env.SEED_PASSWORD!;
const API = process.env.E2E_API_URL ?? "http://localhost:4009";
const ACCOUNTS = {
  owner: ["acme", "owner@acme.test", "ORG_OWNER"],
  builder: ["acme", "builder@acme.test", "AI_BUILDER"],
  operator: ["acme", "operator@acme.test", "WORKFLOW_OPERATOR"],
  auditor: ["acme", "auditor@acme.test", "AUDITOR"],
  admin: ["platform", "admin@platform.test", "PLATFORM_ADMIN"],
} as const;

async function login(page: Page, who: keyof typeof ACCOUNTS) {
  const [tenant, email, role] = ACCOUNTS[who];
  await page.goto("/");
  await page.getByLabel("Tenant").fill(tenant);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("role")).toHaveText(role);
}
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });

test("login validation and wrong password are visible, safe errors", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await page.getByLabel("Tenant").fill("acme");
  await page.getByLabel("Email").fill("owner@acme.test");
  await page.getByLabel("Password").fill("definitely-wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid credentials")).toBeVisible();
});

test("ORG_OWNER: sees management menu, members, usage limits, can switch simulated plan", async ({ page }) => {
  await login(page, "owner");
  for (const l of ["Agents", "Tools", "Knowledge", "Approvals", "Members", "Audit log"]) await expect(nav(page).getByRole("link", { name: l })).toBeVisible();
  await nav(page).getByRole("link", { name: "Members" }).click();
  await expect(page.getByRole("heading", { name: "Add member" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Members" })).toContainText("builder@acme.test");
  await nav(page).getByRole("link", { name: "Usage & billing" }).click();
  await expect(page.getByRole("heading", { name: "Usage limits" })).toBeVisible();
  await page.getByRole("button", { name: /^PRO/ }).click();
  await expect(page.getByTestId("plan")).toHaveText("PRO");
});

test("AI_BUILDER: builds an agent with the structured workflow builder, versions a prompt; cannot approve prompts or see approvals", async ({ page }) => {
  await login(page, "builder");
  await expect(nav(page).getByRole("link", { name: "Approvals" })).toHaveCount(0);
  await nav(page).getByRole("link", { name: "Agents" }).click();
  const name = `e2e-agent-${Date.now()}`;
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create agent" }).click();
  await page.getByLabel("Filter by name").fill(name);
  await page.getByRole("link", { name }).click();
  await page.getByRole("button", { name: "+ retrieve" }).click();
  await page.getByRole("button", { name: "+ generate" }).click();
  await page.getByRole("button", { name: "Save workflow" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.getByLabel("New prompt version").fill("You are an e2e test agent.");
  await page.getByRole("button", { name: "Create version" }).click();
  await expect(page.getByText("v1")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0); // builders cannot approve
  await page.reload();
  await expect(page.getByRole("list", { name: "Workflow steps" })).toContainText("retrieve");
});

test("AI_BUILDER: knowledge upload shows client-side validation and a real ingestion result", async ({ page }) => {
  await login(page, "builder");
  await nav(page).getByRole("link", { name: "Knowledge" }).click();
  await page.setInputFiles('input[type="file"]', { name: "bad.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") });
  await expect(page.getByRole("alert").filter({ hasText: "Only .txt" })).toBeVisible();
  const fname = `e2e-${Date.now()}.txt`;
  await page.setInputFiles('input[type="file"]', { name: fname, mimeType: "text/plain", buffer: Buffer.from(`End to end note ${Date.now()}: warranty is twelve months.`) });
  const row = page.getByRole("table", { name: "Documents" }).getByRole("row", { name: new RegExp(fname) });
  await expect(row).toBeVisible();
  await expect(row).toContainText("INDEXED", { timeout: 60_000 });
});

test("WORKFLOW_OPERATOR: approval inbox lets them approve a paused execution; cannot see builder pages", async ({ page, request }) => {
  // set up a paused run through the API as the builder (unique input so leftovers from earlier runs cannot match)
  const refundInput = `e2e refund ${Date.now()}`;
  const tok = async (tenant: string, email: string) => (await (await request.post(`${API}/v1/auth/login`, { data: { tenantSlug: tenant, email, password: PW } })).json()).accessToken;
  const b = await tok("acme", "builder@acme.test");
  const h = { Authorization: `Bearer ${b}` };
  const ag = await (await request.post(`${API}/v1/agents`, { headers: h, data: { name: `e2e-appr-${Date.now()}` } })).json();
  const tools = (await (await request.get(`${API}/v1/tools?limit=100&q=issue_refund`, { headers: h })).json()).items.filter((t: any) => t.name === "issue_refund");
  await request.put(`${API}/v1/agents/${ag.id}/tools`, { headers: h, data: { toolIds: tools.map((t: any) => t.id) } });
  await request.patch(`${API}/v1/agents/${ag.id}`, { headers: h, data: { workflow: [{ type: "tool", tool: "issue_refund", args: { orderId: "A-1001" } }] } });
  const ex = await (await request.post(`${API}/v1/executions`, { headers: h, data: { agentId: ag.id, input: refundInput } })).json();
  await login(page, "operator");
  await expect(nav(page).getByRole("link", { name: "Agents" })).toHaveCount(0);
  await nav(page).getByRole("link", { name: "Approvals" }).click();
  const item = page.getByRole("list", { name: "Pending approvals" }).getByRole("listitem").filter({ hasText: refundInput });
  await expect(item).toBeVisible({ timeout: 30_000 });
  await expect(item).toContainText("A-1001");
  await item.getByRole("button", { name: "Approve" }).click();
  await expect(item).toHaveCount(0);
  await page.goto(`/executions/${ex.id}`);
  await expect(page.getByText("SUCCEEDED").first()).toBeVisible({ timeout: 60_000 });
});

test("AUDITOR: read-only — audit log visible, no create/approve controls", async ({ page }) => {
  await login(page, "auditor");
  await expect(nav(page).getByRole("link", { name: "Audit log" })).toBeVisible();
  await expect(nav(page).getByRole("link", { name: "Agents" })).toHaveCount(0);
  await nav(page).getByRole("link", { name: "Audit log" }).click();
  await expect(page.getByRole("table", { name: "Audit log" })).toContainText("auth.login");
  await nav(page).getByRole("link", { name: "Members" }).click();
  await expect(page.getByRole("heading", { name: "Add member" })).toHaveCount(0);
  await nav(page).getByRole("link", { name: "Usage & billing" }).click();
  await expect(page.getByRole("button", { name: /^PRO/ })).toBeDisabled();
});

test("PLATFORM_ADMIN: sees anomaly console; keyboard-only navigation reaches main content", async ({ page }) => {
  await login(page, "admin");
  await nav(page).getByRole("link", { name: "Platform admin" }).click();
  await expect(page.getByRole("table", { name: "Tenants" })).toContainText("acme");
  await page.goto("/dashboard");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeVisible();
});

test("session: sign out clears access to protected pages", async ({ page }) => {
  await login(page, "owner");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto("/agents");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});
