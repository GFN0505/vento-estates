import { createHash, randomBytes } from "node:crypto";
import { tidyText } from "@vento-living/domain";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setScope } from "../src/access.ts";
import type { Transaction } from "../src/client.ts";
import {
  connect,
  findSession,
  inviteAdminByCommand,
  listStaff,
  readAudit,
  redeemLoginCode,
  saveLoginCode,
  savePasskey,
  startStaffSession,
  withStaff,
} from "../src/index.ts";
import { setStaffScope } from "../src/staff-access.ts";
import { createEstate, testPhone, testUrls } from "../src/testing.ts";

const urls = testUrls("db");
const app = connect(urls.app, { max: 4 });
const platform = connect(urls.platform, { max: 2 });
const owner = new pg.Client({ connectionString: urls.owner });
// `owner` watches who is waiting, so a change that waits needs its own connection.
const owner2 = new pg.Client({ connectionString: urls.owner });
beforeAll(() => Promise.all([owner.connect(), owner2.connect()]));
afterAll(() => Promise.all([app.close(), platform.close(), owner.end(), owner2.end()]));

const newEstate = (phone = testPhone()) =>
  createEstate(platform.db, {
    name: "Test Estate",
    state: "Lagos",
    managementType: "association",
    principal: { fullName: "Test Contact", phone },
  });

async function newStaff(role = "admin") {
  const { rows } = await owner.query(
    `insert into platform_staff (full_name, role, credential_id, public_key, counter)
     values ('Staff Member', $1, $2, 'x', 0) returning id, credential_id as "credentialId"`,
    [role, randomBytes(16).toString("base64url")],
  );
  return rows[0] as { id: string; credentialId: string };
}

/** Runs one statement as the staff server's role, and reports the error, if any. */
async function asStaff(
  scope: { staffId?: string; estateId?: string },
  query: ReturnType<typeof sql>,
) {
  try {
    return await platform.db.transaction(async (tx) => {
      await setStaffScope(tx, scope.staffId ?? "", scope.estateId);
      const { rows, rowCount } = await tx.execute(query);
      return { rows, count: rowCount, refused: null };
    });
  } catch (error) {
    const cause = (error as { cause?: { constraint?: string; message?: string } }).cause;
    return { rows: [], count: 0, refused: cause?.constraint ?? cause?.message ?? String(error) };
  }
}

const inEstate = <T>(estateId: string, work: (tx: Transaction) => Promise<T>) =>
  app.db.transaction(async (tx) => {
    await setScope(tx, { estateId });
    return work(tx);
  });

describe("an estate from before this migration", () => {
  const find = async () => {
    const { rows } = await platform.db.execute<{ id: string }>(sql`
      select id, trial_starts_on::text as starts, trial_ends_on::text as ends, electricity_on as on
      from estates where name = 'Estate From Before'`);
    return rows[0];
  };

  test("gets a 30-day trial from the Lagos day it was created", async () => {
    expect(await find()).toMatchObject({ starts: "2026-12-01", ends: "2026-12-30", on: false });
  });

  test("still shows its old entry, which named nobody", async () => {
    const id = (await find())?.id ?? "";
    const { entries } = await inEstate(id, (tx) =>
      readAudit({ tx, estateId: id, personId: id, roles: [] }),
    );
    expect(entries).toMatchObject([{ action: "estate.created", actorId: null, actorName: null }]);
  });
});

test("sessions from before this migration last, unless the number was blocked", async () => {
  const session = (phone: string) =>
    findSession(app.db, createHash("sha256").update(phone).digest());
  const [active, blocked] = ["+2348099000001", "+2348099000002"];
  expect(await session(active)).not.toBeNull();
  expect(await session(blocked)).toBeNull();
  await asStaff({}, sql`select set_phone_blocked(${blocked}, false)`);
  expect(await session(blocked)).toBeNull();
});

test("the database tidies names exactly as the server does", async () => {
  // Every character there is, except the ones text can't hold.
  const { rows } = await owner.query<{ code: number; tidied: string }>(`
    select code, tidy_name(' a' || chr(code) || ' b ') as tidied
    from generate_series(1, 1114111) code
    where code not between 55296 and 57343`);
  expect(rows).toHaveLength(1_114_111 - 2048);
  const different = rows.filter(
    ({ code, tidied }) => tidied !== tidyText(` a${String.fromCodePoint(code)} b `),
  );
  expect(different.map(({ code }) => code.toString(16))).toEqual([]);
});

test("the value in force is the newest row for the latest start date that has come", async () => {
  const day = async (offset: number) =>
    (await owner.query("select (lagos_today() + $1::int)::text as day", [offset])).rows[0].day;
  const valueOn = async (date: string) =>
    (await owner.query("select platform_setting('trial_days', $1) as value", [date])).rows[0].value;
  await owner.query("begin");
  try {
    for (const [value, offset] of [
      [50, 10],
      [45, 10],
      [60, 5],
    ]) {
      await owner.query(
        `insert into platform_settings (name, value, starts_on)
         values ('trial_days', $1, lagos_today() + $2::int)`,
        [value, offset],
      );
    }
    const values = [];
    for (const offset of [-1, 0, 4, 5, 9, 10, 11]) values.push(await valueOn(await day(offset)));
    expect(values).toEqual([null, 30, 30, 60, 60, 45, 45]);
  } finally {
    await owner.query("rollback");
  }
});

describe("the database refuses", () => {
  const settingFor = (value: number, name = "trial_days") =>
    sql`insert into platform_settings (name, value, starts_on) values (${name}, ${value}, lagos_today())`;

  test.each([
    [
      "a setting that starts in the past",
      sql`insert into platform_settings (name, value, starts_on)
      values ('trial_days', 10, lagos_today() - 1)`,
      "platform_settings_not_past",
    ],
    ["a trial of no days", settingFor(0), "platform_settings_check"],
    ["a trial of over a year", settingFor(366), "platform_settings_check"],
    [
      "a switch that is neither on nor off",
      settingFor(2, "electricity_on"),
      "platform_settings_check",
    ],
    ["changing a setting", sql`update platform_settings set value = 1`, "permission denied"],
    ["changing activity", sql`update platform_activity set action = 'x'`, "permission denied"],
    ["deleting activity", sql`delete from platform_activity`, "permission denied"],
    [
      "activity with nobody named",
      sql`insert into platform_activity (action) values ('x')`,
      "null value",
    ],
    [
      "activity in another's name",
      sql`insert into platform_activity (action, staff_id)
      select 'x', id from platform_staff limit 1`,
      "permission denied",
    ],
    ["renaming staff", sql`update platform_staff set full_name = 'x'`, "permission denied"],
    ["deleting staff", sql`delete from platform_staff`, "permission denied"],
    ["reading phone numbers", sql`select phone from users`, "permission denied"],
    [
      "adding people to an estate",
      sql`insert into estate_people (full_name) values ('x')`,
      "permission denied",
    ],
    [
      "adding an estate directly",
      sql`insert into estates (name) values ('x')`,
      "permission denied",
    ],
    ["renaming an estate", sql`update estates set name = 'x'`, "permission denied"],
  ])("%s", async (_name, query, reason) => {
    expect((await asStaff({}, query)).refused).toContain(reason);
  });

  test("the owner can't change activity or settings either", async () => {
    await newEstate();
    for (const table of ["platform_activity", "platform_settings"]) {
      await expect(owner.query(`delete from ${table}`)).rejects.toThrow("append-only");
      await expect(owner.query(`truncate ${table}`)).rejects.toThrow("append-only");
    }
  });

  test("activity naming someone who isn't staff", async () => {
    const query = sql`insert into platform_activity (action) values ('x')`;
    const made = await asStaff({ staffId: crypto.randomUUID() }, query);
    expect(made.refused).toBe("platform_activity_staff_id_fkey");
  });

  test("an estate entry that names nobody, someone else, or an estate that isn't chosen", async () => {
    const [{ estateId }, other] = [await newEstate(), await newEstate()];
    const [me, colleague] = [await newStaff(), await newStaff()];
    const entry = (estate: string, actor: string | null, kind = "platform") =>
      sql`insert into audit_log (estate_id, actor_kind, actor_id, action)
          values (${estate}, ${kind}, ${actor}, 'x')`;
    const scope = { staffId: me.id, estateId };
    expect((await asStaff(scope, entry(estateId, me.id))).refused).toBeNull();
    const stranger = crypto.randomUUID();
    for (const [who, query] of [
      [scope, entry(estateId, null)],
      [scope, entry(estateId, colleague.id)],
      [scope, entry(estateId, me.id, "person")],
      [scope, entry(other.estateId, me.id)],
      [{ estateId }, entry(estateId, null)],
      [{ estateId, staffId: stranger }, entry(estateId, stranger)],
    ] as const) {
      expect((await asStaff(who, query)).refused).toMatch(/row-level security/);
    }
  });

  test("a change to an estate that isn't chosen", async () => {
    const [{ estateId }, other] = [await newEstate(), await newEstate()];
    const { id: staffId } = await newStaff();
    const all = sql`update estates set electricity_on = true returning id`;
    expect((await asStaff({ staffId, estateId }, all)).rows).toEqual([{ id: estateId }]);
    const theirs = sql`update estates set electricity_on = true where id = ${other.estateId}`;
    expect(await asStaff({ staffId, estateId }, theirs)).toMatchObject({ count: 0, refused: null });
    expect(await asStaff({ staffId }, all)).toMatchObject({ count: 0, refused: null });
  });
});

describe("staff rows", () => {
  test("nobody can change their own access, whatever the server does", async () => {
    const me = await newStaff();
    const change = (set: ReturnType<typeof sql>) =>
      asStaff({ staffId: me.id }, sql`update platform_staff set ${set} where id = ${me.id}`);
    for (const set of [
      sql`role = 'support'`,
      sql`removed_at = now()`,
      sql`invite_hash = 'x', invite_expires_at = now()`,
      sql`credential_id = null, public_key = null, counter = null`,
    ]) {
      expect((await change(set)).refused).toBe("platform_staff_not_self");
    }
    expect(await change(sql`counter = 7`)).toMatchObject({ count: 1, refused: null });
  });

  test("removing someone clears their passkey and is final", async () => {
    const [me, them] = [await newStaff(), await newStaff()];
    const change = (set: ReturnType<typeof sql>) =>
      asStaff({ staffId: me.id }, sql`update platform_staff set ${set} where id = ${them.id}`);
    expect((await change(sql`removed_at = '2020-01-01'`)).refused).toBeNull();
    const { rows } = await owner.query(
      `select credential_id, public_key, counter, removed_at > now() - interval '1 minute' as recent
       from platform_staff where id = $1`,
      [them.id],
    );
    expect(rows[0]).toEqual({ credential_id: null, public_key: null, counter: null, recent: true });
    expect((await change(sql`removed_at = null`)).refused).toBe("platform_staff_removed");
    expect((await change(sql`role = 'admin'`)).refused).toBe("platform_staff_removed");
  });
});

describe("links made by an admin", () => {
  const removal = sql`removed_at = now()`;
  const demotion = sql`role = 'support'`;
  const lostPasskey = sql`credential_id = null, public_key = null, counter = null`;
  const replaced = sql`credential_id = ${randomBytes(16).toString("base64url")}`;
  const change = (by: string, id: string, set: ReturnType<typeof sql>) =>
    asStaff({ staffId: by }, sql`update platform_staff set ${set} where id = ${id}`);
  async function invite(by: string) {
    const [id, inviteHash] = [crypto.randomUUID(), randomBytes(32)];
    const made = await asStaff(
      { staffId: by },
      sql`insert into platform_staff (id, full_name, role, invite_hash, invite_expires_at)
          values (${id}, 'Invited', 'admin', ${inviteHash}, now() + interval '1 day')`,
    );
    expect(made.refused).toBeNull();
    return { id, inviteHash };
  }
  const row = async (id: string) =>
    (
      await owner.query(
        `select invited_by as by, invite_hash is not null as link, credential_id is not null as passkey,
                version from platform_staff where id = $1`,
        [id],
      )
    ).rows[0];
  const finish = ({ id, inviteHash }: { id: string; inviteHash: Buffer }) =>
    savePasskey(platform.db, {
      staffId: id,
      inviteHash,
      credentialId: randomBytes(16).toString("base64url"),
      publicKey: Buffer.from("x"),
      counter: 0,
    }).then(
      () => "saved",
      (error) => error.code,
    );

  test("name their maker, whatever the server says", async () => {
    const [me, other] = [await newStaff(), await newStaff()];
    const { id } = await invite(me.id);
    expect(await row(id)).toMatchObject({ by: me.id, link: true });
    const forged = await change(me.id, id, sql`invited_by = ${other.id}`);
    expect(forged.refused).toContain("permission denied");
    // A new link belongs to whoever made that one.
    await change(other.id, id, sql`invite_hash = ${randomBytes(32)}`);
    expect(await row(id)).toMatchObject({ by: other.id });
  });

  test.each([
    ["is removed", removal],
    ["stops being an admin", demotion],
    ["loses their passkey", lostPasskey],
    ["gets another passkey", replaced],
  ])("stop when their maker %s, and other admins' links don't", async (_name, set) => {
    const [me, them] = [await newStaff(), await newStaff()];
    const [mine, theirs] = [await invite(me.id), await invite(them.id)];
    expect((await change(me.id, them.id, set)).refused).toBeNull();
    expect(await row(theirs.id)).toEqual({ by: null, link: false, passkey: false, version: 2 });
    expect(await row(mine.id)).toMatchObject({ by: me.id, link: true, version: 1 });
    expect(await finish(theirs)).toBe("link_not_valid");
    expect(await finish(mine)).toBe("saved");
  });

  test("stay when their maker signs in, or sets up a first passkey", async () => {
    const maker = await newStaff();
    const { id } = await invite(maker.id);
    await owner.query("update platform_staff set counter = 9 where id = $1", [maker.id]);
    expect(await row(id)).toMatchObject({ by: maker.id, link: true });

    const { rows } = await owner.query(
      "insert into platform_staff (full_name, role) values ('No Passkey Yet', 'admin') returning id",
    );
    const theirs = await invite(rows[0].id);
    await owner.query(
      `update platform_staff set credential_id = $2, public_key = 'x', counter = 0 where id = $1`,
      [rows[0].id, randomBytes(16).toString("base64url")],
    );
    expect(await row(theirs.id)).toMatchObject({ by: rows[0].id, link: true, version: 1 });
  });

  const endings = [
    ["removed", "removed_at = now()"],
    ["given a new link", "credential_id = null, public_key = null, counter = null"],
  ] as const;

  test.each(endings)("finishing set-up after the maker is %s is refused", async (_name, set) => {
    const maker = await newStaff();
    const invited = await invite(maker.id);
    let finished: Promise<string> | undefined;
    await holding(`update platform_staff set ${set} where id = $1`, [maker.id], async (held) => {
      finished = finish(invited);
      await untilWaitingFor(held);
    });
    expect(await finished).toBe("link_not_valid");
    expect(await row(invited.id)).toMatchObject({ link: false, passkey: false });
  });

  test.each(endings)("finishing set-up before the maker is %s stays", async (_name, set) => {
    const maker = await newStaff();
    const invited = await invite(maker.id);
    let removed: Promise<unknown> | undefined;
    await holding(
      `update platform_staff set invite_hash = null, invite_expires_at = null,
         credential_id = $2, public_key = 'x', counter = 0 where id = $1`,
      [invited.id, randomBytes(16).toString("base64url")],
      async (held) => {
        removed = owner2.query(`update platform_staff set ${set} where id = $1`, [maker.id]);
        await untilWaitingFor(held);
      },
    );
    await removed;
    expect(await row(invited.id)).toMatchObject({ link: false, passkey: true });
  });
});

/** Waits until a query is stuck behind the given connection. */
async function untilWaitingFor(client: pg.Client) {
  const { rows } = await client.query("select pg_backend_pid() as pid");
  await expect
    .poll(async () => {
      const waiting = await owner.query(
        "select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))",
        [rows[0].pid],
      );
      return waiting.rowCount;
    })
    .toBeGreaterThan(0);
}

/** Holds something in an open transaction while `meanwhile` runs, then lets go. */
async function holding(
  query: string,
  values: unknown[],
  meanwhile: (held: pg.Client) => Promise<void>,
) {
  const held = new pg.Client({ connectionString: urls.owner });
  await held.connect();
  try {
    await held.query("begin");
    await held.query(query, values);
    await meanwhile(held);
    await held.query("commit");
  } finally {
    await held.end();
  }
}

describe("blocking a phone number", () => {
  const block = (phone: string, blocked = true) =>
    asStaff({}, sql`select set_phone_blocked(${phone}, ${blocked}) as id`);
  const hash = () => randomBytes(32);

  async function askForCode(phone: string) {
    const code = { phone, phoneHash: hash(), ipHash: hash(), codeHash: hash() };
    const saved = await saveLoginCode(app.db, code);
    if (!saved.saved) throw new Error("No code");
    const tokenHash = hash();
    const redeem = () =>
      redeemLoginCode(app.db, {
        ...code,
        requestId: saved.requestId,
        tokenHash,
        client: "web",
        sessionDays: 30,
      });
    return { known: saved.known, tokenHash, redeem };
  }

  test("a sign-in under way when the number is blocked never gives a working session", async () => {
    const phone = testPhone();
    await newEstate(phone);
    const { tokenHash, redeem } = await askForCode(phone);
    let result: Promise<string> | undefined;
    // The sign-in has read the user and is about to save its session.
    await holding("lock table sessions in share row exclusive mode", [], async (held) => {
      result = redeem();
      await untilWaitingFor(held);
      expect((await block(phone)).rows[0]?.id).toBeTruthy();
    });
    expect(await result).toBe("accepted");
    expect(await findSession(app.db, tokenHash)).toBeNull();
    await block(phone, false);
    expect(await findSession(app.db, tokenHash)).toBeNull();
    const after = await askForCode(phone);
    expect(await after.redeem()).toBe("accepted");
    expect(await findSession(app.db, after.tokenHash)).not.toBeNull();
  });

  test("a code from before the block doesn't work after it", async () => {
    const phone = testPhone();
    await newEstate(phone);
    const { redeem } = await askForCode(phone);
    await block(phone);
    await block(phone, false);
    expect(await redeem()).toBe("wrong");
  });

  test("a number nobody has stays blocked when an estate adds it", async () => {
    const phone = testPhone();
    expect((await block(phone)).rows[0]?.id).toBeTruthy();
    expect((await block(phone)).rows[0]?.id).toBeNull();
    await newEstate(phone);
    expect((await askForCode(phone)).known).toBe(false);
    expect((await block(phone, false)).rows[0]?.id).toBeTruthy();
    expect((await block(phone, false)).rows[0]?.id).toBeNull();
    expect((await askForCode(phone)).known).toBe(true);
  });
});

describe("staff sessions", () => {
  const works = (tokenHash: Buffer) =>
    withStaff(platform.db, tokenHash, null, async () => true).catch(() => false);
  const remove = "update platform_staff set removed_at = now() where id = $1";

  test("removal while signing in: the sign-in comes second and is refused", async () => {
    const { id, credentialId } = await newStaff();
    const tokenHash = randomBytes(32);
    let started: Promise<string> | undefined;
    await holding(remove, [id], async (held) => {
      started = startStaffSession(platform.db, { credentialId, counter: 1, tokenHash }).then(
        () => "accepted",
        (error) => error.code,
      );
      await untilWaitingFor(held);
    });
    expect(await started).toBe("wrong_passkey");
    expect(await works(tokenHash)).toBe(false);
  });

  test("removal while signing in: the sign-in comes first and its session is dead", async () => {
    const { id, credentialId } = await newStaff();
    const tokenHash = randomBytes(32);
    let both: Promise<unknown[]> | undefined;
    // The sign-in has changed the staff row and is about to save its session.
    await holding("lock table platform_sessions in share row exclusive mode", [], async (held) => {
      const started = startStaffSession(platform.db, { credentialId, counter: 1, tokenHash });
      await untilWaitingFor(held);
      both = Promise.all([started, owner.query(remove, [id])]);
    });
    await both;
    expect(await works(tokenHash)).toBe(false);
  });

  test("removal waits for a request that is running, and stops the next one", async () => {
    const { id, credentialId } = await newStaff();
    const tokenHash = randomBytes(32);
    await startStaffSession(platform.db, { credentialId, counter: 1, tokenHash });
    const order: string[] = [];
    let removed: Promise<unknown> | undefined;
    await withStaff(platform.db, tokenHash, "staff.manage", async ({ tx }) => {
      const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      removed = platform.db
        .execute(sql`update platform_staff set removed_at = now() where id = ${id}`)
        .then(() => order.push("removed"));
      await expect
        .poll(async () => {
          const waiting = await owner.query(
            "select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))",
            [rows[0]?.pid],
          );
          return waiting.rowCount;
        })
        .toBe(1);
      order.push("request");
    });
    await removed;
    expect(order).toEqual(["request", "removed"]);
    expect(await works(tokenHash)).toBe(false);
  });

  test("a counter must go up, unless the device never counts", async () => {
    const start = (credentialId: string, counter: number) =>
      startStaffSession(platform.db, { credentialId, counter, tokenHash: randomBytes(32) }).then(
        () => "in",
        (error) => error.code,
      );
    const counts = await newStaff();
    // Two answers checked against the same saved counter, as from a copied key.
    const both = await Promise.all([start(counts.credentialId, 5), start(counts.credentialId, 5)]);
    expect(both.sort()).toEqual(["in", "wrong_passkey"]);
    expect(await start(counts.credentialId, 4)).toBe("wrong_passkey");
    expect(await start(counts.credentialId, 0)).toBe("wrong_passkey");
    expect(await start(counts.credentialId, 6)).toBe("in");
    const never = await newStaff();
    const zeros = await Promise.all([start(never.credentialId, 0), start(never.credentialId, 0)]);
    expect(zeros).toEqual(["in", "in"]);
  });

  test("the staff member doesn't stay on the connection", async () => {
    const single = connect(urls.platform, { max: 1 });
    try {
      await single.db.transaction((tx) => setStaffScope(tx, crypto.randomUUID()));
      const { rows } = await single.db.execute(sql`select current_staff_id() as id`);
      expect(rows).toEqual([{ id: null }]);
    } finally {
      await single.close();
    }
  });
});

describe("the command that invites an admin", () => {
  const run = async (lostPasskeys = false) => {
    const id = crypto.randomUUID();
    const input = { id, fullName: "Rescue Admin", inviteHash: randomBytes(32), lostPasskeys };
    return { id, invited: await inviteAdminByCommand(platform.db, input) };
  };
  const activityOf = async (id: string) =>
    (
      await owner.query(
        "select action, target_id, details from platform_activity where staff_id = $1",
        [id],
      )
    ).rows;
  const clearAdmins = () =>
    owner.query(`update platform_staff set removed_at = now()
                 where role = 'admin' and removed_at is null`);

  test("refuses while an admin has a passkey, unless told that all are lost", async () => {
    await clearAdmins();
    const { credentialId } = await newStaff();
    const tokenHash = randomBytes(32);
    await startStaffSession(platform.db, { credentialId, counter: 1, tokenHash });
    const statuses = () =>
      withStaff(platform.db, tokenHash, "staff.manage", listStaff).then(
        (staff) => staff.length > 0,
        () => false,
      );
    const refused = await run();
    expect(refused.invited).toBe(false);
    expect(await activityOf(refused.id)).toEqual([]);
    expect(await statuses()).toBe(true);

    const rescued = await run(true);
    expect(rescued.invited).toBe(true);
    expect(await statuses()).toBe(false);
    expect(await activityOf(rescued.id)).toEqual([
      {
        action: "staff.invited_by_command",
        target_id: rescued.id,
        details: { lostPasskeys: true },
      },
    ]);
  });

  test("cancels other admins' unused links, so only the newest works", async () => {
    await clearAdmins();
    const results = await Promise.all([run(), run(), run()]);
    expect(results.every(({ invited }) => invited)).toBe(true);
    const { rows } = await owner.query(
      `select id from platform_staff
       where role = 'admin' and removed_at is null and invite_hash is not null`,
    );
    expect(rows).toHaveLength(1);
    expect(results.map(({ id }) => id)).toContain(rows[0].id);
  });

  test("cancels everyone's unused links when all passkeys are lost, and only then", async () => {
    await clearAdmins();
    const { rows } = await owner.query(
      `insert into platform_staff (full_name, role, invite_hash, invite_expires_at)
       values ('Invited', 'support', $1, now() + interval '1 day') returning id`,
      [randomBytes(32)],
    );
    const hasLink = async () =>
      (
        await owner.query(
          "select invite_hash is not null as link from platform_staff where id = $1",
          [rows[0].id],
        )
      ).rows[0].link;
    expect((await run()).invited).toBe(true);
    expect(await hasLink()).toBe(true);
    expect((await run(true)).invited).toBe(true);
    expect(await hasLink()).toBe(false);
  });

  test("leaves other staff's passkeys alone", async () => {
    const { id } = await newStaff("operations");
    expect((await run(true)).invited).toBe(true);
    const { rows } = await owner.query(
      "select version, credential_id is not null as passkey from platform_staff where id = $1",
      [id],
    );
    expect(rows[0]).toEqual({ version: 1, passkey: true });
  });
});
