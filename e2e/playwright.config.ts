import { defineConfig, devices } from "@playwright/test";
import { apiUrl, sitePort, siteUrl, staffApiUrl, staffSitePort, staffSiteUrl } from "./ports.ts";

/** The built site, behind the same kind of proxy as production. */
const site = (name: string, port: number, url: string, api: string) => ({
  command: `pnpm --filter @vento-estates/${name} exec vite preview --port ${port}`,
  env: { API_URL: api },
  url,
  reuseExistingServer: false,
});

const firstAdmin = /first-admin\.spec\.ts/;
const internalAdmin = /internal-admin.*\.spec\.ts/;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 360, height: 740 },
    hasTouch: true,
  },
  projects: [
    {
      name: "estate-admin",
      testIgnore: [firstAdmin, internalAdmin],
      use: { baseURL: siteUrl },
    },
    // On its own first, because the command refuses once any admin has a passkey.
    { name: "first-admin", testMatch: firstAdmin, use: { baseURL: staffSiteUrl } },
    {
      name: "internal-admin",
      testMatch: internalAdmin,
      dependencies: ["first-admin"],
      use: { baseURL: staffSiteUrl },
    },
  ],
  webServer: [
    { command: "node server.ts", url: `${apiUrl}/health`, reuseExistingServer: false },
    site("estate-admin", sitePort, siteUrl, apiUrl),
    site("internal-admin", staffSitePort, staffSiteUrl, staffApiUrl),
  ],
});
