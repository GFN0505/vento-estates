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

export default defineConfig({
  plugins: [react()],
  server: { host: "localhost", port: 5173, strictPort: true, proxy },
  preview: { host: "localhost", port: 5173, strictPort: true, proxy },
});
