import pg from "pg";
import { migrate } from "../src/migrate.ts";
import { resetTestDatabase, testUrls } from "../src/testing.ts";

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
 * Applies `0005` on top of an estate and two sessions that were there before it, as will happen
 * to real data. One session is for a number that was already blocked. `staff.test.ts` checks the
 * result.
 */
export const setup = async () => {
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
  await migrate(owner);
};
