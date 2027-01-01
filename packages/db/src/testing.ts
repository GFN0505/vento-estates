import { sql } from "drizzle-orm";
import pg from "pg";
import { setUpEstate } from "./accounts.ts";
import type { Database } from "./client.ts";
import { migrate } from "./migrate.ts";
import { setStaffScope } from "./staff-access.ts";

const host = process.env.TEST_DATABASE_HOST ?? "127.0.0.1:54329";

type Suite = "db" | "api" | "e2e";

/** Each suite has its own database, so suites can run at the same time. */
export function testUrls(suite: Suite) {
  const url = (role: string) => `postgres://${role}:local-only@${host}/vento_test_${suite}`;
  return { owner: url("vento_owner"), app: url("vento_app"), platform: url("vento_platform") };
}

/** Empties the test database and builds it again from the migrations, up to `last` if given. */
export async function resetTestDatabase(suite: Suite, last?: string): Promise<void> {
  const { owner } = testUrls(suite);
  const client = new pg.Client({ connectionString: owner });
  await client.connect();
  try {
    await client.query("drop schema if exists public cascade; create schema public");
  } finally {
    await client.end();
  }
  await migrate(owner, last);
}

// Test files run at the same time, each in its own worker, so the number includes the worker's.
const worker = Number(process.env.VITEST_WORKER_ID ?? process.env.TEST_WORKER_INDEX ?? 0) % 100;
let counter = 0;
/** A valid number that no other test uses. */
export const testPhone = () =>
  `+23480${String(worker).padStart(2, "0")}${String(counter++).padStart(6, "0")}`;

/** Stands for our staff in tests that only need an estate. */
const testStaffId = "00000000-0000-7000-8000-000000000001";

/** Sets up a new estate with its owner contact. Needs the platform's connection. */
export async function createEstate(
  db: Database,
  input: {
    name: string;
    state: string;
    managementType: "association" | "manager";
    principal: { fullName: string; phone: string };
  },
): Promise<{ estateId: string; principalId: string }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      insert into platform_staff (id, full_name, role)
      values (${testStaffId}, 'Test Staff', 'operations') on conflict do nothing`);
    const { rows } = await tx.execute<{ id: string }>(sql`select uuidv7() as id`);
    const estateId = rows[0]?.id;
    if (!estateId) throw new Error("Could not make an estate id");
    await setStaffScope(tx, testStaffId, estateId);
    const { personId } = await setUpEstate(
      {
        tx,
        estateId,
        staffId: testStaffId,
        fullName: "Test Staff",
        role: "operations",
        sessionId: "",
      },
      { ...input, contact: input.principal },
    );
    if (!personId) throw new Error("Owner contact was not created");
    return { estateId, principalId: personId };
  });
}
