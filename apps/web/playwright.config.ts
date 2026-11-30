import { defineConfig } from "@playwright/test";
// Runs against the running Compose stack (web :3009, API :4009). SEED_PASSWORD is read from the environment.
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  workers: 1,
  reporter: [["list"], ["json", { outputFile: "e2e-results.json" }]],
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3009", trace: "off", screenshot: "only-on-failure" },
});
