import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, describe, expect, inject, test, vi } from "vitest";
import { scopeSettings } from "../src/access.ts";
import {
  addHomes,
  addOccupancy,
  appointCompany,
  changeLivesHere,
  checkHomes,
  connect,
  type EstateAccess,
  endAppointment,
  endCompanyAccess,
  endOccupancy,
  endRole,
  getHome,
  giveCompanyAccess,
  giveRole,
  listHomesToCheck,
  renamePerson,
  withCompany,
  withEstate,
} from "../src/index.ts";
import { setStaffScope } from "../src/staff-access.ts";
import { createCompany, createEstate, testPhone, testUrls } from "../src/testing.ts";
import { addBigEstate } from "./big-estate.ts";

const urls = testUrls("db");
const app = connect(urls.app, { max: 6 });
const platform = connect(urls.platform, { max: 2 });
/** Sees every row, and with triggers off can make things that happened months ago. */
const past = new pg.Client({ connectionString: urls.superuser });
await past.connect();
await past.query("set session_replication_role = replica");
afterAll(() => Promise.all([app.close(), platform.close(), past.end()]));

const userIdOf = async (phone: string): Promise<string> =>
  (await past.query("select id from users where phone = $1", [phone])).rows[0].id;

type Who = { userId: string; estateId: string; personId: string };
const as = <T>(who: Who, work: (access: EstateAccess) => Promise<T>) =>
  withEstate(app.db, who, work);

/** An estate with its contact, a manager and one empty home. */
async function setUp() {
  const phone = testPhone();
  const { estateId, principalId } = await createEstate(platform.db, {
    name: "Test Estate",
    state: "Lagos",
    managementType: "association",
    principal: { fullName: "Test Contact", phone },
  });
  const contact: Who = { userId: await userIdOf(phone), estateId, personId: principalId };
  const give = async (role: "manager" | "guard", fullName = `A ${role}`) => {
    const person = { fullName, phone: testPhone() };
    const { roleId, personId } = await as(contact, (access) => giveRole(access, person, role));
    return { userId: await userIdOf(person.phone), estateId, personId, roleId, person };
  };
  const manager = await give("manager");
  const [home] = await as(manager, (access) => addHomes(access, ["House 1"]));
  const homeId = home?.id ?? "";
  const moveIn = (by: Who, person: { fullName: string; phone: string } | { personId: string }) =>
    as(by, async (access) => {
      const { version } = await getHome(access, homeId);
      const input = { version, kind: "owner" as const, livesHere: true, person };
      return (await addOccupancy(access, homeId, input)).current[0]?.id ?? "";
    });
  const list = (who: Who = contact, limit = 100) =>
    as(who, (access) => listHomesToCheck(access, limit));
  const check = async (who: Who) => {
    const homes = (await list(who)).homes.map(({ homeId, seen }) => ({ homeId, seen }));
    await as(who, (access) => checkHomes(access, homes));
  };
  return { estateId, contact, manager, give, homeId, moveIn, list, check };
}
const resident = () => ({ fullName: "A Resident", phone: testPhone() });
const behindOf = async (id: string) =>
  (
    await past.query(
      `select added_by, added_at, checked_by, checked_at, starts_at from occupancies where id = $1`,
      [id],
    )
  ).rows[0];

describe("triggers run in the order the rules need", () => {
  test("PostgreSQL runs them by name", async () => {
    const order = async (table: string, event: number) =>
      (
        await past.query(
          // 1 is "for each row", 2 is "before", 4 is insert and 16 is update.
          `select tgname from pg_trigger where tgrelid = $1::regclass and not tgisinternal
             and tgtype & 3 = 3 and tgtype & $2 <> 0 order by tgname collate "C"`,
          [table, event],
        )
      ).rows.map(({ tgname }) => tgname);
    for (const event of [4, 16]) {
      expect(await order("occupancies", event)).toEqual([
        "occupancies_rules",
        "occupancies_stand_behind",
      ]);
    }
    expect(await order("estate_roles", 16)).toEqual([
      "estate_roles_before_end",
      "estate_roles_end_once",
    ]);
    expect(await order("company_estate_access", 16)).toEqual([
      "company_estate_access_before_end",
      "company_estate_access_rules",
    ]);
  });

  test("a role ends after the wait for the person, not before it", async () => {
    const { contact, manager, estateId } = await setUp();
    const holder = new pg.Client({ connectionString: urls.app });
    await holder.connect();
    try {
      await holder.query("begin");
      await holder.query("select take_person($1)", [manager.personId]);
      const ending = as(contact, (access) => endRole(access, manager.roleId));
      await new Promise((resolve) => setTimeout(resolve, 100));
      const { rows } = await holder.query("select clock_timestamp()::text as released");
      await holder.query("commit");
      await ending;
      const ended = await past.query(
        "select ended_at > $2::timestamptz as after from estate_roles where id = $1 and estate_id = $3",
        [manager.roleId, rows[0].released, estateId],
      );
      expect(ended.rows).toEqual([{ after: true }]);
    } finally {
      await holder.end();
    }
  });

  test("a company's own scope takes the same lock", async () => {
    const { contact } = await setUp();
    const phone = testPhone();
    const admin = { fullName: "Company Admin", phone };
    const { companyId, code } = await createCompany(platform.db, { name: "Lock Company", admin });
    const input = { code, companyId, currentId: null, triesKey: Buffer.alloc(32, 7) };
    await withEstate(app.db, contact, (access) => appointCompany(access, input), {
      exclusive: true,
    });
    const claim = { userId: await userIdOf(phone), companyId };
    const person = await withCompany(
      app.db,
      claim,
      (access) => giveCompanyAccess(access, access.memberId, contact.estateId),
      { change: true },
    );
    const accessId = person.estates[0]?.accessId ?? "";
    const { rows } = await past.query("select person_id from company_estate_access where id = $1", [
      accessId,
    ]);
    const end = () =>
      withCompany(app.db, claim, (access) => endCompanyAccess(access, accessId), { change: true });
    const holder = new pg.Client({ connectionString: urls.app });
    await holder.connect();
    try {
      await holder.query("begin");
      await holder.query("select take_person($1)", [rows[0].person_id]);
      // It waits half a second for the person, then says so.
      await expect(end()).rejects.toMatchObject({ code: "busy" });
      await holder.query("rollback");
      await expect(end()).resolves.toBeUndefined();
    } finally {
      await holder.end();
    }
  });
});

describe("who added and who checked", () => {
  test("come from the person acting, and a check replaces nothing in the past", async () => {
    const { contact, manager, moveIn, list, check } = await setUp();
    const link = await moveIn(manager, resident());
    const added = await behindOf(link);
    expect(added).toMatchObject({ added_by: manager.personId, checked_by: null, checked_at: null });
    expect(added.added_at).toEqual(added.starts_at);
    expect((await list()).total).toBe(0);
    await as(contact, (access) => endRole(access, manager.roleId));
    expect((await list()).total).toBe(1);
    await check(contact);
    expect(await behindOf(link)).toMatchObject({
      added_by: manager.personId,
      checked_by: contact.personId,
      checked_at: expect.any(Date),
    });
    expect((await list()).total).toBe(0);
  });

  test("carry over when whether an owner lives there changes, and only then", async () => {
    const { contact, manager, give, moveIn, check, homeId } = await setUp();
    const other = await give("manager");
    const person = resident();
    const first = await moveIn(manager, person);
    await as(contact, (access) => endRole(access, manager.roleId));
    const change = (id: string, livesHere: boolean) =>
      as(other, async (access) => {
        const { version } = await getHome(access, homeId);
        const home = await changeLivesHere(access, homeId, id, { version, livesHere });
        return home.current[0]?.id ?? "";
      });
    const without = ({ starts_at: _, ...rest }: Record<string, unknown>) => rest;
    // Before a check.
    const second = await change(first, false);
    expect(without(await behindOf(second))).toEqual(without(await behindOf(first)));
    await check(contact);
    const checked = await behindOf(second);
    expect(checked).toMatchObject({ added_by: manager.personId, checked_by: contact.personId });
    // And after one.
    const third = await change(second, true);
    expect(without(await behindOf(third))).toEqual(without(checked));
    // Someone who moved out and comes back is a new link, with nothing from before.
    await as(other, async (access) => {
      const { version } = await getHome(access, homeId);
      await endOccupancy(access, homeId, third, { version, lastDay: null });
    });
    expect(await behindOf(await moveIn(other, person))).toMatchObject({
      added_by: other.personId,
      checked_by: null,
    });
  });

  test("nobody can choose them, or check without saying who they are", async () => {
    const { estateId, contact, manager, homeId, moveIn } = await setUp();
    const link = await moveIn(manager, resident());
    const attempts: [ReturnType<typeof sql>, string][] = [
      ...["added_by", "added_at", "checked_by"].map((column): [ReturnType<typeof sql>, string] => [
        sql`update occupancies set ${sql.identifier(column)} = ${sql.identifier(column)}`,
        "permission denied for table occupancies",
      ]),
      ...["added_by", "added_at", "checked_by", "checked_at"].map(
        (column): [ReturnType<typeof sql>, string] => [
          sql`insert into occupancies (estate_id, home_id, person_id, kind, lives_here,
                                       ${sql.identifier(column)})
              values (${estateId}, ${homeId}, ${contact.personId}, 'tenant', true, null)`,
          "permission denied for table occupancies",
        ],
      ),
      [
        sql`update occupancies set checked_at = '2020-01-01' where id = ${link}`,
        "a check needs someone who made it",
      ],
    ];
    for (const [query, message] of attempts) {
      const trying = app.db.transaction(async (tx) => {
        await tx.execute(sql`select ${scopeSettings({ estateId })}`);
        await tx.execute(query);
      });
      await expect(trying).rejects.toMatchObject({ cause: { code: "42501", message } });
    }
    // The time asked for doesn't count either.
    await as(manager, ({ tx }) =>
      tx.execute(sql`update occupancies set checked_at = '2020-01-01' where id = ${link}`),
    );
    const { checked_at, starts_at } = await behindOf(link);
    expect(checked_at.getTime()).toBeGreaterThanOrEqual(starts_at.getTime());
  });

  test("the database refuses a check of your own home, except from the contact", async () => {
    const { contact, manager, moveIn, homeId } = await setUp();
    const check = (who: Who) =>
      as(who, ({ tx }) =>
        tx.execute(sql`update occupancies set checked_at = now() where home_id = ${homeId}`),
      );
    await moveIn(manager, { personId: manager.personId });
    await expect(check(manager)).rejects.toMatchObject({ code: "own_home" });
    await check(contact);
    await as(contact, (access) => giveRole(access, { personId: contact.personId }, "manager"));
    const own = await setUp();
    await own.moveIn(own.manager, { personId: own.contact.personId });
    await as(own.contact, ({ tx }) =>
      tx.execute(sql`update occupancies set checked_at = now() where home_id = ${own.homeId}`),
    );
  });

  test("the person acting is cleared by every other scope, and never stays on a connection", async () => {
    const { contact } = await setUp();
    const acting = sql`select current_person_id() as id`;
    for (const clear of [
      sql`select ${scopeSettings({ estateId: contact.estateId })}`,
      sql`select ${scopeSettings({ userId: contact.userId })}`,
      sql`select ${scopeSettings({ companyId: contact.estateId, memberId: contact.userId })}`,
      null,
    ]) {
      await as(contact, async ({ tx }) => {
        expect((await tx.execute(acting)).rows).toEqual([{ id: contact.personId }]);
        if (clear) await tx.execute(clear);
        else await setStaffScope(tx, contact.userId, contact.estateId);
        expect((await tx.execute(acting)).rows).toEqual([{ id: null }]);
      });
    }
    const single = connect(urls.app, { max: 1 });
    try {
      await withEstate(single.db, contact, async () => {});
      expect((await single.db.execute(acting)).rows).toEqual([{ id: null }]);
    } finally {
      await single.close();
    }
  });
});

describe("homes from before this existed", () => {
  const read = async () => {
    const { rows } = await past.query(`
      select h.label, a.full_name as by, o.added_at, o.starts_at, o.checked_by, o.checked_at,
             (select min(f.starts_at) from occupancies f join audit_log e on e.target_id = f.id
              where f.home_id = h.id and e.action = 'occupancy.added' and e.actor_id = o.added_by
             ) as first_start
      from occupancies o
      join homes h on h.id = o.home_id
      join estates s on s.id = o.estate_id and s.name = 'Estate Before Checks'
      left join estate_people a on a.id = o.added_by
      where o.ends_at is null order by h.label`);
    return rows;
  };

  test("take whoever added the person from the history", async () => {
    const [added, changed, unknown] = await read();
    expect(added).toMatchObject({ label: "Added", by: "First Manager" });
    expect(added.added_at).toEqual(added.starts_at);
    // The latest time they were added, and not whoever changed it after that.
    expect(changed).toMatchObject({ label: "Changed", by: "Second Manager" });
    expect(changed.added_at).toEqual(changed.first_start);
    expect(changed.added_at.getTime()).toBeLessThan(changed.starts_at.getTime());
    expect(unknown).toMatchObject({ label: "Unknown", by: null, added_at: null });
    for (const row of [added, changed, unknown]) {
      expect(row).toMatchObject({ checked_by: null, checked_at: null });
    }
  });

  test("are listed by the same rules", async () => {
    const userId = await userIdOf("+2348099000005");
    const { rows } = await past.query("select id from estates where name = 'Estate Before Checks'");
    const { total, homes } = await withEstate(app.db, { userId, estateId: rows[0].id }, (access) =>
      listHomesToCheck(access, 100),
    );
    expect(total).toBe(3);
    expect(homes.map(({ label, people }) => [label, people[0]?.standsBehind?.name])).toEqual([
      ["Added", "First Manager"],
      ["Changed", "Second Manager"],
      ["Unknown", undefined],
    ]);
  });

  test("take it from what the app itself wrote too", async () => {
    const estate = "Estate Before Checks, By The App";
    const { rows } = await past.query(
      `select h.label, o.kind, a.full_name as by, o.checked_by,
              -- The start of the link that the latest entry for adding them is about.
              o.added_at = (
                select max(f.starts_at) from audit_log e join occupancies f on f.id = e.target_id
                where e.action = 'occupancy.added' and f.home_id = o.home_id
                  and f.person_id = o.person_id and f.kind = o.kind) as "from",
              o.added_at = o.starts_at as "sameLink"
       from occupancies o join homes h on h.id = o.home_id
       join estates s on s.id = o.estate_id and s.name = $1
       left join estate_people a on a.id = o.added_by
       where o.ends_at is null order by h.label, o.id`,
      [estate],
    );
    const link = (label: string, by: string, sameLink = true, kind = "owner") => ({
      ...{ label, kind, by, checked_by: null, from: true, sameLink },
    });
    expect(rows).toEqual([
      link("App 1 added", "App First"),
      link("App 2 changed twice", "App First", false),
      link("App 3 moved out and back, then changed", "App Second", false),
      link("App 4 by the company", "App Company"),
      link("App 5 household", "App Second", true, "tenant"),
      link("App 5 household", "App First", true, "household"),
      link("App 6 move-out cancelled", "App First"),
      link("App 7 tenant, then owner", "App Second", false),
    ]);

    // Nobody has stopped managing, so nothing is listed until someone does.
    const userId = await userIdOf("+2348099000010");
    const estateId = (await past.query("select id from estates where name = $1", [estate])).rows[0]
      .id;
    const contact = { userId, estateId };
    const labels = async () =>
      (await withEstate(app.db, contact, (access) => listHomesToCheck(access, 100))).homes.map(
        ({ label }) => label.slice(0, 5),
      );
    expect(await labels()).toEqual([]);
    const roleOf = async (name: string) =>
      (
        await past.query(
          `select r.id from estate_roles r join estate_people p on p.id = r.person_id
           where r.estate_id = $1 and p.full_name = $2`,
          [estateId, name],
        )
      ).rows[0].id;
    const second = await roleOf("App Second");
    await withEstate(app.db, contact, (access) => endRole(access, second));
    expect(await labels()).toEqual(["App 3", "App 5", "App 7"]);
    const { rows: current } = await past.query(
      "select id from management_appointments where estate_id = $1",
      [estateId],
    );
    await withEstate(app.db, contact, (access) => endAppointment(access, current[0].id), {
      exclusive: true,
    });
    expect(await labels()).toEqual(["App 3", "App 4", "App 5", "App 7"]);
  });

  // Without them it took half a minute for 27,500 links.
  test("are counted before they are matched with the history", () => {
    expect(inject("countedByMigration")).toEqual(["audit_log", "occupancies"]);
  });

  test("row security and every trigger are back on", async () => {
    const { rows: tables } = await past.query(`
      select relname from pg_class where relname in ('occupancies', 'audit_log')
        and relrowsecurity and relforcerowsecurity order by 1`);
    expect(tables.map(({ relname }) => relname)).toEqual(["audit_log", "occupancies"]);
    const { rows: off } = await past.query(`
      select tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid
      where c.relnamespace = 'public'::regnamespace and t.tgenabled <> 'O'`);
    expect(off).toEqual([]);
  });
});

describe("a request that started before something else was saved", () => {
  test("shows who was added since, by the clock and not by when it started", async () => {
    const { contact, manager, give, homeId, moveIn } = await setUp();
    const other = await give("manager");
    await moveIn(manager, resident());
    await as(contact, (access) => endRole(access, manager.roleId));
    await as(contact, async (access) => {
      const before = await listHomesToCheck(access, 100);
      expect(before.homes[0]?.people).toHaveLength(1);
      await as(other, async (access) => {
        const { version, current } = await getHome(access, homeId);
        const underId = current[0]?.id ?? "";
        await addOccupancy(access, homeId, {
          version,
          ...{ kind: "household", underId, person: { ...resident(), fullName: "Just Added" } },
        });
      });
      const after = await listHomesToCheck(access, 100);
      expect(after.homes[0]?.people.map(({ fullName }) => fullName)).toEqual([
        "A Resident",
        "Just Added",
      ]);
      // What was shown before is refused, and what is shown now is checked whole.
      const ask = ({ homes }: typeof after) =>
        checkHomes(
          access,
          homes.map(({ homeId, seen }) => ({ homeId, seen })),
        );
      await expect(ask(before)).rejects.toMatchObject({ code: "changed" });
      await ask(after);
    });
    const { rows } = await past.query(
      "select checked_by from occupancies where home_id = $1 and ends_at is null",
      [homeId],
    );
    expect(rows).toEqual([{ checked_by: contact.personId }, { checked_by: contact.personId }]);
  });

  test("leaves out someone who moved out since", async () => {
    const { contact, manager, give, homeId, moveIn } = await setUp();
    const other = await give("manager");
    const link = await moveIn(manager, resident());
    await as(contact, (access) => endRole(access, manager.roleId));
    await as(contact, async (access) => {
      expect((await listHomesToCheck(access, 100)).total).toBe(1);
      await as(other, async (access) => {
        const { version } = await getHome(access, homeId);
        await endOccupancy(access, homeId, link, { version, lastDay: null });
      });
      expect(await listHomesToCheck(access, 100)).toEqual({ total: 0, homes: [] });
    });
  });
});

describe("what a check makes others wait for", () => {
  const connection = async () => {
    const client = new pg.Client({ connectionString: urls.app });
    await client.connect();
    return client;
  };
  const codeOf = (work: Promise<unknown>) =>
    work.then(
      () => "saved",
      (error: { code?: string }) => error.code,
    );

  test("one that will be refused never waits for a person, so it can't hold up their role's end", async () => {
    const { contact, manager, homeId, moveIn, list } = await setUp();
    await moveIn(manager, { personId: manager.personId });
    const ask = (who: Who, seen: string) =>
      codeOf(as(who, (access) => checkHomes(access, [{ homeId, seen }])));
    const holder = await connection();
    try {
      await holder.query("begin");
      await holder.query("select take_person($1)", [manager.personId]);
      // Not listed.
      expect(await ask(contact, "x")).toBe("changed");
      await past.query(
        "update occupancies set added_by = null, added_at = null where home_id = $1",
        [homeId],
      );
      const seen = (await list()).homes[0]?.seen ?? "";
      expect(await ask(contact, "x")).toBe("changed");
      expect(await ask(manager, seen)).toBe("own_home");
      // One that is fine does wait for them.
      expect(await ask(contact, seen)).toBe("busy");
      await holder.query("rollback");
      expect(await ask(contact, seen)).toBe("saved");
    } finally {
      await holder.end();
    }
  });

  test.each([
    ["homes", "select 1 from homes where id = $1 for update"],
    [
      "people",
      "select take_person(person_id) from occupancies where home_id = $1 and ends_at is null",
    ],
  ])("gives up soon when many %s come free one after another", async (_name, lock) => {
    const { contact, manager, list } = await setUp();
    const added = await as(manager, (access) =>
      addHomes(
        access,
        Array.from({ length: 8 }, (_, n) => `Slow ${n}`),
      ),
    );
    for (const { id } of added) {
      await as(manager, (access) =>
        addOccupancy(access, id, {
          version: 1,
          ...{ kind: "owner", livesHere: true, person: resident() },
        }),
      );
    }
    await as(contact, (access) => endRole(access, manager.roleId));
    const homes = (await list()).homes.map(({ homeId, seen }) => ({ homeId, seen }));
    expect(homes).toHaveLength(8);
    // In the order the check takes them, each free less than half a second after the one before.
    const order = await past.query(
      `select home_id as id from occupancies where home_id = any($1::uuid[])
       order by ${lock.includes("take_person") ? "person_id" : "home_id"}`,
      [homes.map(({ homeId }) => homeId)],
    );
    const holders = await Promise.all(order.rows.map(connection));
    try {
      for (const [n, { id }] of order.rows.entries()) {
        await holders[n]?.query("begin");
        await holders[n]?.query("select set_config('app.estate_id', $1, true)", [contact.estateId]);
        expect((await holders[n]?.query(lock, [id]))?.rows).toHaveLength(1);
      }
      const freeing = holders.map(async (holder, n) => {
        await new Promise((resolve) => setTimeout(resolve, 400 * (n + 1)));
        await holder.query("rollback");
      });
      const started = performance.now();
      const answer = await codeOf(as(contact, (access) => checkHomes(access, homes)));
      const took = performance.now() - started;
      expect(answer).toBe("busy");
      // It did wait for more than one, and stopped well before a change of company would.
      expect(took).toBeGreaterThan(550);
      expect(took).toBeLessThan(1400);
      await Promise.all(freeing);
    } finally {
      await Promise.all(holders.map((holder) => holder.end()));
    }
    // And the transaction's own limits are as they were.
    await as(contact, async (access) => {
      const limits = async () =>
        (
          await access.tx.execute(
            sql`select current_setting('statement_timeout') as s, current_setting('lock_timeout') as l`,
          )
        ).rows;
      const before = await limits();
      expect(before).toEqual([{ s: "15s", l: "500ms" }]);
      await checkHomes(access, homes);
      expect(await limits()).toEqual(before);
    });
  });

  test("a statement stopped half way is busy, and a slow one is logged without its values", async () => {
    const { contact } = await setUp();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const slow = as(contact, async ({ tx }) => {
        await tx.execute(sql`select set_config('statement_timeout', '50ms', true)`);
        await tx.execute(sql`select pg_sleep(5), ${"Private Name"}::text`);
      });
      expect(await codeOf(slow)).toBe("busy");
      expect(logged.mock.calls).toEqual([
        ['{"error":"statement_timeout","code":"57014","query":"select pg_sleep(5), $1::text"}'],
      ]);
      logged.mockClear();
      // What PostgreSQL says when a wait for a lock runs out just as the lock comes free.
      const stopped = as(contact, ({ tx }) =>
        tx.execute(sql`select pg_cancel_backend(pg_backend_pid()), pg_sleep(1)`),
      );
      expect(await codeOf(stopped)).toBe("busy");
      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });
});

test("a corrected name, of the person or of who stands behind them, is a change", async () => {
  const { contact, manager, homeId, moveIn, list } = await setUp();
  await moveIn(manager, resident());
  await as(contact, (access) => endRole(access, manager.roleId));
  const { rows } = await past.query("select person_id as id from occupancies where home_id = $1", [
    homeId,
  ]);
  for (const [id, previousName] of [
    [rows[0].id, "A Resident"],
    [manager.personId, "A manager"],
  ]) {
    const seen = (await list()).homes[0]?.seen ?? "";
    await as(contact, (access) =>
      renamePerson(access, id, { fullName: `New ${previousName}`, previousName }),
    );
    const check = as(contact, (access) => checkHomes(access, [{ homeId, seen }]));
    await expect(check).rejects.toMatchObject({ code: "changed" });
  }
});

describe("gaps and dates", () => {
  /** A home whose person was added by the manager. Times are in the past, to the microsecond. */
  const start = async () => {
    const estate = await setUp();
    const link = await estate.moveIn(estate.manager, resident());
    const { rows } = await past.query("select person_id from occupancies where id = $1", [link]);
    const personId = rows[0].person_id as string;
    const addedAt = (when: string) =>
      past.query(`update occupancies set added_at = ${when}, starts_at = ${when} where id = $1`, [
        link,
      ]);
    const hold = (who: string, role: string, from: string, to: string | null) =>
      past.query(
        `insert into estate_roles (estate_id, person_id, role, started_at, ended_at)
         values ($1, $2, $3, ${from}, ${to})`,
        [estate.estateId, who, role],
      );
    const clear = (who: string) =>
      past.query("delete from estate_roles where person_id = $1", [who]);
    const line = async () => (await estate.list()).homes[0] ?? null;
    return { ...estate, link, personId, addedAt, hold, clear, line };
  };
  const stopped = "'2026-06-30T12:00:00Z'::timestamptz";
  const began = "'2026-01-01T00:00:00Z'::timestamptz";

  test("coming back after any gap still lists the home, and no gap doesn't", async () => {
    const { manager, hold, clear, addedAt, line } = await start();
    await clear(manager.personId);
    await addedAt("'2026-02-01T00:00:00Z'::timestamptz");
    await hold(manager.personId, "manager", began, stopped);
    await hold(manager.personId, "manager", stopped, null);
    expect(await line()).toBeNull();
    await clear(manager.personId);
    await hold(manager.personId, "manager", began, stopped);
    await hold(manager.personId, "manager", `${stopped} + interval '1 microsecond'`, null);
    expect(await line()).toMatchObject({ people: [{ reasons: ["nobody_stands_behind"] }] });
  });

  test("recent means 90 days of 24 hours, to the microsecond", async () => {
    const { manager, hold, clear, addedAt, line } = await start();
    await clear(manager.personId);
    await hold(manager.personId, "manager", began, stopped);
    // They came back and left again. Only the first stop counts.
    await hold(manager.personId, "manager", `${stopped} + interval '1 day'`, "now()");
    await addedAt(`${stopped} - interval '2160 hours'`);
    expect((await line())?.group).toBe("recent");
    await addedAt(`${stopped} - interval '2160 hours 0.000001 seconds'`);
    expect((await line())?.group).toBe("other");
  });

  test("a role lost and given back is still a loss, until someone checks", async () => {
    const { contact, personId, hold, clear, line, check } = await start();
    await hold(personId, "guard", began, stopped);
    await hold(personId, "staff", stopped, null);
    // One role followed by another with no gap was never a last role.
    expect(await line()).toBeNull();
    await clear(personId);
    await hold(personId, "guard", began, stopped);
    await hold(personId, "guard", `${stopped} + interval '1 hour'`, null);
    expect(await line()).toMatchObject({
      group: "one_by_one",
      people: [{ reasons: ["had_role"], standsBehind: { did: "added" } }],
    });
    await check(contact);
    expect(await line()).toBeNull();
  });

  test("losing manager access counts even with another role", async () => {
    const { personId, hold, line } = await start();
    await hold(personId, "committee", began, null);
    expect(await line()).toBeNull();
    await hold(personId, "manager", began, stopped);
    expect(await line()).toMatchObject({ people: [{ reasons: ["was_manager"] }] });
  });

  test("a clock that went backwards can't break the list", async () => {
    const { estateId, personId, hold, line } = await start();
    await hold(personId, "guard", stopped, null);
    // An appointment that seems to end before the access it gave began.
    const company = await past.query(
      `insert into management_companies (name, code) values ('Backwards', $1) returning id`,
      [Array.from({ length: 8 }, () => "ABCDEFGH"[Math.floor(Math.random() * 8)]).join("")],
    );
    const ids = [estateId, company.rows[0].id, personId];
    await past.query(
      `with a as (insert into management_appointments (estate_id, company_id, started_at, ended_at)
                  values ($1, $2, ${began}, ${stopped}) returning id),
       m as (insert into company_members (company_id, user_id, full_name, is_admin, created_at)
             select $2, user_id, 'Someone', false, ${began} from estate_people where id = $3
             returning id)
       insert into company_estate_access
         (estate_id, appointment_id, company_id, member_id, person_id, started_at)
       select $1, a.id, $2, m.id, $3, ${stopped} + interval '1 second' from a, m`,
      ids,
    );
    expect(await line()).toBeNull();
  });
});

describe("a big estate beside four others", () => {
  const estates: { estateId: string; userId: string }[] = [];

  test("the list, the count and a check of 50 are quick, and look nobody up in turn", async () => {
    for (let n = 0; n < 5; n++) estates.push(await addBigEstate(past, `Big Estate ${n}`));
    const claim = estates[2];
    if (!claim) throw new Error("No estate");
    const timed = async <T>(work: (access: EstateAccess) => Promise<T>) => {
      const started = performance.now();
      const result = await withEstate(app.db, claim, work);
      return { result, took: performance.now() - started };
    };
    // The machine can stop for a moment, which makes one try slow. Slow code makes them all slow.
    const quickest = async <T>(work: (access: EstateAccess, attempt: number) => Promise<T>) => {
      const tries = [];
      for (const attempt of [0, 1, 2]) tries.push(await timed((access) => work(access, attempt)));
      return tries.reduce((best, one) => (one.took < best.took ? one : best));
    };
    // Before PostgreSQL has counted the new rows, and after.
    for (const counted of [false, true]) {
      if (counted) await past.query("analyze");
      const count = await quickest((access) => listHomesToCheck(access, 0));
      const list = await quickest((access) => listHomesToCheck(access, 100));
      const whole = await timed((access) => listHomesToCheck(access, 1000));
      expect(list.result.total).toBe(counted ? 850 : 1000);
      expect(count.result).toEqual({ total: list.result.total, homes: [] });
      expect(list.result.homes).toHaveLength(100);
      expect(list.result.homes.every(({ people }) => people.length === 5)).toBe(true);
      const toCheck = whole.result.homes
        .filter(({ group }) => group !== "one_by_one")
        .slice(0, 150)
        .map(({ homeId, seen }) => ({ homeId, seen }));
      expect(toCheck).toHaveLength(150);
      const check = await quickest((access, attempt) =>
        checkHomes(access, toCheck.slice(attempt * 50, (attempt + 1) * 50)),
      );
      for (const { took } of [count, list, check]) expect(took).toBeLessThan(1000);

      // How often each table was read, from PostgreSQL's own account of the same queries.
      await withEstate(app.db, claim, async (access) => {
        const queries: Parameters<typeof access.tx.execute>[0][] = [];
        const execute = (query: Parameters<typeof access.tx.execute>[0]) => {
          queries.push(query);
          return access.tx.execute(query);
        };
        const tx = { execute } as unknown as EstateAccess["tx"];
        await listHomesToCheck({ ...access, tx }, 1000);
        expect(queries).toHaveLength(3);
        for (const query of queries) {
          const { rows } = await access.tx.execute(
            sql`explain (analyze, format json) ${query as ReturnType<typeof sql>}`,
          );
          const plan = JSON.stringify(rows);
          const reads = [...plan.matchAll(/"Relation Name":"([^"]+)".*?"Actual Loops":(\d+)/g)].map(
            ([, table, loops]) => ({ table, loops: Number(loops) }),
          );
          expect(reads.length).toBeGreaterThan(0);
          for (const { table, loops } of reads) {
            // A home's name may be looked up for each home. Nothing is, for each person.
            expect(loops, table).toBeLessThanOrEqual(table === "homes" ? 1000 : 60);
          }
        }
      });
    }
  }, 60_000);
});
