import pg from "pg";
import { migrate } from "../src/migrate.ts";
import { resetTestDatabase, testUrls } from "../src/testing.ts";

/**
 * Applies `0005` on top of an estate that was there before it, as will happen to real data.
 * `staff.test.ts` checks the result.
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
  await migrate(owner);
};
