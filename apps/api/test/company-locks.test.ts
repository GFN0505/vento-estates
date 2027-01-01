import { connect, type EstateAccess, renameHome, withCompany, withEstate } from "@vento-living/db";
import { testPhone, testUrls } from "@vento-living/db/testing";
import { afterAll, describe, expect, test, vi } from "vitest";
import { createApp } from "../src/app.ts";
import {
  addToCompany,
  appoint,
  choose,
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
const userIdOf = async (phone: string) =>
  (await owner.query("select id from users where phone = $1", [phone])).rows[0].id as string;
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

/** Two homes whose names a manager keeps swapping, many at once, so each change waits for others. */
async function whileSwapping(
  manager: { token: string; estateId: string },
  work: () => Promise<void>,
) {
  const labels = [`L1 ${crypto.randomUUID()}`, `L2 ${crypto.randomUUID()}`];
  const added = await call("POST", "/estate/homes", { ...manager, body: { labels } });
  expect(added.status).toBe(201);
  const { homes } = added.body as { homes: { id: string; label: string }[] };
  let stop = false;
  const answers = new Set<string>();
  const loops = Array.from({ length: 10 }, async (_, i) => {
    const [home, other] = i % 2 ? [homes[0], homes[1]] : [homes[1], homes[0]];
    const body = { version: 1, label: other?.label };
    while (!stop) {
      const { status, body: answer } = await ask("PATCH", `/estate/homes/${home?.id}`, {
        ...manager,
        body,
      });
      answers.add(answer.error?.code ?? String(status));
    }
  });
  try {
    await vi.waitFor(() => expect(answers.size).toBeGreaterThan(0));
    await work();
  } finally {
    stop = true;
    await Promise.all(loops);
  }
  // Once the manager is out, the rest are refused.
  for (const answer of answers) {
    expect(["busy", "changed", "duplicate_homes", "no_estate_access"]).toContain(answer);
  }
}

test("a manager can't keep the contact from replacing or ending the company", async () => {
  const { contact, appointmentId, company, colleague } = await runByCompany();
  const next = await newCompany();
  await whileSwapping(colleague, async () => {
    const body = { code: next.code, companyId: next.id, currentId: appointmentId };
    const replaced = await ask("POST", "/estate/company", { ...contact, body });
    expect([replaced.status, replaced.body.error]).toEqual([201, undefined]);
  });
  expect(await opens(colleague)).toBe("no_estate_access");

  const again = await appoint(contact, company);
  await choose(company, colleague, contact.estateId);
  await whileSwapping(colleague, async () => {
    const ended = await ask("POST", "/estate/company/end", {
      ...contact,
      body: { currentId: again },
    });
    expect([ended.status, ended.body.error]).toEqual([200, undefined]);
  });
  expect(await opens(colleague)).toBe("no_estate_access");
});

describe("two people changing one home", () => {
  /** The first has changed it and not finished. */
  const start = async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const add = { ...manager, body: { labels: ["House 1"] } };
    const homeId = (await call("POST", "/estate/homes", add)).body.homes[0].id as string;
    let finish = (_how: "save" | "undo") => {};
    const held = new Promise<"save" | "undo">((resolve) => {
      finish = resolve;
    });
    let started = (_pid: number) => {};
    const isOpen = new Promise<number>((resolve) => {
      started = resolve;
    });
    const claim = { userId: await userIdOf(contact.phone), estateId: contact.estateId };
    const first = withEstate(pool.db, claim, async (access) => {
      await renameHome(access, homeId, { version: 1, label: "House 2" });
      const { rows } = await access.tx.execute<{ pid: number }>("select pg_backend_pid() as pid");
      started(rows[0]?.pid ?? 0);
      if ((await held) === "undo") throw new Error("undone");
    }).catch(() => {});
    const pid = await isOpen;
    const body = { version: 1, label: "House 9" };
    const rename = () => call("PATCH", `/estate/homes/${homeId}`, { ...manager, body });
    return { rename, pid, finish, first };
  };

  test("the second waits for a quick change, and is told to look again", async () => {
    const { rename, pid, finish, first } = await start();
    const second = rename();
    const waiting = "select 1 from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))";
    const isWaiting = async () => expect((await owner.query(waiting, [pid])).rows).toHaveLength(1);
    await vi.waitFor(isWaiting, { interval: 10 }).finally(() => finish("save"));
    await first;
    expect(errorOf(await second)).toEqual([409, "changed"]);
  });

  test("the second is told it is busy if the first takes too long", async () => {
    const { rename, finish, first } = await start();
    const second = await rename().finally(() => finish("undo"));
    await first;
    expect(errorOf(second)).toEqual([503, "busy"]);
    expect((await rename()).status).toBe(200);
  });
});

test("every request and company change waits only briefly for a row, before and after its lock", async () => {
  const { contact, company } = await runByCompany();
  const limit = async ({ tx }: Pick<EstateAccess, "tx">) =>
    (await tx.execute("show lock_timeout")).rows;
  const claim = { userId: await userIdOf(contact.phone), estateId: contact.estateId };
  for (const exclusive of [false, true]) {
    expect(await withEstate(pool.db, claim, limit, { exclusive })).toEqual([
      { lock_timeout: "500ms" },
    ]);
  }
  // The first look at the person, before the estate's lock, waits no longer either.
  const looks: ReturnType<typeof limit>[] = [];
  const check = (access: EstateAccess) => void looks.push(limit(access));
  await withEstate(pool.db, claim, async () => {}, { exclusive: true, check });
  expect(await Promise.all(looks)).toEqual([
    [{ lock_timeout: "500ms" }],
    [{ lock_timeout: "500ms" }],
  ]);
  const admin = { userId: await userIdOf(company.phone), companyId: company.id };
  expect(await withCompany(pool.db, admin, limit, { change: true })).toEqual([
    { lock_timeout: "500ms" },
  ]);
  // It ends with the transaction, so a pooled connection doesn't keep it.
  expect((await pool.db.execute("show lock_timeout")).rows).toEqual([{ lock_timeout: "0" }]);
});
