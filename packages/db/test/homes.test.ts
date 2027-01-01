import { endOfLagosDay, lagosDate } from "@vento-living/domain";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, describe, expect, test, vi } from "vitest";
import {
  addHomes,
  addOccupancy,
  cancelEnd,
  changeLivesHere,
  connect,
  endOccupancy,
  getHome,
  listMyEstates,
  NoEstateAccess,
  renameHome,
  withEstate,
} from "../src/index.ts";
import { createEstate, testPhone, testUrls } from "../src/testing.ts";

const urls = testUrls("db");
const app = connect(urls.app, { max: 4 });
const platform = connect(urls.platform, { max: 2 });
const watcher = new pg.Client({ connectionString: urls.owner });
await watcher.connect();
const open: pg.Client[] = [];
afterAll(() =>
  Promise.all([app.close(), platform.close(), watcher.end(), ...open.map((c) => c.end())]),
);

/** A connection with the API's rights, working in one estate, for statements the API never sends. */
async function connectTo(estateId: string) {
  const client = new pg.Client({ connectionString: urls.app });
  await client.connect();
  open.push(client);
  await client.query("select set_config('app.estate_id', $1, false)", [estateId]);
  return client;
}

/** An estate with one empty home. */
async function setUp() {
  const { estateId } = await createEstate(platform.db, {
    name: "Test Estate",
    state: "Lagos",
    managementType: "association",
    principal: { fullName: "Test Contact", phone: testPhone() },
  });
  const db = await connectTo(estateId);
  const addHome = async (label: string): Promise<string> =>
    (
      await db.query("insert into homes (estate_id, label) values ($1, $2) returning id", [
        estateId,
        label,
      ])
    ).rows[0].id;
  const addUser = async () => {
    const phone = testPhone();
    const user = await db.query("insert into users (phone) values ($1) returning id", [phone]);
    const userId = user.rows[0].id as string;
    const person = await db.query(
      `insert into estate_people (estate_id, user_id, full_name, phone)
       values ($1, $2, 'Someone', $3) returning id`,
      [estateId, userId, phone],
    );
    return { userId, personId: person.rows[0].id as string };
  };
  const homeId = await addHome("House 1");
  type Link = { kind: string; livesHere?: boolean; under?: string; home?: string; person?: string };
  const link = async (values: Link, by = db): Promise<string> => {
    const person = values.person ?? (await addUser()).personId;
    const { rows } = await by.query(
      `insert into occupancies (estate_id, home_id, person_id, kind, lives_here, under_id)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [
        estateId,
        values.home ?? homeId,
        person,
        values.kind,
        values.livesHere ?? true,
        values.under ?? null,
      ],
    );
    return rows[0].id;
  };
  const endsAt = async (id: string): Promise<Date | null> =>
    (await db.query("select ends_at from occupancies where id = $1", [id])).rows[0].ends_at;
  const setEnd = (id: string, end: string | null, by = db) =>
    by.query(`update occupancies set own_ends_at = ${end ?? "null"} where id = $1`, [id]);
  return { estateId, db, homeId, addHome, addUser, link, endsAt, setEnd };
}

/** Waits until a connection is held up by another one. */
const isWaiting = (client: pg.Client) =>
  vi.waitFor(
    async () => {
      const { rows } = await watcher.query("select cardinality(pg_blocking_pids($1)) as by", [
        (client as unknown as { processID: number }).processID,
      ]);
      expect(rows[0].by).toBeGreaterThan(0);
    },
    { interval: 5, timeout: 3000 },
  );

describe("who can be in a home", () => {
  test.each(["owner", "tenant"])("the database refuses a second current %s", async (kind) => {
    const { link, setEnd, endsAt } = await setUp();
    const first = await link({ kind });
    const constraint = `occupancies_one_${kind}`;
    await expect(link({ kind })).rejects.toMatchObject({ constraint });
    // Someone with a last day to come still fills the place until then.
    await setEnd(first, "now() + interval '3 days'");
    await expect(link({ kind })).rejects.toMatchObject({ constraint });
    await setEnd(first, "clock_timestamp()");
    await link({ kind });
    expect(await endsAt(first)).not.toBeNull();
  });

  test("the database refuses links that make no sense", async () => {
    const { link, addHome, addUser } = await setUp();
    const { personId } = await addUser();
    const elsewhere = await link({ kind: "owner", livesHere: false });
    const tenant = await link({ kind: "tenant", person: personId });
    const member = await link({ kind: "household", under: tenant });
    const otherHome = await addHome("House 2");
    const wrong: [Parameters<typeof link>[0], string][] = [
      [{ kind: "household", under: tenant, person: personId }, "occupancies_one_link_each"],
      [{ kind: "tenant", livesHere: false }, "occupancies_only_owners_live_elsewhere"],
      [{ kind: "household" }, "occupancies_under_for_household"],
      [{ kind: "tenant", under: tenant }, "occupancies_under_for_household"],
      [{ kind: "household", under: member }, "occupancies_under_who_lives_here"],
      [{ kind: "household", under: elsewhere }, "occupancies_under_who_lives_here"],
      [{ kind: "household", under: tenant, home: otherHome }, "occupancies_under_same_home"],
    ];
    for (const [values, constraint] of wrong) {
      await expect(link(values), constraint).rejects.toMatchObject({ constraint });
    }
  });

  test("the API's role can't choose dates, move links or reopen ended ones", async () => {
    const { db, link, setEnd, estateId, homeId } = await setUp();
    const owner = await link({ kind: "owner" });
    for (const query of [
      "update occupancies set ends_at = null",
      "update occupancies set starts_at = now()",
      "update occupancies set kind = 'tenant'",
      "delete from occupancies",
      "delete from homes",
      "insert into occupancies (starts_at) values (now())",
      "insert into occupancies (ends_at) values (now())",
    ]) {
      await expect(db.query(query), query).rejects.toMatchObject({ code: "42501" });
    }
    await expect(setEnd(owner, "now() - interval '1 second'")).rejects.toMatchObject({
      constraint: "occupancies_end_not_past",
    });
    await setEnd(owner, "clock_timestamp()");
    for (const end of [null, "now() + interval '1 day'"]) {
      await expect(setEnd(owner, end)).rejects.toMatchObject({ constraint: "occupancies_ended" });
    }
    await db.query("update homes set archived_at = '2020-01-01' where id = $1", [homeId]);
    const { rows } = await db.query(
      "select archived_at > now() - interval '1 minute' as recent from homes where estate_id = $1",
      [estateId],
    );
    expect(rows).toEqual([{ recent: true }]);
    await expect(db.query("update homes set archived_at = null")).rejects.toMatchObject({
      constraint: "homes_archived",
    });
  });
});

describe("last days", () => {
  test("access works at 23:59:59 in Lagos and stops at 00:00:00", async () => {
    const end = endOfLagosDay("2027-03-10");
    const at = async (time: string) =>
      (
        await watcher.query("select is_current('2027-01-01', $1, $2) as yes", [
          end.toISOString(),
          time,
        ])
      ).rows[0].yes;
    expect(await at("2027-03-10T23:59:59+01:00")).toBe(true);
    expect(await at("2027-03-10T23:59:59.999999+01:00")).toBe(true);
    expect(await at("2027-03-11T00:00:00+01:00")).toBe(false);
  });

  test("a last day is stored as the next midnight in Lagos", async () => {
    const { estateId, homeId, link, addUser, db } = await setUp();
    const { userId, personId } = await addUser();
    const tenant = await link({ kind: "tenant", person: personId });
    const today = lagosDate(new Date());
    const home = await withEstate(app.db, { userId, estateId }, (access) =>
      endOccupancy(access, homeId, tenant, { version: 1, lastDay: today }),
    );
    expect(home.current).toMatchObject([
      { id: tenant, lastDay: today, endsAt: endOfLagosDay(today).toISOString() },
    ]);
    const { rows } = await db.query(
      "select to_char(ends_at at time zone 'Africa/Lagos', 'HH24:MI:SS.US') as time from occupancies",
    );
    expect(rows).toEqual([{ time: "00:00:00.000000" }]);
  });

  test("access stops by itself when the time comes, for the household too", async () => {
    const { estateId, link, addUser, setEnd } = await setUp();
    const [main, member] = [await addUser(), await addUser()];
    const tenant = await link({ kind: "tenant", person: main.personId });
    await link({ kind: "household", under: tenant, person: member.personId });
    const opens = ({ userId }: { userId: string }) =>
      withEstate(app.db, { userId, estateId }, async ({ roles }) => roles);
    await setEnd(tenant, "clock_timestamp() + interval '400 milliseconds'");
    for (const person of [main, member]) {
      expect(await opens(person)).toEqual([]);
      expect(await listMyEstates(app.db, person.userId)).toMatchObject([
        { id: estateId, roles: [] },
      ]);
    }
    for (const person of [main, member]) {
      await vi.waitFor(() => expect(opens(person)).rejects.toThrow(NoEstateAccess), {
        interval: 20,
        timeout: 3000,
      });
      expect(await listMyEstates(app.db, person.userId)).toEqual([]);
    }
  });

  test("cancelling gives each household member back their own date", async () => {
    const { link, endsAt, setEnd, db, homeId, estateId, addUser } = await setUp();
    const { userId, personId } = await addUser();
    const tenant = await link({ kind: "tenant", person: personId });
    const [none, earlier, later] = [
      await link({ kind: "household", under: tenant }),
      await link({ kind: "household", under: tenant }),
      await link({ kind: "household", under: tenant }),
    ];
    const day = async (n: number): Promise<Date> =>
      (await db.query("select date_trunc('day', now()) + make_interval(days => $1) as d", [n]))
        .rows[0].d;
    const [two, five, nine] = [await day(2), await day(5), await day(9)];
    await setEnd(earlier, `'${two.toISOString()}'`);
    await setEnd(later, `'${nine.toISOString()}'`);
    await setEnd(tenant, `'${five.toISOString()}'`);
    const ends = async () => {
      const dates: (Date | null)[] = [];
      for (const id of [tenant, none, earlier, later]) dates.push(await endsAt(id));
      return dates;
    };
    expect(await ends()).toEqual([five, five, two, five]);

    const inEstate = <T>(work: Parameters<typeof withEstate<T>>[2]) =>
      withEstate(app.db, { userId, estateId }, work);
    for (const id of [none, later]) {
      await expect(
        inEstate((access) => cancelEnd(access, homeId, id, { version: 1 })),
      ).rejects.toMatchObject({ code: "ends_with_main" });
    }
    const { current } = await inEstate((access) => getHome(access, homeId));
    expect(Object.fromEntries(current.map((p) => [p.id, p.endsWithMain]))).toEqual({
      [tenant]: false,
      [none]: true,
      [earlier]: false,
      // Their own date comes after the tenant's, so it isn't what stops them.
      [later]: true,
    });
    await inEstate((access) => cancelEnd(access, homeId, tenant, { version: 1 }));
    expect(await ends()).toEqual([null, null, two, nine]);

    // Ending now ends everyone at the same instant, whatever dates they had.
    await setEnd(tenant, "clock_timestamp()");
    const all = await ends();
    expect(all[0]).not.toBeNull();
    expect(new Set(all.map((end) => end?.getTime())).size).toBe(1);
  });
});

describe("two changes to one home at once, straight to the database", () => {
  test("a home can't be archived while someone is being added", async () => {
    const { estateId, homeId, link, db } = await setUp();
    const other = await connectTo(estateId);
    await db.query("begin");
    await link({ kind: "owner" });
    const archived = other.query("update homes set archived_at = now() where id = $1", [homeId]);
    const outcome = expect(archived).rejects.toMatchObject({
      constraint: "homes_archive_when_empty",
    });
    await isWaiting(other);
    await db.query("commit");
    await outcome;
  });

  test("nobody can be added while a home is being archived", async () => {
    const { estateId, homeId, link, db, addUser } = await setUp();
    const { personId: person } = await addUser();
    const other = await connectTo(estateId);
    await db.query("begin");
    await db.query("update homes set archived_at = now() where id = $1", [homeId]);
    const outcome = expect(link({ kind: "owner", person }, other)).rejects.toMatchObject({
      constraint: "homes_archived",
    });
    await isWaiting(other);
    await db.query("commit");
    await outcome;
  });

  test.each([
    ["now", "clock_timestamp()"],
    ["later", "now() + interval '2 days'"],
  ])("household added while the main person's end is set to %s", async (when, end) => {
    const { estateId, link, db, addUser, setEnd, endsAt } = await setUp();
    const { personId: person } = await addUser();
    const tenant = await link({ kind: "tenant" });
    const other = await connectTo(estateId);
    await db.query("begin");
    await setEnd(tenant, end);
    const added = link({ kind: "household", under: tenant, person }, other);
    if (when === "now") {
      const outcome = expect(added).rejects.toMatchObject({ constraint: "occupancies_ended" });
      await isWaiting(other);
      await db.query("commit");
      await outcome;
    } else {
      await isWaiting(other);
      await db.query("commit");
      expect(await endsAt(await added)).toEqual(await endsAt(tenant));
    }
  });

  test("a new tenant can move in as the old one's move-out is saved", async () => {
    const { estateId, link, db, addUser, setEnd } = await setUp();
    const { personId: person } = await addUser();
    const tenant = await link({ kind: "tenant" });
    const other = await connectTo(estateId);
    await db.query("begin");
    await setEnd(tenant, "clock_timestamp()");
    const next = link({ kind: "tenant", person }, other);
    await isWaiting(other);
    await db.query("commit");
    await expect(next).resolves.toEqual(expect.any(String));
  });
});

test("swapping two home names at once is refused, not an error", async () => {
  const { estateId, homeId, addHome, addUser, link } = await setUp();
  const second = await addHome("House 2");
  const { userId, personId } = await addUser();
  await link({ kind: "owner", person: personId });
  // Both hold their own home before either asks for the other's name, so each waits for the other.
  let ready = 0;
  const rename = (id: string, label: string) =>
    withEstate(app.db, { userId, estateId }, async (access) => {
      await access.tx.execute(sql`update homes set version = 2 where id = ${id}`);
      ready++;
      await vi.waitFor(() => expect(ready).toBe(2), { interval: 5 });
      return renameHome(access, id, { version: 2, label });
    }).catch((error) => error.code);
  const outcomes = await Promise.all([rename(homeId, "House 2"), rename(second, "House 1")]);
  // At least one gives up waiting. The other then finds the name still taken, or gives up too.
  expect(outcomes).toContain("busy");
  for (const outcome of outcomes) expect(["busy", "duplicate_homes"]).toContain(outcome);
});

test("changing where an owner lives leaves no gap between the two links", async () => {
  const { estateId, homeId, db, link, addUser } = await setUp();
  const { userId, personId } = await addUser();
  const owner = await link({ kind: "owner", person: personId });
  await withEstate(app.db, { userId, estateId }, (access) =>
    changeLivesHere(access, homeId, owner, { version: 1, livesHere: false }),
  );
  const { rows } = await db.query(
    `select new.starts_at = old.ends_at as joined from occupancies old, occupancies new
     where old.id = $1 and new.id <> old.id`,
    [owner],
  );
  expect(rows).toEqual([{ joined: true }]);
  // Someone who comes back later starts then, not where they left off.
  await db.query("update occupancies set own_ends_at = clock_timestamp() where ends_at is null");
  const back = await link({ kind: "owner", person: personId });
  const later = await db.query(
    `select (select starts_at from occupancies where id = $1)
       > (select max(ends_at) from occupancies) as later`,
    [back],
  );
  expect(later.rows).toEqual([{ later: true }]);
});

describe("temporary tables can't fool the rules", () => {
  test("the API's role can't make them", async () => {
    const { db } = await setUp();
    await expect(db.query("create temp table homes (id uuid)")).rejects.toMatchObject({
      code: "42501",
    });
  });

  test("even if it could, the rules still read the real tables", async () => {
    const { db, homeId, link } = await setUp();
    await link({ kind: "owner" });
    await watcher.query("grant temporary on database vento_test_db to vento_app");
    try {
      await db.query("create temp table occupancies (like public.occupancies)");
      const archive = db.query("update public.homes set archived_at = now() where id = $1", [
        homeId,
      ]);
      await expect(archive).rejects.toMatchObject({ constraint: "homes_archive_when_empty" });
    } finally {
      await watcher.query("revoke temporary on database vento_test_db from vento_app");
    }
  });

  test("every function of ours fixes where it looks", async () => {
    const { rows } = await watcher.query(`
      select proname as name,
             coalesce('search_path=pg_catalog, public, pg_temp' = any(proconfig), false)
               or prosqlbody is not null as fixed
      from pg_proc p
      where pronamespace = 'public'::regnamespace
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`);
    expect(rows.length).toBeGreaterThanOrEqual(8);
    expect(rows.filter(({ fixed }) => !fixed)).toEqual([]);
  });
});

test("homes and people never cross estates", async () => {
  const [mine, theirs] = [await setUp(), await setUp()];
  const { userId, personId } = await mine.addUser();
  await mine.link({ kind: "owner", person: personId });
  const theirPerson = await theirs.addUser();
  const theirTenant = await theirs.link({ kind: "tenant", person: theirPerson.personId });
  const asMe = <T>(work: Parameters<typeof withEstate<T>>[2]) =>
    withEstate(app.db, { userId, estateId: mine.estateId }, work);

  await expect(asMe((access) => getHome(access, theirs.homeId))).rejects.toMatchObject({
    code: "not_found",
  });
  const version = 1;
  const person = { personId };
  for (const attempt of [
    () => asMe((a) => addOccupancy(a, theirs.homeId, { version, kind: "tenant", person })),
    () =>
      asMe((a) =>
        addOccupancy(a, mine.homeId, {
          version,
          kind: "tenant",
          person: { personId: theirPerson.personId },
        }),
      ),
    () =>
      asMe((a) =>
        addOccupancy(a, mine.homeId, {
          version,
          kind: "household",
          underId: theirTenant,
          person: { fullName: "X", phone: testPhone() },
        }),
      ),
    () => asMe((a) => endOccupancy(a, mine.homeId, theirTenant, { version, lastDay: null })),
  ]) {
    await expect(attempt()).rejects.toMatchObject({ code: "not_found" });
  }
  // The same names are free in another estate.
  await expect(asMe((a) => addHomes(a, ["House 9"]))).resolves.toHaveLength(1);
  await theirs.addHome("House 9");
});

test("a signed-in person sees only their own links before choosing an estate", async () => {
  const { link, addUser } = await setUp();
  const [me, neighbour] = [await addUser(), await addUser()];
  const tenant = await link({ kind: "tenant", person: me.personId });
  await link({ kind: "household", under: tenant, person: neighbour.personId });
  const rows = await app.db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${me.userId}, true)`);
    return (await tx.execute(sql`select person_id from occupancies`)).rows;
  });
  expect(rows).toEqual([{ person_id: me.personId }]);
});
