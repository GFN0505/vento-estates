import type { RoleGiven } from "@vento-living/contracts";
import { connect } from "@vento-living/db";
import { createEstate, testPhone, testUrls } from "@vento-living/db/testing";
import type { EstateRole } from "@vento-living/domain";
import { afterAll, expect } from "vitest";
import { createApp } from "../src/app.ts";

const urls = testUrls("api");
export const main = connect(urls.app, { max: 6 });
export const platform = connect(urls.platform, { max: 4 });
export const origin = "http://localhost:5173";

export const sent = new Map<string, string>();
/** Asks for a code and returns what the person would then type in. */
export async function askForCode(phone: string, client = "mobile") {
  const asked = await call("POST", "/auth/code", { body: { phone } });
  expect(asked.status).toBe(200);
  return { requestId: asked.body.requestId as string, phone, code: sent.get(phone), client };
}
let address = 0;
export const app = createApp({
  db: main.db,
  env: { AUTH_SECRET: "test-secret-that-is-long-enough-to-use", WEB_ORIGINS: [origin] },
  sms: { sendLoginCode: async (phone, code) => void sent.set(phone, code) },
  clientAddress: (c) => c.req.header("x-test-address") ?? `10.0.0.${address++}`,
});

afterAll(() => Promise.all([main.close(), platform.close()]));

type CallOptions = {
  body?: unknown;
  token?: string;
  estateId?: string;
  headers?: Record<string, string>;
};
export async function call(method: string, path: string, options: CallOptions = {}) {
  const headers: Record<string, string> = { ...options.headers };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.estateId) headers["x-estate-id"] = options.estateId;
  const init: RequestInit = { method, headers };
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  const response = await app.request(path, init);
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: text ? JSON.parse(text) : null,
  };
}

export async function signIn(phone: string): Promise<string> {
  const verified = await call("POST", "/auth/verify", { body: await askForCode(phone) });
  expect(verified.status).toBe(200);
  return verified.body.token;
}

export async function newEstate() {
  const phone = testPhone();
  const { estateId } = await createEstate(platform.db, {
    name: "Palm Court",
    state: "Lagos",
    managementType: "association",
    principal: { fullName: "Owner Contact", phone },
  });
  return { estateId, phone, token: await signIn(phone) };
}

export type Member = { estateId: string; phone: string; token: string };

/** Gives a new person a role, then signs them in. */
export async function addPerson(by: { estateId: string; token: string }, role: EstateRole) {
  const phone = testPhone();
  const added = await call("POST", "/estate/roles", {
    ...by,
    body: { role, person: { fullName: `A ${role}`, phone } },
  });
  expect(added.status).toBe(201);
  const { personId, roleId } = added.body as RoleGiven;
  return { estateId: by.estateId, phone, token: await signIn(phone), personId, roleId };
}
