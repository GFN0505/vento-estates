import { connect, withEstate } from "@vento-living/db";
import { testPhone, testUrls } from "@vento-living/db/testing";
import { afterAll, describe, expect, test, vi } from "vitest";
import { createApp } from "../src/app.ts";
import {
  addToCompany,
  currentOf,
  endAccess,
  give,
  history,
  newCompany,
  opens,
  peopleOf,
  remove,
  runByCompany,
} from "./company-helpers.ts";
import { addPerson, call, newEstate, signIn } from "./helpers.ts";
import { owner } from "./staff-helpers.ts";

// Who can make others wait, and for how long. A server of its own, with a pool as big as the real
// one, because these tests are about using it up.

const pool = connect(testUrls("api").app);
afterAll(() => pool.close());
const server = createApp({
  db: pool.db,
  env: { AUTH_SECRET: "test-secret-that-is-long-enough-to-use", WEB_ORIGINS: [] },
  sms: { sendLoginCode: async () => {} },
  clientAddress: () => "10.9.9.9",
});
const ask = async (
  method: string,
  path: string,
  { token, estateId, body }: { token: string; estateId: string; body?: object },
) => {
  const response = await server.request(path, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "x-estate-id": estateId,
      ...(body && { "content-type": "application/json" }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as { error?: { code: string } } };
};

/** Holds a lock while `work` runs, as a slow request would. */
async function whileLocked(statement: string, id: string, work: () => Promise<void>) {
  await owner.query("begin");
  try {
    await owner.query(`select ${statement}($1)`, [id]);
    await work();
  } finally {
    await owner.query("rollback");
  }
}
const errorOf = ({
  status,
  body,
}: {
  status: number;
  body: { error?: { code: string } } | null;
}) => [status, body?.error?.code];
const nobody = () => crypto.randomUUID();

describe("someone who may not change the company", () => {
  test("is refused at once, and never joins the queue for the estate", async () => {
    const { contact, appointmentId, colleague } = await runByCompany();
    const guard = await addPerson(colleague, "guard");
    const homes = { ...colleague, body: { labels: ["House 1"] } };
    const homeId = (await call("POST", "/estate/homes", homes)).body.homes[0].id;
    const phone = testPhone();
    const moved = await call("POST", `/estate/homes/${homeId}/occupancies`, {
      ...colleague,
      body: { version: 1, kind: "tenant", person: { fullName: "Resident", phone } },
    });
    expect(moved.status).toBe(201);
    const resident = { token: await signIn(phone), estateId: contact.estateId };
    const outsider = { token: (await newEstate()).token, estateId: contact.estateId };
    const next = await newCompany();
    const appointing = { code: next.code, companyId: next.id, currentId: appointmentId };
    await whileLocked("share_estate", contact.estateId, async () => {
      for (const [path, body] of [
        ["/estate/company", appointing],
        ["/estate/company/end", { currentId: appointmentId }],
      ] as const) {
        // In the queue, each would wait for the slow request and then answer "busy".
        expect(errorOf(await call("POST", path, { ...outsider, body }))).toEqual([
          404,
          "no_estate_access",
        ]);
        for (const who of [guard, resident, colleague]) {
          expect(errorOf(await call("POST", path, { ...who, body }))).toEqual([403, "not_allowed"]);
        }
      }
      // The contact does wait, and is told.
      const body = { currentId: appointmentId };
      expect(errorOf(await call("POST", "/estate/company/end", { ...contact, body }))).toEqual([
        503,
        "busy",
      ]);
    });
    expect((await currentOf(contact))?.id).toBe(appointmentId);
  });

  test("is refused at once by a company too, where an admin is told it is busy", async () => {
    const { contact, company, colleague } = await runByCompany();
    const person = { fullName: "New", phone: testPhone(), isAdmin: false };
    const changes = (who: { token: string }) => [
      () => addToCompany(who, company, person),
      () => remove(who, company, colleague.id),
      () => give(who, company, company.memberId, contact.estateId),
      () => endAccess(who, company, colleague.accessId),
    ];
    await whileLocked("take_company", company.id, async () => {
      for (const who of [colleague, contact]) {
        for (const change of changes(who)) {
          expect(errorOf(await change())).toEqual([404, "no_company_access"]);
        }
      }
      for (const answer of await Promise.all(changes(company).map((change) => change()))) {
        expect(errorOf(answer)).toEqual([503, "busy"]);
      }
      // Reading doesn't wait.
      expect(await peopleOf(company)).toHaveLength(2);
    });
    expect(await peopleOf(company)).toHaveLength(2);
    expect(await opens(colleague)).toEqual(["manager"]);
  });

  test("an admin of another company, or of one that doesn't exist, is refused the same way", async () => {
    const [company, other] = [await newCompany(), await newCompany()];
    await whileLocked("take_company", company.id, async () => {
      for (const id of [company.id, nobody()]) {
        expect(errorOf(await remove(other, { id }, other.memberId))).toEqual([
          404,
          "no_company_access",
        ]);
      }
    });
  });
});

test("a slow request and a waiting replacement don't stop another estate", async () => {
  const { contact, appointmentId, colleague } = await runByCompany();
  const second = await newEstate();
  const next = await newCompany();
  const before = await history(contact);
  const { rows } = await owner.query("select id from users where phone = $1", [contact.phone]);
  let finish = () => {};
  const held = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const claim = { userId: rows[0].id, estateId: contact.estateId };
  const slow = withEstate(pool.db, claim, () => held);
  const waiting = async (mode: string) =>
    (
      await owner.query(
        `select count(*)::int as n from pg_locks where locktype = 'advisory' and mode = $2
           and granted = ($2 = 'ShareLock')
           and ((classid::bigint << 32) | objid::bigint) = estate_lock_key($1)`,
        [contact.estateId, mode],
      )
    ).rows[0].n as number;
  try {
    await vi.waitFor(async () => expect(await waiting("ShareLock")).toBe(1));
    const body = { code: next.code, companyId: next.id, currentId: appointmentId };
    const replacing = ask("POST", "/estate/company", { ...contact, body });
    await vi.waitFor(async () => expect(await waiting("ExclusiveLock")).toBe(1));
    const behind = Array.from({ length: 12 }, () => ask("GET", "/estate", colleague));
    const elsewhere = await ask("GET", "/estate", second);
    expect(elsewhere.status).toBe(200);
    // The slow request is still running. The replacement gave way to the ones behind it.
    expect(errorOf(await replacing)).toEqual([503, "busy"]);
    for (const { status } of await Promise.all(behind)) expect(status).toBe(200);
  } finally {
    finish();
    await slow;
  }
  expect(await currentOf(contact)).toMatchObject({ id: appointmentId });
  expect(await history(contact)).toEqual(before);
  expect(await opens(colleague)).toEqual(["manager"]);
  // And it works once the slow request is done.
  const body = { code: next.code, companyId: next.id, currentId: appointmentId };
  expect((await ask("POST", "/estate/company", { ...contact, body })).status).toBe(201);
});

test("after its lock, a request waits for a row as long as it needs", async () => {
  const { rows } = await owner.query("show lock_timeout");
  const { contact } = await runByCompany();
  const user = await owner.query("select id from users where phone = $1", [contact.phone]);
  const claim = { userId: user.rows[0].id, estateId: contact.estateId };
  for (const exclusive of [false, true]) {
    const after = await withEstate(
      pool.db,
      claim,
      async ({ tx }) => (await tx.execute("show lock_timeout")).rows,
      { exclusive },
    );
    expect(after).toEqual(rows);
  }
});
