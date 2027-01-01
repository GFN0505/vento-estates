import { serve } from "@hono/node-server";

/** Starts a server, and stops it cleanly when asked to. */
export function run(
  app: Pick<Parameters<typeof serve>[0], "fetch">,
  options: { hostname: string; port: number; name: string; close: () => Promise<void> },
) {
  const { hostname, port, name, close } = options;
  const server = serve({ fetch: app.fetch, hostname, port }, (info) => {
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
