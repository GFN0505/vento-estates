import { loadApiEnv } from "@vento-estates/config";
import { connect, createEstate } from "@vento-estates/db";
import { testPhone, testUrls } from "@vento-estates/db/testing";
import type { EstateRole } from "@vento-estates/domain";
import pg from "pg";
import { afterAll, describe, expect, test } from "vitest";
import { createApp } from "../src/app.ts";

const urls = testUrls("api");
const main = connect(urls.app);
const platform = connect(urls.platform);
const origin = "http://localhost:5173";

const sent = new Map<string, string>();
/** Asks for a code and returns what the person would then type in. */
async function askForCode(phone: string, client = "mobile") {
  const asked = await call("POST", "/auth/code", { body: { phone } });
  expect(asked.status).toBe(200);
  return { requestId: asked.body.requestId as string, phone, code: sent.get(phone), client };
}
let address = 0;
const app = createApp({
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
async function call(method: string, path: string, options: CallOptions = {}) {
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

async function signIn(phone: string): Promise<string> {
  const verified = await call("POST", "/auth/verify", { body: await askForCode(phone) });
  expect(verified.status).toBe(200);
  return verified.body.token;
}

async function newEstate() {
  const phone = testPhone();
  const { estateId } = await createEstate(platform.db, {
    name: "Palm Court",
    state: "Lagos",
    managementType: "association",
    principal: { fullName: "Owner Contact", phone },
  });
  return { estateId, phone, token: await signIn(phone) };
}

async function addPerson(by: { estateId: string; token: string }, role: EstateRole) {
  const phone = testPhone();
  const added = await call("POST", "/estate/people", {
    ...by,
    body: { fullName: `A ${role}`, phone, role },
  });
  expect(added.status).toBe(201);
  return { estateId: by.estateId, phone, token: await signIn(phone), ...added.body } as {
    estateId: string;
    phone: string;
    token: string;
    personId: string;
    roleId: string;
  };
}

describe("sign-in", () => {
  test("unknown numbers get the same answer and no message", async () => {
    const { phone } = await newEstate();
    const unknown = testPhone();
    const known = await call("POST", "/auth/code", { body: { phone } });
    const other = await call("POST", "/auth/code", { body: { phone: unknown } });
    expect(other.status).toBe(known.status);
    expect(Object.keys(other.body)).toEqual(Object.keys(known.body));
    expect(other.body.message).toBe(known.body.message);
    expect(sent.has(unknown)).toBe(false);
  });

  test("a code works once, even when used twice at the same moment", async () => {
    const { phone } = await newEstate();
    const body = await askForCode(phone);
    const results = await Promise.all([1, 2, 3].map(() => call("POST", "/auth/verify", { body })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 401, 401]);
  });

  test("five wrong guesses use up the code, even all at once", async () => {
    const { phone } = await newEstate();
    const right = await askForCode(phone);
    const wrong = { ...right, code: right.code === "000000" ? "000001" : "000000" };
    await Promise.all([1, 2, 3, 4, 5].map(() => call("POST", "/auth/verify", { body: wrong })));
    expect((await call("POST", "/auth/verify", { body: right })).status).toBe(401);
  });

  test("a stranger can't use up someone else's code or chances", async () => {
    const { phone } = await newEstate();
    const mine = await askForCode(phone);
    const headers = { "x-test-address": "198.51.100.7" };
    for (let i = 0; i < 6; i++) await call("POST", "/auth/code", { body: { phone }, headers });
    const guess = { ...mine, requestId: crypto.randomUUID(), code: "123456" };
    for (let i = 0; i < 6; i++) await call("POST", "/auth/verify", { body: guess, headers });
    expect((await call("POST", "/auth/verify", { body: mine })).status).toBe(200);
    await askForCode(phone);
  });

  test("one patient stranger can't use up a phone number's codes for the day", async () => {
    const { phone } = await newEstate();
    const headers = { "x-test-address": "198.51.100.8" };
    const owner = new pg.Client({ connectionString: testUrls("api").owner });
    await owner.connect();
    const statuses: number[] = [];
    try {
      for (let i = 0; i < 8; i++) {
        statuses.push((await call("POST", "/auth/code", { body: { phone }, headers })).status);
        // As if the stranger waited two hours each time. Eight tries still fit in a day.
        await owner.query("update login_codes set created_at = created_at - interval '2 hours'");
      }
    } finally {
      await owner.end();
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429, 429, 429]);
    await askForCode(phone);
  });

  test("a code works only for the phone number it was sent to", async () => {
    const [first, second] = [await newEstate(), await newEstate()];
    const body = { ...(await askForCode(first.phone)), phone: second.phone };
    expect((await call("POST", "/auth/verify", { body })).status).toBe(401);
  });

  test("only one of many simultaneous requests from one place sends a code", async () => {
    const phone = testPhone();
    const headers = { "x-test-address": "192.0.2.9" };
    const results = await Promise.all(
      [1, 2, 3, 4].map(() => call("POST", "/auth/code", { body: { phone }, headers })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 429, 429, 429]);
  });

  test("one phone number gets a limited number of codes a day, from anywhere", async () => {
    const phone = testPhone();
    const statuses: number[] = [];
    for (let i = 0; i < 16; i++) {
      statuses.push((await call("POST", "/auth/code", { body: { phone } })).status);
    }
    expect(statuses).toEqual([...Array(15).fill(200), 429]);
  });

  test("one address can't ask for codes, or guess them, without limit", async () => {
    const headers = { "x-test-address": "192.0.2.1" };
    const code = () => call("POST", "/auth/code", { body: { phone: testPhone() }, headers });
    const guess = () =>
      call("POST", "/auth/verify", {
        body: {
          requestId: crypto.randomUUID(),
          phone: testPhone(),
          code: "123456",
          client: "mobile",
        },
        headers,
      });
    for (const [go, allowed] of [
      [code, 200],
      [guess, 401],
    ] as const) {
      const statuses = (await Promise.all(Array.from({ length: 65 }, go))).map((r) => r.status);
      expect(statuses.filter((status) => status === allowed)).toHaveLength(60);
      expect(statuses.filter((status) => status === 429)).toHaveLength(5);
    }
  });

  test("other websites can't use a visitor's browser to ask for codes", async () => {
    const phone = testPhone();
    const evil = await call("POST", "/auth/code", {
      body: { phone },
      headers: { origin: "https://evil.example" },
    });
    expect(evil.status).toBe(403);
    const plain = await app.request("/auth/code", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ phone }),
    });
    expect(plain.status).toBe(400);
  });

  test("signing out everywhere ends every session, and only that person's", async () => {
    const [mine, other] = [await newEstate(), await newEstate()];
    const second = await signIn(mine.phone);
    const path = "/auth/sign-out-everywhere";
    expect((await call("POST", path, { token: second })).status).toBe(204);
    for (const [token, status] of [
      [mine.token, 401],
      [second, 401],
      [other.token, 200],
    ] as const) {
      expect((await call("GET", "/me/estates", { token })).status).toBe(status);
    }
  });

  test("signing out ends the session at once", async () => {
    const { token } = await newEstate();
    expect((await call("GET", "/me/estates", { token })).status).toBe(200);
    expect((await call("POST", "/auth/sign-out", { token })).status).toBe(204);
    expect((await call("GET", "/me/estates", { token })).status).toBe(401);
  });

  test("web sign-in uses a protected cookie and checks the page's address", async () => {
    const { phone, estateId } = await newEstate();
    const body = await askForCode(phone, "web");
    expect((await call("POST", "/auth/verify", { body })).status).toBe(403);
    const verified = await call("POST", "/auth/verify", { body, headers: { origin } });
    expect(verified.body).toEqual({ token: null });
    const setCookie = verified.headers.get("set-cookie") ?? "";
    for (const part of ["__Host-vento_session=", "HttpOnly", "Secure", "SameSite=Lax"]) {
      expect(setCookie).toContain(part);
    }
    const cookie = setCookie.split(";")[0] ?? "";
    expect((await call("GET", "/estate", { estateId, headers: { cookie } })).status).toBe(200);
    const evil = { cookie, origin: "https://evil.example" };
    expect((await call("POST", "/auth/sign-out", { headers: evil })).status).toBe(403);
    expect((await call("POST", "/auth/sign-out", { headers: { cookie, origin } })).status).toBe(
      204,
    );
  });
});

describe("keeping estates apart", () => {
  const routes: [method: string, path: string, body?: unknown][] = [
    ["GET", "/estate"],
    ["PATCH", "/estate", { name: "Taken over" }],
    ["GET", "/estate/people"],
    ["POST", "/estate/people", { fullName: "X", phone: "08035550000", role: "committee" }],
    ["GET", "/estate/audit"],
  ];

  test.each(routes)("%s %s needs sign-in and a link to that estate", async (method, path, body) => {
    const [mine, theirs] = [await newEstate(), await newEstate()];
    const { estateId } = theirs;
    expect((await call(method, path, { body, estateId })).status).toBe(401);
    const { token } = mine;
    expect((await call(method, path, { body, estateId, token })).status).toBe(404);
    expect((await call(method, path, { body, token })).status).toBe(404);
    expect((await call(method, path, { body, token, estateId: "' or 1=1" })).status).toBe(404);
  });

  test("ids from another estate are not found", async () => {
    const [mine, theirs] = [await newEstate(), await newEstate()];
    const other = await addPerson(theirs, "manager");
    const give = await call("POST", `/estate/people/${other.personId}/roles`, {
      ...mine,
      body: { role: "committee" },
    });
    expect(give.status).toBe(404);
    expect((await call("DELETE", `/estate/roles/${other.roleId}`, mine)).status).toBe(404);
    expect((await call("GET", "/estate", other)).status).toBe(200);
  });

  test("one person can belong to two estates and sees each alone", async () => {
    const [first, second] = [await newEstate(), await newEstate()];
    const shared = await addPerson(first, "manager");
    const added = await call("POST", "/estate/people", {
      ...second,
      body: { fullName: "Other name", phone: shared.phone, role: "committee" },
    });
    expect(added.status).toBe(201);
    const { body } = await call("GET", "/me/estates", { token: shared.token });
    const byId = Object.fromEntries(
      body.estates.map((e: { id: string; roles: string[] }) => [e.id, e.roles]),
    );
    expect(byId).toEqual({ [first.estateId]: ["manager"], [second.estateId]: ["committee"] });
    const people = await call("GET", "/estate/people", second);
    expect(people.body.people.map((p: { fullName: string }) => p.fullName).sort()).toEqual([
      "Other name",
      "Owner Contact",
    ]);
  });
});

describe("roles", () => {
  test("each role can do only what it should", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const committee = await addPerson(principal, "committee");
    const guard = await addPerson(manager, "guard");
    const status = async (who: { token: string; estateId: string }) => [
      (await call("GET", "/estate", who)).status,
      (await call("PATCH", "/estate", { ...who, body: { name: "New name" } })).status,
      (await call("GET", "/estate/people", who)).status,
      (await call("GET", "/estate/audit", who)).status,
    ];
    expect(await status(principal)).toEqual([200, 403, 200, 200]);
    expect(await status(manager)).toEqual([200, 200, 200, 200]);
    expect(await status(committee)).toEqual([200, 403, 200, 200]);
    expect(await status(guard)).toEqual([200, 403, 403, 403]);
  });

  test("nobody can raise their own access", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const guard = await addPerson(manager, "guard");
    const tries: [typeof manager, EstateRole][] = [
      [manager, "committee"],
      [manager, "principal"],
      [guard, "manager"],
    ];
    for (const [who, role] of tries) {
      const path = `/estate/people/${who.personId}/roles`;
      expect((await call("POST", path, { ...who, body: { role } })).status).toBe(403);
    }
  });

  test("nobody can give themselves a spare role to keep after being replaced", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const path = `/estate/people/${manager.personId}/roles`;
    expect((await call("POST", path, { ...manager, body: { role: "guard" } })).status).toBe(403);
    // The same id in capitals is still the same person.
    const capitals = `/estate/people/${manager.personId.toUpperCase()}/roles`;
    const again = await call("POST", capitals, { ...manager, body: { role: "guard" } });
    expect(again.status).toBe(403);
  });

  test("the owner contact can end every role someone holds, in one go", async () => {
    const principal = await newEstate();
    const [first, second] = [
      await addPerson(principal, "manager"),
      await addPerson(principal, "manager"),
    ];
    const path = `/estate/people/${second.personId}/roles`;
    await call("POST", path, { ...first, body: { role: "guard" } });
    expect((await call("DELETE", path, first)).status).toBe(403);
    expect((await call("GET", "/estate", second)).status).toBe(200);
    expect((await call("DELETE", path, principal)).status).toBe(204);
    expect((await call("GET", "/estate", second)).status).toBe(404);
    const people = (await call("GET", "/estate/people", principal)).body.people;
    const own = people.find((p: { phone: string }) => p.phone === principal.phone);
    expect((await call("DELETE", `/estate/people/${own.id}/roles`, principal)).status).toBe(403);
  });

  test("the audit log pages without gaps, repeats or an empty last page", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    // Five entries exist so far. Fill exactly two pages.
    for (let i = 0; i < 95; i++) {
      await call("PATCH", "/estate", { ...manager, body: { name: `Name ${i}` } });
    }
    const first = (await call("GET", "/estate/audit", principal)).body;
    const second = (await call("GET", `/estate/audit?before=${first.next}`, principal)).body;
    expect([first.entries.length, second.entries.length, second.next]).toEqual([50, 50, null]);
    const ids = [...first.entries, ...second.entries].map((entry: { id: string }) => entry.id);
    expect(new Set(ids).size).toBe(100);
  });

  test("replacing a manager ends their access at once and keeps the history", async () => {
    const principal = await newEstate();
    const old = await addPerson(principal, "manager");
    await call("PATCH", "/estate", { ...old, body: { name: "Renamed by old manager" } });
    expect((await call("DELETE", `/estate/roles/${old.roleId}`, principal)).status).toBe(204);
    expect((await call("GET", "/estate", old)).status).toBe(404);
    expect((await call("GET", "/me/estates", old)).body.estates).toEqual([]);

    const next = await addPerson(principal, "manager");
    const { body } = await call("GET", "/estate/audit", next);
    expect(body.entries.map((e: { action: string }) => e.action)).toEqual([
      "role.given",
      "person.added",
      "role.ended",
      "estate.renamed",
      "role.given",
      "person.added",
      "role.given",
      "person.added",
      "estate.created",
    ]);
  });

  test("the audit log holds no names or phone numbers", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const text = JSON.stringify((await call("GET", "/estate/audit", principal)).body);
    for (const value of ["Owner Contact", "A manager", principal.phone, manager.phone]) {
      expect(text).not.toContain(value);
    }
  });

  test("adding the same person or role twice is refused", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const body = { fullName: "Again", phone: manager.phone, role: "manager" };
    expect((await call("POST", "/estate/people", { ...principal, body })).status).toBe(409);
    const path = `/estate/people/${manager.personId}/roles`;
    const again = await call("POST", path, { ...principal, body: { role: "manager" } });
    expect(again.status).toBe(409);
  });
});

describe("bad input and settings", () => {
  test("errors are clear and carry a reference", async () => {
    const result = await call("POST", "/auth/code", { body: { phone: "123" } });
    expect(result.status).toBe(400);
    expect(result.body.error.message).toBe("Enter a valid phone number.");
    expect(result.body.error.requestId).toBe(result.headers.get("x-request-id"));
    expect((await call("POST", "/auth/code", {})).status).toBe(400);
  });

  test("hidden control characters in a name are refused", async () => {
    const principal = await newEstate();
    const body = { fullName: "a\u0000b", phone: testPhone(), role: "manager" };
    expect((await call("POST", "/estate/people", { ...principal, body })).status).toBe(400);
  });

  test("production refuses the console message sender", () => {
    const settings = {
      NODE_ENV: "production",
      DATABASE_URL: "postgres://x",
      AUTH_SECRET: "x".repeat(40),
      WEB_ORIGINS: origin,
      SMS_SENDER: "console",
    };
    expect(() => loadApiEnv(settings)).toThrow("SMS_SENDER");
    expect(() => loadApiEnv(settings)).toThrow("TRUSTED_PROXY_COUNT");
    expect(() => loadApiEnv({ ...settings, NODE_ENV: "test" })).not.toThrow();
  });
});
