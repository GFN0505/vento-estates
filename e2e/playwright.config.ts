import { defineConfig, devices } from "@playwright/test";
import { apiUrl, sitePort, siteUrl } from "./ports.ts";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: siteUrl,
    viewport: { width: 360, height: 740 },
    hasTouch: true,
  },
  webServer: [
    { command: "node server.ts", url: `${apiUrl}/health`, reuseExistingServer: false },
    {
      // The built site, behind the same kind of proxy as production.
      command: `pnpm --filter @vento-estates/estate-admin exec vite preview --port ${sitePort}`,
      env: { API_URL: apiUrl },
      url: siteUrl,
      reuseExistingServer: false,
    },
  ],
});
