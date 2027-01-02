import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { testUrls } from "@vento-living/db/testing";
import { lagosDate } from "@vento-living/domain";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { newEstate } from "./helpers.ts";
import { newAdmin, owner } from "./staff-helpers.ts";

// What the staff server's own database role can do, and how both servers start. These rules hold
// even if the code on the server is wrong.

const urls = testUrls("api");
const staffLogin = new pg.Client({ connectionString: urls.platform });
afterAll(() => staffLogin.end());
beforeAll(async () => {
  await staffLogin.connect();
  // So an admin with a passkey is there for the command to find.
  await newAdmin();
});

describe("the staff server's database role", () => {
  const ownTables = [
    "platform_activity",
    "platform_challenges",
    "platform_sessions",
    "platform_settings",
    "platform_staff",
  ];

  test("can read estates, company names and our own tables, and not one column of anything else", async () => {
    const { rows } = await owner.query<{ name: string }>(`
      select c.relname as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
        and (has_table_privilege('vento_platform', c.oid, 'select')
             or has_any_column_privilege('vento_platform', c.oid, 'select'))
      order by 1`);
    expect(rows.map(({ name }) => name)).toEqual(["estates", "management_companies", ...ownTables]);
  });

  test("can change nothing of an estate's but its trial end, its switch and its history", async () => {
    const { rows } = await owner.query<{ what: string }>(`
      select p.privilege || ' ' || c.relname || '.' || a.attname as what
      from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0
        cross join unnest(array['insert', 'update']) as p(privilege)
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
        and c.relname not like 'platform%' and not a.attisdropped
        and has_column_privilege('vento_platform', c.oid, a.attnum, p.privilege)
      order by 1`);
    expect(rows.map(({ what }) => what)).toEqual([
      "insert audit_log.action",
      "insert audit_log.actor_id",
      "insert audit_log.actor_kind",
      "insert audit_log.details",
      "insert audit_log.estate_id",
      "insert audit_log.target_id",
      "update estates.electricity_on",
      "update estates.trial_ends_on",
    ]);
    const { rows: removable } = await owner.query<{ name: string }>(`
      select relname as name from pg_class
      where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
        and has_table_privilege('vento_platform', oid, 'delete, truncate')`);
    expect(removable.map(({ name }) => name)).toEqual(["platform_challenges"]);
  });

  test.each([
    "homes",
    "occupancies",
    "estate_people",
    "estate_roles",
    "audit_log",
    "company_members",
    "company_estate_access",
    "management_appointments",
    "users",
    "sessions",
    "login_codes",
  ])("is refused when it reads %s, with and without an estate chosen", async (table) => {
    const { estateId } = await newEstate();
    for (const chosen of ["", estateId]) {
      await staffLogin.query("begin");
      await staffLogin.query("select set_config('app.estate_id', $1, true)", [chosen]);
      const read = staffLogin.query(`select 1 from ${table} limit 1`);
      await expect(read).rejects.toMatchObject({ code: "42501" });
      await staffLogin.query("rollback");
    }
  });
});

describe("days in Lagos, in the database", () => {
  /** Runs as if it were another moment. Nobody else sees it, and it is undone afterwards. */
  async function at<T>(moment: string, work: () => Promise<T>): Promise<T> {
    await owner.query("begin");
    try {
      const { rows } = await owner.query(
        "select pg_get_functiondef('lagos_today()'::regprocedure) as body",
      );
      const body = rows[0].body as string;
      const moved = body.replace("now()", `'${moment}'::timestamptz`);
      expect(moved).not.toBe(body);
      await owner.query(moved);
      // Another file changes the default for everyone, so these start from their own.
      await owner.query(
        "insert into platform_settings (name, value, starts_on) values ('trial_days', 30, $1)",
        [day(0)],
      );
      return await work();
    } finally {
      await owner.query("rollback");
    }
  }
  const trialNow = async () => {
    const id = crypto.randomUUID();
    await owner.query("select set_config('app.estate_id', $1, true)", [id]);
    await owner.query("select set_up_estate('Night Court', 'Lagos', 'manager', 'A', $1)", [
      `+1555${Math.floor(Math.random() * 1e7)}`.padEnd(12, "0"),
    ]);
    const { rows } = await owner.query(
      `select trial_starts_on::text as starts, trial_ends_on::text as ends from estates
       where id = $1`,
      [id],
    );
    return rows[0];
  };
  const today = lagosDate(new Date());
  const day = (offset: number) => lagosDate(new Date(Date.parse(today) + offset * 86_400_000));

  test("a trial set up around midnight starts on the Lagos day", async () => {
    // Midnight in Lagos is 23:00 UTC.
    expect(await at(`${day(3)}T22:59:59.999Z`, trialNow)).toEqual({
      starts: day(3),
      ends: day(32),
    });
    expect(await at(`${day(3)}T23:00:00Z`, trialNow)).toEqual({ starts: day(4), ends: day(33) });
  });

  test("a new default length applies from midnight on its start date", async () => {
    const withNewDefault = async () => {
      await owner.query(
        `insert into platform_settings (name, value, starts_on) values ('trial_days', 45, $1)`,
        [day(10)],
      );
      return trialNow();
    };
    expect(await at(`${day(9)}T22:59:59.999Z`, withNewDefault)).toEqual({
      starts: day(9),
      ends: day(38),
    });
    expect(await at(`${day(9)}T23:00:00Z`, withNewDefault)).toEqual({
      starts: day(10),
      ends: day(54),
    });
  });

  test("the database's own time zone makes no difference", async () => {
    for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
      await owner.query("begin");
      await owner.query(`set local time zone '${zone}'`);
      const { rows } = await owner.query("select lagos_today()::text as today, now() as at");
      await owner.query("rollback");
      expect(rows[0].today).toBe(lagosDate(rows[0].at));
    }
  });
});

describe("starting up", () => {
  /** Runs a program until it stops, or for 10 seconds. */
  const run = (file: string, env: Record<string, string>, args: string[] = []) =>
    new Promise<{ code: unknown; output: string }>((resolve) => {
      const path = fileURLToPath(new URL(`../src/${file}`, import.meta.url));
      const options = { env: { PATH: process.env.PATH ?? "", ...env }, timeout: 10_000 };
      execFile(process.execPath, [path, ...args], options, (error, out, problems) => {
        resolve({ code: error ? error.code : 0, output: out + problems });
      });
    });
  const settings = {
    NODE_ENV: "test",
    PORT: "58787",
    STAFF_PORT: "58788",
    AUTH_SECRET: "test-secret-that-is-long-enough-to-use",
    WEB_ORIGINS: "http://localhost:5173",
    SMS_SENDER: "console",
  };

  test("each server refuses the other's database login", async () => {
    const staff = await run("staff-main.ts", { ...settings, PLATFORM_DATABASE_URL: urls.app });
    expect(staff.code).toBe(1);
    expect(staff.output).toContain("must use the vento_platform database role");
    const estates = await run("main.ts", { ...settings, DATABASE_URL: urls.platform });
    expect(estates.code).toBe(1);
    expect(estates.output).toContain("must use the vento_app database role");
  });

  test("the command invites nobody while an admin has a passkey, or without a name", async () => {
    const env = { ...settings, PLATFORM_DATABASE_URL: urls.platform };
    const refused = await run("staff-invite-cli.ts", env, ["--name", "Uninvited Admin"]);
    expect(refused.code).toBe(1);
    expect(refused.output).toContain("An admin already has a passkey");
    for (const args of [[], ["--name", " "], ["--name", "x".repeat(121)]]) {
      const unnamed = await run("staff-invite-cli.ts", env, args);
      expect(unnamed.code).toBe(1);
      expect(unnamed.output).toContain("Give the admin's name");
      expect(unnamed.output).not.toContain("#");
    }
    expect(refused.output).not.toContain("#");
    const { rows } = await owner.query(
      "select 1 from platform_staff where full_name = 'Uninvited Admin'",
    );
    expect(rows).toEqual([]);
  });
});
