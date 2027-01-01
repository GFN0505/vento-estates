import type { LagosDate } from "@vento-living/domain";
import { sql } from "drizzle-orm";
import pg from "pg";
import type { TestProject } from "vitest/node";
import {
  addHomes,
  addOccupancy,
  appointCompany,
  cancelEnd,
  changeLivesHere,
  connect,
  type EstateAccess,
  endOccupancy,
  getHome,
  giveCompanyAccess,
  giveRole,
  withCompany,
  withEstate,
} from "../src/index.ts";
import { migrate } from "../src/migrate.ts";
import { createCompany, createEstate, resetTestDatabase, testUrls } from "../src/testing.ts";

/**
 * Applies `0006` on top of an estate that has a manager, a home and history. `companies.test.ts`
 * checks the result.
 */
async function addEstateBeforeCompanies(owner: string) {
  const client = new pg.Client({ connectionString: owner });
  await client.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('app.estate_id', uuidv7()::text, true)");
    await client.query(
      "select set_up_estate('Estate Before Companies', 'Lagos', 'manager', 'Old Contact', '+2348099000003')",
    );
    // The owner's rows are hidden from it too, except for the three tables its functions use.
    await client.query("alter table homes no force row level security");
    await client.query("alter table occupancies no force row level security");
    await client.query("alter table audit_log no force row level security");
    await client.query(`
      with u as (insert into users (phone) values ('+2348099000004') returning id, phone),
      p as (insert into estate_people (estate_id, user_id, full_name, phone)
            select current_estate_id(), id, 'Old Manager', phone from u returning id),
      r as (insert into estate_roles (estate_id, person_id, role)
            select current_estate_id(), id, 'manager' from p returning id, person_id)
      insert into audit_log (estate_id, actor_kind, actor_id, action, target_id, details)
      select current_estate_id(), 'person', person_id, 'role.given', id,
             jsonb_build_object('personId', person_id, 'role', 'manager') from r`);
    await client.query(
      "insert into homes (estate_id, label) values (current_estate_id(), 'Old House')",
    );
    await client.query(`
      insert into occupancies (estate_id, home_id, person_id, kind, lives_here)
      select h.estate_id, h.id, p.id, 'owner', true
      from homes h join estate_people p on p.estate_id = h.estate_id
      where h.label = 'Old House' and p.full_name = 'Old Contact'`);
    for (const table of ["homes", "occupancies", "audit_log"]) {
      await client.query(`alter table ${table} force row level security`);
    }
    await client.query("commit");
  } finally {
    await client.end();
  }
}

/**
 * Applies `0008` on top of homes with every kind of history. `home-checks.test.ts` checks the
 * result. Each statement is saved by itself, as separate requests would be.
 */
async function addHomesBeforeChecks(owner: string) {
  const client = new pg.Client({ connectionString: owner });
  await client.connect();
  const one = async (query: string, values: unknown[] = []): Promise<string> =>
    (await client.query(query, values)).rows[0].id;
  const hidden = ["estate_people", "homes", "occupancies", "audit_log"];
  try {
    await client.query("select set_config('app.estate_id', uuidv7()::text, false)");
    await client.query(
      "select set_up_estate('Estate Before Checks', 'Lagos', 'manager', 'Check Contact', '+2348099000005')",
    );
    for (const table of hidden) {
      await client.query(`alter table ${table} no force row level security`);
    }
    const person = (name: string, phone: string) =>
      one(
        `with u as (insert into users (phone) values ($2) returning id, phone)
         insert into estate_people (estate_id, user_id, full_name, phone)
         select current_estate_id(), id, $1, phone from u returning id`,
        [name, phone],
      );
    const first = await person("First Manager", "+2348099000006");
    const second = await person("Second Manager", "+2348099000007");
    const resident = await person("Old Resident", "+2348099000008");
    const home = (label: string) =>
      one("insert into homes (estate_id, label) values (current_estate_id(), $1) returning id", [
        label,
      ]);
    const insert = `insert into occupancies (estate_id, home_id, person_id, kind, lives_here)
                    values (current_estate_id(), $1, $2, 'owner', $3) returning id`;
    const record = (action: string, by: string, homeId: string, link: string) =>
      client.query(
        `insert into audit_log (estate_id, actor_kind, actor_id, action, target_id, details)
         values (current_estate_id(), 'person', $2, $1, $4,
                 jsonb_build_object('homeId', $3::uuid, 'personId', $5::uuid, 'kind', 'owner'))`,
        [action, by, homeId, link, resident],
      );
    const add = async (homeId: string, by: string) => {
      const link = await one(insert, [homeId, resident, true]);
      await record("occupancy.added", by, homeId, link);
      return link;
    };
    const end = (link: string) =>
      client.query("update occupancies set own_ends_at = clock_timestamp() where id = $1", [link]);
    /** As the API does, in one transaction. */
    const change = async (homeId: string, link: string, livesHere: boolean, by: string) => {
      await client.query("begin");
      await end(link);
      const next = await one(insert, [homeId, resident, livesHere]);
      await record("occupancy.lives_here_changed", by, homeId, next);
      await client.query("commit");
      return next;
    };

    await add(await home("Added"), first);
    // Moved out and added again by someone else, then changed twice.
    const changed = await home("Changed");
    await end(await add(changed, first));
    const away = await change(changed, await add(changed, second), false, first);
    await change(changed, away, true, first);
    // Added again with nothing in the history. The entry for the first time must not count.
    const unknown = await home("Unknown");
    await end(await add(unknown, first));
    await one(insert, [unknown, resident, true]);

    for (const table of hidden) {
      await client.query(`alter table ${table} force row level security`);
    }
  } finally {
    await client.end();
  }
}

/**
 * The same, but saved by the app's own code, so the history is exactly what it writes. Nothing it
 * uses to add, change or end a link is different since `0007`. The dates are all from now.
 */
async function addHomesByTheApp() {
  const urls = testUrls("db");
  const app = connect(urls.app, { max: 2 });
  const platform = connect(urls.platform, { max: 1 });
  const superuser = new pg.Client({ connectionString: urls.superuser });
  await superuser.connect();
  const userIdOf = async (phone: string): Promise<string> =>
    (await superuser.query("select id from users where phone = $1", [phone])).rows[0].id;
  let phones = 10;
  const nextPhone = () => `+23480990000${phones++}`;
  try {
    const contactPhone = nextPhone();
    const { estateId } = await createEstate(platform.db, {
      name: "Estate Before Checks, By The App",
      state: "Lagos",
      managementType: "manager",
      principal: { fullName: "App Contact", phone: contactPhone },
    });
    type By = { userId: string; estateId: string };
    const as = <T>(by: By, work: (access: EstateAccess) => Promise<T>, exclusive = false) =>
      withEstate(app.db, by, work, { exclusive });
    const contact = { userId: await userIdOf(contactPhone), estateId };
    const manager = async (fullName: string): Promise<By> => {
      const person = { fullName, phone: nextPhone() };
      await as(contact, (access) => giveRole(access, person, "manager"));
      return { userId: await userIdOf(person.phone), estateId };
    };
    const first = await manager("App First");
    const second = await manager("App Second");
    const admin = { fullName: "App Company", phone: nextPhone() };
    const { companyId, code } = await createCompany(platform.db, { name: "App Homes", admin });
    const company = { userId: await userIdOf(admin.phone), estateId };
    const appointing = { code, companyId, currentId: null, triesKey: Buffer.alloc(32, 8) };
    await as(contact, (access) => appointCompany(access, appointing), true);
    await withCompany(
      app.db,
      { userId: company.userId, companyId },
      (access) => giveCompanyAccess(access, access.memberId, estateId),
      { change: true },
    );

    /** Each change reads the home first, as a screen does. Answers with who is there now. */
    const home = async (label: string) => {
      const [added] = await as(first, (access) => addHomes(access, [label]));
      const homeId = added?.id ?? "";
      const change =
        <Input>(
          work: (access: EstateAccess, homeId: string, input: Input) => ReturnType<typeof getHome>,
        ) =>
        (by: By, input: (now: Awaited<ReturnType<typeof getHome>>) => Input) =>
          as(by, async (access) => work(access, homeId, input(await getHome(access, homeId))));
      return {
        add: change(addOccupancy),
        end: change((access, id, input: { version: number; lastDay: null }) =>
          getHome(access, id).then(({ current }) =>
            endOccupancy(access, id, current[0]?.id ?? "", input),
          ),
        ),
        endLater: change((access, id, input: { version: number }) =>
          getHome(access, id).then(({ current }) =>
            endOccupancy(access, id, current[0]?.id ?? "", {
              ...input,
              lastDay: "2099-12-31" as LagosDate,
            }),
          ),
        ),
        cancel: change((access, id, input: { version: number }) =>
          getHome(access, id).then(({ current }) =>
            cancelEnd(access, id, current[0]?.id ?? "", input),
          ),
        ),
        live: change((access, id, input: { version: number; livesHere: boolean }) =>
          getHome(access, id).then(({ current }) =>
            changeLivesHere(access, id, current[0]?.id ?? "", input),
          ),
        ),
      };
    };
    const person = () => ({ fullName: "App Resident", phone: nextPhone() });
    const owner =
      (who = person(), livesHere = true) =>
      ({ version }: { version: number }) => ({
        version,
        kind: "owner" as const,
        livesHere,
        person: who,
      });
    const version = ({ version }: { version: number }) => ({ version });

    await (await home("App 1 added")).add(first, owner());

    const changed = await home("App 2 changed twice");
    await changed.add(first, owner());
    await changed.live(second, (now) => ({ ...version(now), livesHere: false }));
    await changed.live(second, (now) => ({ ...version(now), livesHere: true }));

    const back = await home("App 3 moved out and back, then changed");
    const same = person();
    await back.add(first, owner(same));
    await back.live(first, (now) => ({ ...version(now), livesHere: false }));
    await back.end(first, (now) => ({ ...version(now), lastDay: null }));
    await back.add(second, owner(same, false));
    await back.live(first, (now) => ({ ...version(now), livesHere: true }));

    await (await home("App 4 by the company")).add(company, owner());

    const family = await home("App 5 household");
    await family.add(second, ({ version }) => ({ version, kind: "tenant", person: person() }));
    await family.add(first, ({ version, current }) => ({
      version,
      kind: "household",
      underId: current[0]?.id ?? "",
      person: person(),
    }));

    const kept = await home("App 6 move-out cancelled");
    await kept.add(first, owner());
    await kept.endLater(second, version);
    await kept.cancel(second, version);

    // They were the tenant first, added by someone else.
    const bought = await home("App 7 tenant, then owner");
    await bought.add(first, ({ version }) => ({ version, kind: "tenant", person: same }));
    await bought.end(first, (now) => ({ ...version(now), lastDay: null }));
    await bought.add(second, owner(same));
    await bought.live(first, (now) => ({ ...version(now), livesHere: false }));
  } finally {
    await Promise.all([app.close(), platform.close(), superuser.end()]);
  }
}

/**
 * Applies `0009` on top of two homes with a tenant and a household member, one of them checked.
 * Saved by the app's own code, except that the check only changes `checked_at`, as the app did
 * then. `residents.test.ts` checks the result.
 */
async function addHouseholdsBeforeResidents(): Promise<string> {
  const urls = testUrls("db");
  const app = connect(urls.app, { max: 2 });
  const platform = connect(urls.platform, { max: 1 });
  const superuser = new pg.Client({ connectionString: urls.superuser });
  await superuser.connect();
  const person = (fullName: string, phone: string) => ({ fullName, phone: `+23480990001${phone}` });
  const idsOf = async ({ phone }: { phone: string }): Promise<{ userId: string }> =>
    (await superuser.query(`select id as "userId" from users where phone = $1`, [phone])).rows[0];
  try {
    const principal = person("Households Contact", "01");
    const { estateId } = await createEstate(platform.db, {
      name: "Estate Before Residents",
      state: "Lagos",
      managementType: "association",
      principal,
    });
    const contact = { ...(await idsOf(principal)), estateId };
    const adding = person("Households Manager", "02");
    await withEstate(app.db, contact, (access) => giveRole(access, adding, "manager"));
    const manager = { ...(await idsOf(adding)), estateId };
    for (const [n, label] of ["Checked", "Not Checked"].entries()) {
      await withEstate(app.db, manager, async (access) => {
        const [home] = await addHomes(access, [label]);
        const homeId = home?.id ?? "";
        const { version, current } = await addOccupancy(access, homeId, {
          ...{ version: 1, kind: "tenant" },
          person: person(`${label} Tenant`, `1${n}`),
        });
        await addOccupancy(access, homeId, {
          ...{ version, kind: "household", underId: current[0]?.id ?? "" },
          person: person(`${label} Member`, `2${n}`),
        });
      });
    }
    await withEstate(app.db, contact, ({ tx }) =>
      tx.execute(sql`
        update occupancies set checked_at = now()
        where home_id = (select id from homes where label = 'Checked')`),
    );
    return estateId;
  } finally {
    await Promise.all([app.close(), platform.close(), superuser.end()]);
  }
}

/**
 * Applies `0005` on top of an estate and two sessions that were there before it, as will happen
 * to real data. One session is for a number that was already blocked. `staff.test.ts` checks the
 * result.
 */
export const setup = async (project: TestProject) => {
  await resetTestDatabase("db", "0004_harden_homes.sql");
  const { owner, platform } = testUrls("db");
  const before = new pg.Client({ connectionString: platform });
  await before.connect();
  try {
    const { rows } = await before.query("select uuidv7() as id");
    const estateId = rows[0].id;
    await before.query("begin");
    await before.query("select set_config('app.estate_id', $1, true)", [estateId]);
    // Just after midnight in Lagos, and still the day before in UTC.
    await before.query(
      `insert into estates (id, name, state, management_type, created_at)
       values ($1, 'Estate From Before', 'Lagos', 'manager', '2026-11-30T23:30:00Z')`,
      [estateId],
    );
    await before.query(
      `insert into audit_log (estate_id, actor_kind, action)
       values ($1, 'platform', 'estate.created')`,
      [estateId],
    );
    await before.query("commit");
  } finally {
    await before.end();
  }
  const database = new pg.Client({ connectionString: owner });
  await database.connect();
  try {
    await database.query(`
      with people as (
        insert into users (phone, status)
        values ('+2348099000001', 'active'), ('+2348099000002', 'blocked') returning id, phone
      )
      insert into sessions (user_id, token_hash, client, expires_at)
      select id, sha256(phone::bytea), 'web', now() + interval '1 day' from people`);
  } finally {
    await database.end();
  }
  await migrate(owner, "0005_internal_admin.sql");
  await addEstateBeforeCompanies(owner);
  await migrate(owner, "0007_quick_policies.sql");
  await addHomesBeforeChecks(owner);
  await addHomesByTheApp();
  const superuser = new pg.Client({ connectionString: testUrls("db").superuser });
  await superuser.connect();
  try {
    // So only the migration itself can count the rows.
    const tables = ["occupancies", "audit_log"];
    for (const table of tables) {
      await superuser.query(`alter table ${table} set (autovacuum_enabled = false)`);
    }
    await superuser.query("delete from pg_statistic where starelid = any($1::regclass[])", [
      tables,
    ]);
    await migrate(owner, "0008_homes_to_check.sql");
    const { rows } = await superuser.query<{ name: string }>(
      "select distinct tablename as name from pg_stats where tablename = any($1) order by 1",
      [tables],
    );
    project.provide(
      "countedByMigration",
      rows.map(({ name }) => name),
    );
    for (const table of tables) {
      await superuser.query(`alter table ${table} reset (autovacuum_enabled)`);
    }
    const estateId = await addHouseholdsBeforeResidents();
    const links = async () =>
      (
        await superuser.query<{ link: Record<string, unknown> }>(
          "select to_jsonb(o) as link from occupancies o where estate_id = $1 order by id",
          [estateId],
        )
      ).rows.map(({ link }) => link);
    const before = await links();
    await migrate(owner);
    project.provide("householdsBeforeResidents", { before, after: await links() });
  } finally {
    await superuser.end();
  }
};

declare module "vitest" {
  export interface ProvidedContext {
    /** The tables that `0008` gathered statistics for. */
    countedByMigration: string[];
    /** Every link in one estate, just before and just after `0009`. */
    householdsBeforeResidents: Record<"before" | "after", Record<string, unknown>[]>;
  }
}
