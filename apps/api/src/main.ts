import { loadApiEnv } from "@vento-living/config";
import { assertSafeRole, connect } from "@vento-living/db";
import { createApp } from "./app.ts";
import { clientAddressFrom } from "./client-address.ts";
import { run } from "./run.ts";
import { consoleSms } from "./sms.ts";

const env = loadApiEnv(process.env);
const { db, close } = connect(env.DATABASE_URL);
await assertSafeRole(db, "vento_app");

const app = createApp({
  db,
  env,
  sms: consoleSms,
  clientAddress: clientAddressFrom(env.TRUSTED_PROXY_COUNT),
});
run(app, { hostname: env.HOST, port: env.PORT, name: "API", close });
