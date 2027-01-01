import { getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { setScope } from "../src/access.ts";
import {
  appointCompany,
  assertSafeRole,
  connect,
  giveCompanyAccess,
  listCompanyPeople,
  NoEstateAccess,
  withCompany,
  withEstate,
} from "../src/index.ts";
import * as platformSchema from "../src/platform-schema.ts";
import * as schema from "../src/schema.ts";
import { createCompany, createEstate, testPhone, testUrls } from "../src/testing.ts";

const urls = testUrls("db");
const app = connect(urls.app, { max: 4 });
const platform = connect(urls.platform, { max: 2 });
const owner = new pg.Client({ connectionString: urls.owner });

const newEstate = (phone = testPhone()) =>
  createEstate(platform.db, {
    name: "Test Estate",
    state: "Lagos",
    managementType: "association",
    principal: { fullName: "Test Contact", phone },
  });

/** Runs one statement as the API's role inside an estate and reports what happened. */
async function runIn(estateId: string, query: ReturnType<typeof sql>) {
  try {
    return await app.db.transaction(async (tx) => {
      await setScope(tx, { estateId });
      const result = await tx.execute(query);
      return { rows: result.rows, count: result.rowCount ?? 0, refused: null, message: "" };
    });
  } catch (error) {
    const { code = "unknown", message = "" } =
      (error as { cause?: { code?: string; message?: string } }).cause ?? {};
    return { rows: [], count: 0, refused: code, message };
  }
}

const refusedByPermission = "42501";

await owner.connect();
const { rows: tables } = await owner.query<{ name: string; key: string }>(`
  select c.relname as name,
         case when c.relname = 'estates' then 'id' else 'estate_id' end as key
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    and (c.relname = 'estates' or exists (
      select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'estate_id'))
  order by 1`);

/** Platform staff never see homes, people, roles or an estate's history. */
const hiddenFromPlatform = [
  "audit_log",
  "company_estate_access",
  "estate_people",
  "estate_roles",
  "homes",
  "management_appointments",
  "occupancies",
];

const userWith = async (phone: string): Promise<string> =>
  (await owner.query("select id from users where phone = $1", [phone])).rows[0].id;

/** One row in every estate table, added as the API would. */
async function seed(estateId: string, contactPhone: string) {
  const home = sql`insert into homes (estate_id, label) values (${estateId}, 'House 1')`;
  expect(await runIn(estateId, home)).toMatchObject({ count: 1, refused: null });
  const added = await runIn(
    estateId,
    sql`insert into occupancies (estate_id, home_id, person_id, kind, lives_here)
        select h.estate_id, h.id, p.id, 'owner', true
        from homes h join estate_people p on p.estate_id = h.estate_id
        where h.estate_id = ${estateId}`,
  );
  expect(added).toMatchObject({ count: 1, refused: null });

  const phone = testPhone();
  const admin = { fullName: "Company Admin", phone };
  const { companyId, code } = await createCompany(platform.db, { name: "Test Company", admin });
  await withEstate(
    app.db,
    { userId: await userWith(contactPhone), estateId },
    (access) =>
      appointCompany(access, { code, companyId, currentId: null, triesKey: Buffer.alloc(32) }),
    { exclusive: true },
  );
  const claim = { userId: await userWith(phone), companyId };
  return withCompany(
    app.db,
    claim,
    async (access) => {
      await giveCompanyAccess(access, access.memberId, estateId);
      return { companyId, memberId: access.memberId, code, userId: claim.userId };
    },
    { change: true },
  );
}

const phoneA = testPhone();
let a: string;
let b: string;
type Company = Awaited<ReturnType<typeof seed>>;
let companyA: Company;
let companyB: Company;
beforeAll(async () => {
  a = (await newEstate(phoneA)).estateId;
  const phoneB = testPhone();
  b = (await newEstate(phoneB)).estateId;
  companyA = await seed(a, phoneA);
  companyB = await seed(b, phoneB);
});
afterAll(async () => {
  await Promise.all([app.close(), platform.close(), owner.end()]);
});

test("the estate tables are found", () => {
  expect(tables.map((t) => t.name)).toEqual(
    expect.arrayContaining([
      "audit_log",
      "company_estate_access",
      "estate_people",
      "estate_roles",
      "estates",
      "homes",
      "management_appointments",
      "occupancies",
    ]),
  );
});

describe.each(tables)("$name", ({ name, key }) => {
  const table = sql.identifier(name);
  const column = sql.identifier(key);

  test("has forced row-level security and a policy", async () => {
    const { rows } = await owner.query(
      `select relrowsecurity, relforcerowsecurity,
              exists (select 1 from pg_policy where polrelid = c.oid) as has_policy
       from pg_class c where oid = $1::regclass`,
      [name],
    );
    expect(rows[0]).toEqual({
      relrowsecurity: true,
      relforcerowsecurity: true,
      has_policy: true,
    });
  });

  test("shows only this estate's rows", async () => {
    const own = await runIn(a, sql`select ${column} as estate from ${table}`);
    // A table with no test rows would make every check below pass for nothing.
    expect(own.count, `add a row to ${name} when creating the test estates`).toBeGreaterThan(0);
    expect(new Set(own.rows.map((row) => row.estate))).toEqual(new Set([a]));
    const other = await runIn(a, sql`select 1 from ${table} where ${column} = ${b}`);
    expect(other).toMatchObject({ count: 0, refused: null });
  });

  test("shows a signed-in person only rows from their own estates", async () => {
    const { rows: users } = await owner.query("select id from users where phone = $1", [phoneA]);
    const rows = await app.db.transaction(async (tx) => {
      await setScope(tx, { userId: users[0].id });
      return (await tx.execute(sql`select ${column} as estate from ${table}`)).rows;
    });
    expect(rows.filter((row) => row.estate !== a)).toEqual([]);
  });

  test("is hidden from platform staff, except the list of estates", async () => {
    for (const scope of [{ estateId: a }, { userId: a }]) {
      const read = platform.db.transaction(async (tx) => {
        await setScope(tx, scope);
        return (await tx.execute(sql`select ${column} as estate from ${table}`)).rows;
      });
      if (hiddenFromPlatform.includes(name)) {
        await expect(read).rejects.toMatchObject({ cause: { code: refusedByPermission } });
      } else {
        expect(name).toBe("estates");
        expect((await read).map((row) => row.estate)).toEqual(expect.arrayContaining([a, b]));
      }
    }
  });

  test("shows nothing when no estate is set", async () => {
    const { rows } = await app.db.execute(sql`select 1 from ${table}`);
    expect(rows).toHaveLength(0);
  });

  test("refuses changes and deletes in another estate", async () => {
    const { rows: columns } = await owner.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = $1
         and has_column_privilege('vento_app', $1::regclass, column_name, 'update')`,
      [name],
    );
    for (const { column_name } of columns) {
      const col = sql.identifier(column_name);
      const query = sql`update ${table} set ${col} = ${col} where ${column} = ${b}`;
      expect(await runIn(a, query)).toMatchObject({ count: 0, refused: null });
    }
    const deleted = await runIn(a, sql`delete from ${table} where ${column} = ${b}`);
    expect(deleted.count).toBe(0);
    expect([null, refusedByPermission]).toContain(deleted.refused);
  });

  test("refuses moving a row to another estate", async () => {
    const moved = await runIn(a, sql`update ${table} set ${column} = ${b}`);
    expect(moved.refused).toBe(refusedByPermission);
  });

  test("refuses adding a row to another estate", async () => {
    const [row] = (await runIn(b, sql`select to_jsonb(t) as row from ${table} t limit 1`)).rows;
    const copy = JSON.stringify(row?.row);
    const { rows: columns } = await owner.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = $1
         and has_column_privilege('vento_app', $1::regclass, column_name, 'insert')`,
      [name],
    );
    // Use only columns the API may fill. Otherwise the missing grant refuses the row, and a
    // broken policy would go unnoticed.
    const allowed = columns.map(({ column_name }) => sql.identifier(column_name));
    const list = allowed.length > 0 ? sql.join(allowed, sql`, `) : column;
    const added = await runIn(
      a,
      sql`insert into ${table} (${list})
          select ${list} from jsonb_populate_record(null::${table}, ${copy}::jsonb)`,
    );
    expect(added.refused).toBe(refusedByPermission);
    expect(added.message).toBe(
      allowed.length > 0
        ? `new row violates row-level security policy for table "${name}"`
        : `permission denied for table ${name}`,
    );
  });
});

describe("one company and another", () => {
  const readAs = (scope: Parameters<typeof setScope>[1], name: string, column: string) =>
    app.db.transaction(async (tx) => {
      await setScope(tx, scope);
      const { rows } = await tx.execute(
        sql`select ${sql.identifier(column)} as value from ${sql.identifier(name)}`,
      );
      return rows.map((row) => row.value);
    });
  const scopeOf = ({ companyId, memberId }: Company, estateId?: string) => ({
    companyId,
    memberId,
    ...(estateId && { estateId }),
  });

  test.each([
    ["management_companies", "id"],
    ["company_members", "company_id"],
  ])("%s: a company sees itself only, even while in an estate", async (name, column) => {
    for (const scope of [scopeOf(companyA), scopeOf(companyA, a), scopeOf(companyA, b)]) {
      expect(await readAs(scope, name, column)).toEqual([companyA.companyId]);
    }
    // An estate sees only the company it appointed.
    expect(await readAs({ estateId: a }, name, column)).toEqual([companyA.companyId]);
    expect(await readAs({ userId: companyB.userId }, name, column)).toEqual([companyB.companyId]);
  });

  test.each(tables)("$name: a company sees its own estates at most", async ({ name, key }) => {
    const mayList = ["estates", "management_appointments", "company_estate_access"];
    expect(await readAs(scopeOf(companyA), name, key)).toEqual(mayList.includes(name) ? [a] : []);
    // With an estate chosen: that estate's name, and only the company's own links to it. Never its
    // homes, roles, people or history.
    expect(await readAs(scopeOf(companyA, a), name, key)).toEqual(
      mayList.includes(name) ? [a] : [],
    );
    expect(await readAs(scopeOf(companyA, b), name, key)).toEqual(name === "estates" ? [b] : []);
  });

  test.each(["management_companies", "company_members"])(
    "%s has forced row-level security, and shows nothing with no scope",
    async (name) => {
      const { rows } = await owner.query(
        "select relrowsecurity and relforcerowsecurity as forced from pg_class where oid = $1::regclass",
        [name],
      );
      expect(rows).toEqual([{ forced: true }]);
      const seen = await app.db.execute(sql`select 1 from ${sql.identifier(name)}`);
      expect(seen.rows).toEqual([]);
    },
  );

  test("the two companies really have people", async () => {
    for (const { userId, companyId } of [companyA, companyB]) {
      const people = await withCompany(app.db, { userId, companyId }, listCompanyPeople);
      expect(people).toMatchObject([{ fullName: "Company Admin", isAdmin: true, isSelf: true }]);
      expect(people[0]?.estates).toHaveLength(1);
    }
  });
});

describe("choosing an estate", () => {
  test("a person with no link is refused", async () => {
    const phone = testPhone();
    const { estateId } = await newEstate(phone);
    const { rows } = await owner.query("select id from users where phone = $1", [phone]);
    const userId = rows[0].id as string;
    const work = async () => "opened";
    await expect(withEstate(app.db, { userId, estateId }, work)).resolves.toBe("opened");
    await expect(withEstate(app.db, { userId, estateId: a }, work)).rejects.toThrow(NoEstateAccess);
  });

  test("the choice doesn't stay on the connection", async () => {
    const single = connect(urls.app, { max: 1 });
    try {
      await single.db.transaction((tx) => setScope(tx, { estateId: a }));
      const { rows } = await single.db.execute(sql`select 1 from estates`);
      expect(rows).toHaveLength(0);
    } finally {
      await single.close();
    }
  });

  test("links between tables can't cross estates", async () => {
    const person = (await runIn(b, sql`select id from estate_people limit 1`)).rows[0]?.id;
    const crossed = await runIn(
      a,
      sql`insert into estate_roles (estate_id, person_id, role) values (${a}, ${person}, 'guard')`,
    );
    expect(crossed.refused).toBe("23503");
  });
});

describe("audit log", () => {
  test.each(["update audit_log set action = 'x'", "delete from audit_log", "truncate audit_log"])(
    "the API can't run: %s",
    async (query) => {
      expect((await runIn(a, sql.raw(query))).refused).toBe(refusedByPermission);
    },
  );

  test("the table's owner can't change it either", async () => {
    // Row security already hides rows from the owner, so lift it inside a transaction we undo.
    for (const query of ["update audit_log set action = 'x'", "delete from audit_log"]) {
      await owner.query("begin");
      await owner.query("alter table audit_log no force row level security");
      await expect(owner.query(query)).rejects.toThrow("append-only");
      await owner.query("rollback");
    }
    await expect(owner.query("truncate audit_log")).rejects.toThrow("append-only");
  });
});

describe("history can't be rewritten by the API's role", () => {
  test.each([
    [
      "a role that starts in the past",
      sql`insert into estate_roles
      (estate_id, person_id, role, started_at)
      select estate_id, id, 'guard', '2020-01-01' from estate_people limit 1`,
      "permission denied for table estate_roles",
    ],
    [
      "an owner contact",
      sql`insert into estate_roles (estate_id, person_id, role)
      select estate_id, id, 'principal' from estate_people limit 1`,
      "app_never_makes_principals",
    ],
    [
      "an audit entry with a chosen time",
      sql`insert into audit_log
      (estate_id, actor_kind, actor_id, action, created_at)
      select estate_id, 'person', id, 'x', '2020-01-01' from estate_people limit 1`,
      "permission denied for table audit_log",
    ],
    [
      "an audit entry in our name",
      sql`insert into audit_log (estate_id, actor_kind, action)
      values (current_estate_id(), 'platform', 'x')`,
      "app_acts_as_people",
    ],
    [
      "a role ended in the past",
      sql`update estate_roles set ended_at = started_at - interval '1 day'`,
      "a role can only be ended once",
    ],
  ])("refuses %s", async (_name, query, reason) => {
    const result = await runIn(a, query);
    expect(result.refused).toBe(refusedByPermission);
    expect(result.message).toContain(reason);
  });

  test("refuses bringing back an ended role", async () => {
    const { estateId } = await newEstate();
    expect(await runIn(estateId, sql`update estate_roles set ended_at = now()`)).toMatchObject({
      count: 1,
      refused: null,
    });
    const back = await runIn(estateId, sql`update estate_roles set ended_at = null`);
    expect(back.refused).toBe(refusedByPermission);
  });
});

test("losing a connection half way fails that request and nothing else", async () => {
  const lost = app.db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    await app.db.execute(sql`select pg_terminate_backend(${rows[0]?.pid})`);
    await tx.execute(sql`select 1`);
  });
  await expect(lost).rejects.toThrow();
  await expect(app.db.execute(sql`select 1`)).resolves.toBeDefined();
});

describe("database roles", () => {
  test("the API's role is accepted and the owner's is refused", async () => {
    await expect(assertSafeRole(app.db, "vento_app")).resolves.toBeUndefined();
    await expect(assertSafeRole(platform.db, "vento_platform")).resolves.toBeUndefined();
    const tooPowerful = connect(urls.owner, { max: 1 });
    await expect(assertSafeRole(tooPowerful.db, "vento_app")).rejects.toThrow("too powerful");
    await tooPowerful.close();
  });

  test("each server refuses the other's role", async () => {
    await expect(assertSafeRole(platform.db, "vento_app")).rejects.toThrow(
      "must use the vento_app",
    );
    await expect(assertSafeRole(app.db, "vento_platform")).rejects.toThrow("must use the");
  });

  test("the API can't create estates", async () => {
    const result = await runIn(
      a,
      sql`insert into estates (id, name, state, management_type)
          values (${a}, 'x', 'Lagos', 'manager')`,
    );
    expect(result.refused).toBe(refusedByPermission);
  });
});

const tablesIn = (described: object) =>
  Object.values(described).filter((value): value is PgTable => is(value, PgTable));

test("the schema used in code matches the database", async () => {
  for (const [db, described] of [
    [app.db, schema],
    [platform.db, platformSchema],
  ] as const) {
    for (const table of tablesIn(described)) {
      await expect(db.select().from(table).limit(1), getTableName(table)).resolves.toBeDefined();
    }
  }
});

// If a policy reads another table directly, PostgreSQL plans that table's policies again for every
// query, and every request becomes slower. Policies use the functions in 0007 instead.
test("reading a table plans that table only", async () => {
  const { rows: tables } = await owner.query<{ name: string }>(`
    select relname as name from pg_class
    where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity
      and has_table_privilege('vento_app', oid, 'select') order by 1`);
  expect(tables.length).toBeGreaterThan(8);
  const { estateId } = await newEstate();
  for (const { name } of tables) {
    const { rows } = await runIn(
      estateId,
      sql`explain (format json) select * from ${sql.identifier(name)}`,
    );
    const plan = JSON.stringify(rows);
    const read = [...plan.matchAll(/"Relation Name":"([^"]+)"/g)].map(([, table]) => table);
    expect([...new Set(read)], name).toEqual([name]);
  }
});

describe("what belongs to our staff", () => {
  test("the API's role can't do anything with it", async () => {
    const { rows } = await owner.query<{ name: string; any: boolean }>(`
      select c.relname as name,
             has_table_privilege('vento_app', c.oid,
               'select, insert, update, delete, truncate, references, trigger')
             or has_any_column_privilege('vento_app', c.oid,
               'select, insert, update, references') as any
      from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
        and c.relname like 'platform%' order by 1`);
    expect(rows.map(({ name }) => name)).toEqual(tablesIn(platformSchema).map(getTableName).sort());
    expect(rows.filter((row) => row.any)).toEqual([]);
  });

  test("only four functions run as the owner, and only platform staff can call them", async () => {
    const { rows } = await owner.query(`
      select p.proname as name, p.proconfig as settings, r.rolname as owner,
             has_function_privilege('vento_platform', p.oid, 'execute') as platform,
             has_function_privilege('vento_app', p.oid, 'execute') as app,
             exists (select 1 from aclexplode(p.proacl) where grantee = 0) as everyone
      from pg_proc p join pg_roles r on r.oid = p.proowner
      where p.pronamespace = 'public'::regnamespace and p.prosecdef order by 1`);
    const expected = { owner: "vento_owner", platform: true, app: false, everyone: false };
    expect(rows).toEqual(
      ["correct_contact_name", "set_phone_blocked", "set_up_company", "set_up_estate"].map(
        (name) => ({
          name,
          settings: ["search_path=pg_catalog, public, pg_temp"],
          ...expected,
        }),
      ),
    );
  });
});
