import { loadStaffEnv } from "@vento-estates/config";
import { assertSafeRole, connect } from "@vento-estates/db";
import { clientAddressFrom } from "./client-address.ts";
import { run } from "./run.ts";
import { createStaffApp } from "./staff-app.ts";

// The server for our own staff. It runs apart from the API, with a different database role, so
// neither can do the other's work.
const env = loadStaffEnv(process.env);
const { db, close } = connect(env.PLATFORM_DATABASE_URL);
await assertSafeRole(db, "vento_platform");

const app = createStaffApp({
  db,
  origin: env.STAFF_ORIGIN,
  clientAddress: clientAddressFrom(env.TRUSTED_PROXY_COUNT),
});
run(app, { hostname: env.HOST, port: env.STAFF_PORT, name: "Staff server", close });
