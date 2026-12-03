import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // API integration files share a seeded Postgres/Redis instance. The key-rotation
    // and incident tests deliberately mutate global database state. Run files in
    // isolation; concurrency assertions inside individual tests still run concurrently.
    fileParallelism: false,
  },
});
