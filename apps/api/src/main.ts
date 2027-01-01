import { serve } from "@hono/node-server";
import { loadApiEnv } from "@vento-estates/config";
import { assertSafeRole, connect } from "@vento-estates/db";
import { createApp } from "./app.ts";
import { clientAddressFrom } from "./client-address.ts";
import { consoleSms } from "./sms.ts";

const env = loadApiEnv(process.env);
const { db, close } = connect(env.DATABASE_URL);
await assertSafeRole(db);

const app = createApp({
  db,
  env,
  sms: consoleSms,
  clientAddress: clientAddressFrom(env.TRUSTED_PROXY_COUNT),
});
const server = serve({ fetch: app.fetch, hostname: env.HOST, port: env.PORT }, (info) => {
  console.log(`API ready on port ${info.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(async () => {
      await close();
      process.exit(0);
    });
  });
}
