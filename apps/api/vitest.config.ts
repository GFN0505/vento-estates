import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: "./test/setup.ts",
    testTimeout: 15_000,
    // Each file has its own connections, and the database suite runs at the same time. PostgreSQL
    // allows 100 in all.
    maxWorkers: 6,
  },
});
