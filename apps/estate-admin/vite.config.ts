import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * The browser only ever talks to this site. `/api` is passed on without the prefix, and the
 * `Origin` header is kept because the API checks it. Production needs the same rule.
 */
const proxy = {
  "/api": {
    target: process.env.API_URL ?? "http://127.0.0.1:8787",
    rewrite: (path: string) => path.replace(/^\/api/, ""),
  },
};

/** The address must also be in the API's WEB_ORIGINS. */
const port = Number(process.env.SITE_PORT ?? 5173);

export default defineConfig({
  plugins: [react()],
  server: { host: "localhost", port, strictPort: true, proxy },
  preview: { host: "localhost", port, strictPort: true, proxy },
});
