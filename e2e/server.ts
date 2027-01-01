import { serve } from "@hono/node-server";
import { connect } from "@vento-estates/db";
import { resetTestDatabase, testUrls } from "@vento-estates/db/testing";
import { Hono } from "hono";
import { createApp } from "../apps/api/src/app.ts";
import { apiPort, siteUrl } from "./ports.ts";

// The real API on the e2e test database. Text messages stay in memory for the tests to read.
await resetTestDatabase("e2e");
const { db } = connect(testUrls("e2e").app);
const sent = new Map<string, string>();
let address = 0;

const app = new Hono();
app.get("/test-codes/:phone", (c) => c.json({ code: sent.get(c.req.param("phone")) ?? null }));
app.route(
  "/",
  createApp({
    db,
    env: { AUTH_SECRET: "test-secret-that-is-long-enough-to-use", WEB_ORIGINS: [siteUrl] },
    sms: { sendLoginCode: async (phone, code) => void sent.set(phone, code) },
    // A new address each time, or the sign-in limits would stop the tests.
    clientAddress: () => `10.0.${Math.floor(address / 250)}.${address++ % 250}`,
  }),
);
serve({ fetch: app.fetch, hostname: "127.0.0.1", port: apiPort });
