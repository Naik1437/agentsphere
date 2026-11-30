import { defineConfig } from "vitest/config";
export default defineConfig({
  // vite 8 transpiles with oxc; tsconfig has jsx: preserve (for Next), so override here
  oxc: { jsx: { runtime: "automatic" } },
  test: { environment: "jsdom", setupFiles: ["./vitest.setup.ts"], include: ["src/**/*.test.{ts,tsx}"], globals: true },
} as any);
