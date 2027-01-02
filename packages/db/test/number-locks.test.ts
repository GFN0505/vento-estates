import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, describe, expect, test } from "vitest";
import { blockPhone, unblockPhone } from "../src/accounts.ts";
import {
  addCompanyPerson,
  addHomes,
  addHouseholdMember,
  addOccupancy,
  appointCompany,
  checkHomes,
  connect,
  currentRolesOf,
  type EstateAccess,
  endAppointment,
  endCompanyAccess,
  endRole,
  findPerson,
  getCurrentCompany,
  getHome,
  giveCompanyAccess,
  giveRole,
  listHomesToCheck,
  Refused,
  renamePerson,
  rolesEverHeld,
  withCompany,
  withEstate,
  withHome,
} from "../src/index.ts";
import { type StaffAccess, setStaffScope } from "../src/staff-access.ts";
import { createCompany, createEstate, testPhone, testUrls } from "../src/testing.ts";

// Two people who add the same number at the same moment must not be able to tell whether it was
// known. So these look at what the second one waits for, and not at how long.

const urls = testUrls("db");
const named = (url: string) => `${url}?application_name=number-locks`;
const app = connect(named(urls.app), { max: 12 });
const platform = connect(named(urls.platform), { max: 3 });
/** Sees every row, and every wait. */
const watcher = new pg.Pool({ connectionString: urls.superuser, max: 4 });
const holder = new pg.Client({ connectionString: urls.superuser });
await holder.connect();
afterAll(() => Promise.all([app.close(), platform.close(), watcher.end(), holder.end()]));

type Who = { userId: string; estateId: string };
type Tenant = Who & { homeId: string };
const userOf = async (phone: string): Promise<string> =>
  (await watcher.query("select id from users where phone = $1", [phone])).rows[0].id;

async function newEstate() {
  const phone = testPhone();
  const { estateId } = await createEstate(platform.db, {
    name: "Test Estate",
    state: "Lagos",
    managementType: "association",
    principal: { fullName: "Test Contact", phone },
  });
  const contact: Who = { estateId, userId: await userOf(phone) };
  const managerPhone = testPhone();
  await withEstate(app.db, contact, (access) =>
    giveRole(access, { fullName: "Test Manager", phone: managerPhone }, "manager"),
  );
  const manager: Who = { estateId, userId: await userOf(managerPhone) };
  const addHome = async (label: string) =>
    (await withEstate(app.db, manager, (access) => addHomes(access, [label])))[0]?.id ?? "";
  const newTenant = async (label: string): Promise<Tenant> => {
    const homeId = await addHome(label);
    const phone = testPhone();
    await moveIn(manager, homeId, phone);
    return { estateId, homeId, userId: await userOf(phone) };
  };
  return { contact, manager, newTenant, addHome };
}
async function newCompany() {
  const phone = testPhone();
  const admin = { fullName: "First Admin", phone };
  const made = await createCompany(platform.db, { name: "Test Company", admin });
  return { ...made, userId: await userOf(phone) };
}
type Company = Awaited<ReturnType<typeof newCompany>>;

const moveIn = (by: Who, homeId: string, phone: string) =>
  withEstate(app.db, by, async (access) => {
    const { version } = await getHome(access, homeId);
    const person = { fullName: "A Tenant", phone };
    await addOccupancy(access, homeId, { version, person, kind: "tenant" });
  });
const keysOf = ({ userId }: Who) => ({
  tries: Buffer.from(userId.replaceAll("-", ""), "hex"),
  switches: Buffer.from(`switches ${userId}`),
});
/** As a resident does. `after` runs before it is saved. */
const add = (by: Tenant, phone: string, after = async () => {}) =>
  withEstate(app.db, by, (access) =>
    withHome(access, by.homeId, "household.manage", async (home) => {
      const person = { fullName: "Typed Name", phone };
      const added = await addHouseholdMember(home, person, keysOf(by));
      if (added instanceof Refused) throw added;
      await after();
      return added.people.map(({ name }) => name);
    }),
  );
const appoint = (contact: Who, { code, companyId }: Company) =>
  withEstate(
    app.db,
    contact,
    async (access) => {
      const currentId = (await getCurrentCompany(access))?.id ?? null;
      await appointCompany(access, { code, companyId, currentId, triesKey: Buffer.alloc(32) });
    },
    { exclusive: true },
  );
const inCompany = <T>(company: Company, work: Parameters<typeof withCompany<T>>[2]) =>
  withCompany(app.db, company, work, { change: true });
const addColleague = (company: Company, phone: string) =>
  inCompany(company, (access) =>
    addCompanyPerson(access, { fullName: "Colleague", phone, isAdmin: false }),
  );
/** As our staff do. Setting up any estate adds this member of staff. */
const asStaff = (work: (access: StaffAccess) => Promise<void>) =>
  platform.db.transaction(async (tx) => {
    const staffId = "00000000-0000-7000-8000-000000000001";
    await setStaffScope(tx, staffId);
    await work({ tx, staffId, fullName: "Test Staff", role: "operations", sessionId: "" });
  });

/** What each of this file's requests that has to wait is waiting for, and for how many others. */
const waits = async () =>
  (
    await watcher.query(
      `select a.wait_event as "for", cardinality(pg_blocking_pids(a.pid)) as behind, a.query
       from pg_stat_activity a
       where a.application_name = 'number-locks' and a.wait_event_type = 'Lock'`,
    )
  ).rows;

/**
 * Starts a change that should have to wait, and answers with what it waits for. It gives up by
 * itself after half a second, which a busy machine can miss, and then saves nothing. So it is
 * started again. One that finishes without being seen to wait is a failure.
 */
async function seenWaiting<T>(change: () => Promise<T>) {
  const until = performance.now() + 20_000;
  for (;;) {
    const result = change();
    let ended: { error?: unknown } | undefined;
    result.then(
      () => {
        ended = {};
      },
      (error: unknown) => {
        ended = { error };
      },
    );
    // One look isn't taken in an instant. It can pair a wait with the statement before it, or show
    // one that is just ending as behind nobody. So two looks in a row must agree.
    let before = "";
    while (!ended) {
      const now = await waits();
      const same = JSON.stringify(now) === before;
      before = JSON.stringify(now);
      if (same && now.length > 0 && now.every(({ behind }) => behind > 0)) return { now, result };
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const wasBusy = ended.error instanceof Refused && ended.error.code === "busy";
    if (!wasBusy) throw new Error("It didn't wait", { cause: ended.error });
    if (performance.now() > until) throw new Error("It was never seen to wait");
  }
}

describe("two residents who add the same number at once", () => {
  test.each(["one estate", "two estates"])(
    "wait for each other in the same way, known or not, in %s",
    async (where) => {
      const mine = await newEstate();
      const theirs = where === "one estate" ? mine : await newEstate();
      const first = await theirs.newTenant("House 1");
      const second = await mine.newTenant("House 2");
      const elsewhere = await newEstate();
      const [isNew, knownToBoth, knownHere, knownThere, knownElsewhere] = [
        testPhone(),
        testPhone(),
        testPhone(),
        testPhone(),
        testPhone(),
      ];
      await moveIn(mine.manager, await mine.addHome("House 3"), knownToBoth);
      await moveIn(mine.manager, await mine.addHome("House 4"), knownHere);
      await moveIn(theirs.manager, await theirs.addHome("House 5"), knownThere);
      await moveIn(elsewhere.manager, await elsewhere.addHome("House 6"), knownElsewhere);
      if (theirs !== mine) {
        await moveIn(theirs.manager, await theirs.addHome("House 7"), knownToBoth);
      }

      const seen = [];
      for (const phone of [isNew, knownToBoth, knownHere, knownThere, knownElsewhere]) {
        let finish = () => {};
        const held = new Promise<void>((resolve) => {
          finish = resolve;
        });
        let added = () => {};
        const isAdded = new Promise<void>((resolve) => {
          added = resolve;
        });
        const one = add(first, phone, () => {
          added();
          return held;
        });
        let two: ReturnType<typeof add> | undefined;
        try {
          await Promise.race([isAdded, one]);
          const waiting = await seenWaiting(() => add(second, phone));
          two = waiting.result;
          seen.push(waiting.now);
        } finally {
          finish();
        }
        expect(await one).toContain("Typed Name");
        // It may have given up before the first one finished.
        const again = await two.catch(() => add(second, phone));
        expect(again).toContain("Typed Name");
      }
      const lock = { for: "advisory", behind: 1, query: expect.stringContaining("'number:'") };
      expect(seen).toEqual(Array(5).fill([lock]));
      for (const wait of seen) expect(wait).toEqual(seen[0]);
    },
  );
});

describe("everything that adds or changes a number waits for its turn", () => {
  const kinds = ["a new number", "a known number"];
  const numberFor = async (kind: string) => {
    const phone = testPhone();
    if (kind === "a known number") {
      await watcher.query("insert into users (phone) values ($1)", [phone]);
    }
    return phone;
  };
  /** Each makes what it needs, and answers with the change. */
  const changes: Record<string, (phone: string) => Promise<() => Promise<unknown>>> = {
    "a resident": async (phone) => {
      const tenant = await (await newEstate()).newTenant("House 1");
      return () => add(tenant, phone);
    },
    "moving someone in": async (phone) => {
      const { manager, addHome } = await newEstate();
      const homeId = await addHome("House 1");
      return () => moveIn(manager, homeId, phone);
    },
    "giving a role": async (phone) => {
      const { contact } = await newEstate();
      const person = { fullName: "A Guard", phone };
      return () => withEstate(app.db, contact, (access) => giveRole(access, person, "guard"));
    },
    "adding to a company": async (phone) => {
      const company = await newCompany();
      return () => addColleague(company, phone);
    },
    "giving company access": async (phone) => {
      const [{ contact }, company] = [await newEstate(), await newCompany()];
      await appoint(contact, company);
      const { id } = await addColleague(company, phone);
      return () => inCompany(company, (access) => giveCompanyAccess(access, id, contact.estateId));
    },
    "setting up an estate": async (phone) => () =>
      createEstate(platform.db, {
        name: "Test Estate",
        state: "Lagos",
        managementType: "association",
        principal: { fullName: "Test Contact", phone },
      }),
    "setting up a company": async (phone) => () =>
      createCompany(platform.db, { name: "Company", admin: { fullName: "Admin", phone } }),
    "blocking a number": async (phone) => {
      await newEstate();
      return () => asStaff((access) => blockPhone(access, { phone, reason: "lost_phone" }));
    },
    "unblocking a number": async (phone) => {
      await newEstate();
      await asStaff((access) => blockPhone(access, { phone, reason: "lost_phone" }));
      return () => asStaff((access) => unblockPhone(access, phone));
    },
  };
  test.each(Object.keys(changes).flatMap((name) => kinds.map((kind) => [name, kind] as const)))(
    "%s, with %s",
    async (name, kind) => {
      const phone = await numberFor(kind);
      const change = await changes[name]?.(phone);
      if (!change) throw new Error("No such change");
      let result: Promise<unknown> | undefined;
      await holder.query("begin");
      try {
        await holder.query(
          "select pg_advisory_xact_lock(hashtextextended('number:' || $1::text, 0))",
          [phone],
        );
        const waiting = await seenWaiting(change);
        result = waiting.result;
        expect(waiting.now).toMatchObject([{ for: "advisory", behind: 1 }]);
      } finally {
        await holder.query("rollback");
      }
      // It may have given up before the lock was free.
      await result?.catch(change);
    },
  );
});

test("no two kinds of change that use one number ever wait for each other", async () => {
  const one = await newEstate();
  const two = await newEstate();
  const company = await newCompany();
  const nextCompany = await newCompany();
  await appoint(one.contact, company);
  await appoint(two.contact, company);
  const phones = [testPhone(), testPhone()];
  const colleagues: string[] = [];
  for (const phone of phones) colleagues.push((await addColleague(company, phone)).id);
  const tenants = [
    await one.newTenant("House 1"),
    await one.newTenant("House 2"),
    await two.newTenant("House 1"),
  ];

  const until = performance.now() + 4_000;
  const done = new Map<string, number>();
  const pick = <T>(from: T[]) => from[Math.floor(Math.random() * from.length)] as T;
  const estate = () => pick([one, two]);
  const person = () => ({ fullName: "Typed Name", phone: pick(phones) });
  const withPerson = (access: EstateAccess) => findPerson(access, person());
  const changes: Record<string, () => Promise<unknown>> = {
    add: async () => {
      const tenant = pick(tenants);
      await watcher.query("delete from sign_in_tries where ip_hash = $1", [keysOf(tenant).tries]);
      await add(tenant, pick(phones));
    },
    "manager adds": () => {
      // To the same homes, as household of the same tenant.
      const { homeId, estateId } = pick(tenants);
      const { manager } = estateId === one.contact.estateId ? one : two;
      return withEstate(app.db, manager, async (access) => {
        const { version, current } = await getHome(access, homeId);
        const underId = current.find(({ kind }) => kind === "tenant")?.id ?? "";
        await addOccupancy(access, homeId, {
          version,
          person: person(),
          kind: "household",
          underId,
        });
      });
    },
    "member goes": () =>
      // So there is someone to add again.
      watcher.query(
        `update occupancies set own_ends_at = clock_timestamp()
         where home_id = $1 and kind = 'household' and ends_at is null`,
        [pick(tenants).homeId],
      ),
    "role given": () =>
      withEstate(app.db, estate().contact, (access) => giveRole(access, person(), "guard")),
    "role ended": () =>
      withEstate(app.db, estate().contact, async (access) => {
        const found = await withPerson(access);
        for (const { id } of found ? await currentRolesOf(access, found.id) : []) {
          await endRole(access, id);
        }
      }),
    renamed: () =>
      withEstate(app.db, estate().contact, async (access) => {
        const found = await withPerson(access);
        if (!found) return;
        await rolesEverHeld(access, found.id);
        await renamePerson(access, found.id, {
          fullName: "Typed  name",
          previousName: found.fullName,
        });
      }),
    "access given": () =>
      inCompany(company, (access) =>
        giveCompanyAccess(access, pick(colleagues), estate().contact.estateId),
      ),
    "access ended": () =>
      inCompany(company, async (access) => {
        const { rows } = await access.tx.execute<{ id: string }>(sql`
          select id from company_estate_access
          where member_id = ${pick(colleagues)} and ended_at is null limit 1`);
        if (rows[0]) await endCompanyAccess(access, rows[0].id);
      }),
    checked: () => {
      const { contact } = estate();
      return withEstate(app.db, contact, async (access) => {
        const { homes } = await listHomesToCheck(access, 50);
        for (const { homeId, seen } of homes) await checkHomes(access, [{ homeId, seen }]);
      });
    },
    "company changed": async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      const { contact } = estate();
      await appoint(contact, pick([company, nextCompany]));
      await withEstate(
        app.db,
        contact,
        async (access) => {
          const current = await getCurrentCompany(access);
          if (current) await endAppointment(access, current.id);
        },
        { exclusive: true },
      );
      await appoint(contact, company);
    },
    blocked: () =>
      asStaff(async (access) => {
        const phone = pick(phones);
        await blockPhone(access, { phone, reason: "lost_phone" });
        await unblockPhone(access, phone);
      }),
  };
  const loops = Object.entries(changes).map(async ([name, change]) => {
    while (performance.now() < until) {
      const saved = await change().then(
        () => true,
        (error: unknown) => {
          if (error instanceof Refused) return false;
          throw error;
        },
      );
      if (saved) done.set(name, (done.get(name) ?? 0) + 1);
    }
  });

  // A wait gives up before PostgreSQL looks for a deadlock, so look for one here. A real one lasts
  // half a second. One look alone isn't enough, because the waits change while it is being made.
  let since = 0;
  let longest = 0;
  const watch = async () => {
    while (performance.now() < until) {
      const { rows } = await watcher.query(`
        with recursive waits as materialized (
          select a.pid, b.pid as behind from pg_stat_activity a, unnest(pg_blocking_pids(a.pid)) b(pid)
          where a.application_name = 'number-locks' and a.wait_event_type = 'Lock'),
        path as (select pid as start, behind from waits
          union select p.start, w.behind from path p join waits w on w.pid = p.behind)
        select 1 from path where start = behind limit 1`);
      if (rows.length === 0) since = 0;
      else {
        since ||= performance.now();
        longest = Math.max(longest, performance.now() - since);
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  await Promise.all([...loops, watch()]);
  expect(longest).toBeLessThan(200);
  // Or it would prove nothing.
  expect([...done.keys()].sort()).toEqual(Object.keys(changes).sort());
}, 30_000);
