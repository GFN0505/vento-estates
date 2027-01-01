import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { connect } from "@vento-living/db";
import { testPhone, testUrls } from "@vento-living/db/testing";
import { afterAll, describe, expect, test, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { fewAtOnce } from "../src/few-at-once.ts";
import { newEstate, signIn } from "./helpers.ts";
import { addMember, database, type Resident, withTenant } from "./resident-helpers.ts";

describe("a few at once", () => {
  const never = new AbortController().signal;
  /** Work that goes on until it is told to end. */
  const start = (few: ReturnType<typeof fewAtOnce>, key: string, signal = never) => {
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    const work = vi.fn(() => promise);
    const answer = few.run(key, signal, work).catch((error) => error.code ?? error.message);
    return { work, answer, end: () => resolve("done"), fail: () => reject(new Error("failed")) };
  };
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const started = (all: ReturnType<typeof start>[]) =>
    all.map(({ work }) => work.mock.calls.length);

  test("the rest wait in order, and any more are refused at once", async () => {
    const few = fewAtOnce({ running: 2, waiting: 2 });
    const all = Array.from({ length: 5 }, () => start(few, "a"));
    const other = start(few, "b");
    expect(started([...all, other])).toEqual([1, 1, 0, 0, 0, 1]);
    expect(await all[4]?.answer).toBe("busy");
    all[1]?.end();
    await settle();
    expect(started(all)).toEqual([1, 1, 1, 0, 0]);
    // There is room to wait again.
    const late = start(few, "a");
    // An error gives up the place too.
    all[0]?.fail();
    expect(await all[0]?.answer).toBe("failed");
    await settle();
    expect(started([...all, late])).toEqual([1, 1, 1, 1, 0, 0]);
    for (const one of [...all, late, other]) one.end();
    expect(await late.answer).toBe("done");
    await settle();
    expect(few.size()).toBe(0);
  });

  test("someone who gives up leaves the line, and the next one still has a turn", async () => {
    const few = fewAtOnce({ running: 1, waiting: 2 });
    const gone = new AbortController();
    const [first, second, third] = [start(few, "a"), start(few, "a", gone.signal), start(few, "a")];
    gone.abort();
    expect(await second.answer).toBe("busy");
    expect(started([start(few, "a", gone.signal)])).toEqual([0]);
    first.end();
    await settle();
    expect(started([first, second, third])).toEqual([1, 0, 1]);
    third.end();
    await third.answer;
    await settle();
    expect(few.size()).toBe(0);
  });
});

// A server of its own, with a pool as big as the real one, and a count of what is in use.
const pool = connect(testUrls("api").app);
const inUse = { now: 0, most: 0, taken: 0 };
const { $client } = pool.db as unknown as { $client: import("pg").Pool };
$client.on("acquire", () => {
  inUse.taken++;
  inUse.most = Math.max(inUse.most, ++inUse.now);
});
$client.on("release", () => void inUse.now--);
const app = createApp({
  db: pool.db,
  env: { AUTH_SECRET: "test-secret-that-is-long-enough-to-use", WEB_ORIGINS: [] },
  sms: { sendLoginCode: async () => {} },
  clientAddress: () => "10.9.9.8",
});
const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
await new Promise((resolve) => server.once("listening", resolve));
const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.close();
});

type Signed = { token: string; estateId?: string };
type Options = { method?: string; body?: object; signal?: AbortSignal };
async function ask(path: string, { token, estateId }: Signed, { body, ...options }: Options = {}) {
  const response = await fetch(address + path, {
    ...options,
    headers: {
      authorization: `Bearer ${token}`,
      ...(estateId && { "x-estate-id": estateId }),
      ...(body && { "content-type": "application/json" }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, code: text ? JSON.parse(text).error?.code : undefined };
}
const times = <T>(count: number, make: (n: number) => T) =>
  Array.from({ length: count }, (_, n) => make(n));

/** A tenant with someone to switch on, and a home that someone else holds until `work` is done. */
async function whileHomeIsHeld(
  work: (
    tenant: Resident,
    change: (by?: Signed, signal?: AbortSignal) => ReturnType<typeof ask>,
  ) => Promise<void>,
) {
  const { homeId, tenant } = await withTenant();
  const { linkId } = await addMember(tenant);
  await database.query("begin");
  try {
    await database.query("select 1 from homes where id = $1 for update", [homeId]);
    await work(tenant, (by = tenant, signal) =>
      ask(
        `/estate/my-homes/${homeId}/household/${linkId}`,
        { ...by, estateId: tenant.estateId },
        {
          method: "PATCH",
          body: { answersGate: true },
          ...(signal && { signal }),
        },
      ),
    );
  } finally {
    await database.query("rollback");
  }
}

describe("one person asking many times at once", () => {
  test("leaves connections for everyone else, and is told when there are too many", async () => {
    const other = await newEstate();
    await whileHomeIsHeld(async (tenant, change) => {
      inUse.most = 0;
      let refused = 0;
      const all = times(40, () =>
        change().then((answer) => {
          if (answer.code === "busy") refused++;
          return answer;
        }),
      );
      await vi.waitFor(() => expect([inUse.now, refused]).toEqual([6, 14]), { interval: 5 });
      // While the home is still held.
      const [theirs, mine] = await Promise.all([ask("/estate", other), ask("/estate", tenant)]);
      expect(theirs).toMatchObject({ status: 200 });
      expect(mine).toMatchObject({ status: 503, code: "busy" });
      await database.query("rollback");
      for (const { status } of await Promise.all(all)) expect([200, 503]).toContain(status);
      // The other estate's request had one.
      expect(inUse.most).toBeLessThanOrEqual(7);
      expect(await ask("/estate", tenant)).toMatchObject({ status: 200 });
    });
  });

  test("looking up the session counts too", async () => {
    const { token } = await newEstate();
    inUse.most = 0;
    const answers = await Promise.all(times(26, () => ask("/me/estates", { token })));
    // Everything that one screen loads is well under this.
    expect(answers.map(({ status }) => status)).toEqual(Array(26).fill(200));
    expect(inUse.most).toBeLessThanOrEqual(6);
    expect(inUse.most).toBeGreaterThan(1);
  });

  test("half-sent requests hold no places, and do nothing once signed out", async () => {
    const { homeId, tenant } = await withTenant();
    const thief = await signIn(tenant.person.phone);
    const body = JSON.stringify({ fullName: "Not Invited", phone: testPhone() });
    const half = times(26, () => {
      const sending = request(`${address}/estate/my-homes/${homeId}/household`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${thief}`,
          "x-estate-id": tenant.estateId,
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
        },
      });
      const status = new Promise<number | undefined>((resolve, reject) => {
        sending.once("response", (answer) => resolve(answer.resume().statusCode));
        sending.once("error", reject);
      });
      status.catch(() => {});
      sending.write(body.slice(0, 10));
      return { sending, status };
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const signal = AbortSignal.timeout(3_000);
      expect(await ask("/estate", tenant, { signal })).toMatchObject({ status: 200 });
      const out = await ask("/auth/sign-out-everywhere", tenant, { method: "POST", signal });
      expect(out.status).toBeLessThan(300);
      half[0]?.sending.end(body.slice(10));
      expect(await half[0]?.status).toBe(401);
    } finally {
      for (const { sending } of half) sending.destroy();
    }
    const { rows } = await database.query(
      "select 1 from occupancies where home_id = $1 and kind = 'household'",
      [homeId],
    );
    expect(rows).toEqual([]);
  });

  test("signing in again doesn't give them more, and they can still sign out everywhere", async () => {
    await whileHomeIsHeld(async (tenant, change) => {
      const sessions = [
        tenant,
        ...(await Promise.all(times(5, () => signIn(tenant.person.phone)))).map((token) => ({
          token,
        })),
      ];
      const all = sessions.slice(0, 5).flatMap((by) => times(6, () => change(by)));
      // Each session has only 6 running, so it takes this many to fill the person's line too.
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(inUse.now).toBe(6);
      const last = sessions[5] as Signed;
      expect(await ask("/auth/sign-out-everywhere", last, { method: "POST" })).toMatchObject({
        status: 204,
      });
      await Promise.all(all);
    });
  });

  test("a dropped connection gives up its place in the line, and never runs", async () => {
    await whileHomeIsHeld(async (tenant, change) => {
      const gone = new AbortController();
      const all = times(26, () => change(tenant, gone.signal).catch(() => "gone"));
      await vi.waitFor(() => expect(inUse.now).toBe(6), { interval: 5 });
      await new Promise((resolve) => setTimeout(resolve, 100));
      const { taken } = inUse;
      gone.abort();
      expect(await Promise.all(all)).toEqual(Array(26).fill("gone"));
      await new Promise((resolve) => setTimeout(resolve, 100));
      await database.query("rollback");
      await vi.waitFor(() => expect(inUse.now).toBe(0));
      expect(await ask("/estate", tenant)).toMatchObject({ status: 200 });
      // Only this last request's own two: for its session, and for its work.
      expect(inUse.taken - taken).toBe(2);
    });
  });
});
