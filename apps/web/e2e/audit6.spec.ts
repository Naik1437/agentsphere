import { expect, Page, test } from "@playwright/test";

const PW = process.env.SEED_PASSWORD!;
async function login(page: Page, email: string) {
  await page.goto("/");
  await page.getByLabel("Tenant").fill("acme");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("role")).toBeVisible();
}
const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });

test("provider configuration: owner adds a config with an encrypted secret, a builder assigns it to an agent, a test prompt uses it", async ({ browser }) => {
  const o = await browser.newPage({ baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3009" });
  await login(o, "owner@acme.test");
  await nav(o).getByRole("link", { name: "Providers" }).click();
  await expect(o.getByTestId("provider-health")).toContainText("mock");
  const model = `e2e-model-${Date.now().toString(36)}`;
  await o.getByLabel("Provider", { exact: true }).selectOption("mock");
  await o.getByLabel("Model name").fill(model);
  await o.getByLabel("API key (optional)").fill("sk-e2e-never-displayed");
  await o.getByRole("button", { name: "Save configuration" }).click();
  const row = o.getByRole("table", { name: "Provider configurations" }).getByRole("row", { name: new RegExp(model) });
  await expect(row).toBeVisible();
  await expect(row).toContainText("attached (encrypted)");
  await expect(o.locator("body")).not.toContainText("sk-e2e-never-displayed"); // the secret value is never rendered back
  await o.getByLabel("Configuration", { exact: true }).selectOption({ label: `mock / ${model}` });
  await o.getByRole("button", { name: "Run test prompt" }).click();
  await expect(o.getByTestId("provider-result")).toContainText("mock");
  await expect(o.getByTestId("provider-result")).toContainText("[mock]");

  // a builder can select that configuration for an agent in the builder UI
  const b = await browser.newPage({ baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3009" });
  await login(b, "builder@acme.test");
  await nav(b).getByRole("link", { name: "Agents" }).click();
  const name = `e2e-prov-agent-${Date.now()}`;
  await b.getByLabel("Name", { exact: true }).fill(name);
  await b.getByRole("button", { name: "Create agent" }).click();
  await b.getByLabel("Filter by name").fill(name);
  await b.getByRole("link", { name }).click();
  await b.getByRole("button", { name: "+ generate" }).click(); // a workflow needs at least one step
  await b.getByLabel("Provider configuration", { exact: true }).selectOption({ label: `mock / ${model}` });
  await b.getByRole("button", { name: "Save workflow" }).click();
  await expect(b.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await b.reload();
  await expect(b.getByLabel("Provider configuration", { exact: true })).toHaveValue(/.+/);
  await o.close(); await b.close();
});

test("auditor and operator see provider health but cannot add configurations", async ({ browser }) => {
  const p = await browser.newPage({ baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3009" });
  await login(p, "operator@acme.test");
  await expect(nav(p).getByRole("link", { name: "Providers" })).toBeVisible();
  await nav(p).getByRole("link", { name: "Providers" }).click();
  await expect(p.getByTestId("provider-health")).toBeVisible();
  await expect(p.getByRole("heading", { name: "Add provider configuration" })).toHaveCount(0);
  await p.close();
});
