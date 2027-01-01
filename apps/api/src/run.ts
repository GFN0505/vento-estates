import { serve } from "@hono/node-server";

/** Starts a server, and stops it cleanly when asked to. */
export function run(
  app: Pick<Parameters<typeof serve>[0], "fetch">,
  options: { hostname: string; port: number; name: string; close: () => Promise<void> },
) {
  const { hostname, port, name, close } = options;
  // How long a request may take to arrive. Ours are small, so this is plenty on a slow phone.
  const serverOptions = { headersTimeout: 15_000, requestTimeout: 30_000 };
  const server = serve({ fetch: app.fetch, hostname, port, serverOptions }, (info) => {
    console.log(`${name} ready on port ${info.port}`);
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      server.close(async () => {
        await close();
        process.exit(0);
      });
    });
  }
}
