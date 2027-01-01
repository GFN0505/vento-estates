import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * The browser only ever talks to this site. `/api` is passed on to the staff server without the
 * prefix, and the `Origin` header is kept because that server checks it. Production needs the
 * same rule.
 */
const proxy = {
  "/api": {
    target: process.env.API_URL ?? "http://127.0.0.1:8788",
    rewrite: (path: string) => path.replace(/^\/api/, ""),
  },
};

/** The address must be the staff server's STAFF_ORIGIN. */
const port = Number(process.env.SITE_PORT ?? 5175);

export default defineConfig({
  plugins: [react()],
  // The icon and the light or dark setting, shared by both admin sites.
  publicDir: "../../packages/ui-web/public",
  server: { host: "localhost", port, strictPort: true, proxy },
  preview: { host: "localhost", port, strictPort: true, proxy },
});
