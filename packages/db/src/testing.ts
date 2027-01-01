import { sql } from "drizzle-orm";
import pg from "pg";
import { setScope } from "./access.ts";
import { recordAudit } from "./audit.ts";
import type { Database } from "./client.ts";
import { migrate } from "./migrate.ts";
import { insertPerson, insertRole } from "./people.ts";
import { estates } from "./schema.ts";

const host = process.env.TEST_DATABASE_HOST ?? "127.0.0.1:54329";

type Suite = "db" | "api" | "e2e";

/** Each suite has its own database, so suites can run at the same time. */
export function testUrls(suite: Suite) {
  const url = (role: string) => `postgres://${role}:local-only@${host}/vento_test_${suite}`;
  return { owner: url("vento_owner"), app: url("vento_app"), platform: url("vento_platform") };
}

/** Empties the test database and builds it again from the migrations. */
export async function resetTestDatabase(suite: Suite): Promise<void> {
  const { owner } = testUrls(suite);
  const client = new pg.Client({ connectionString: owner });
  await client.connect();
  try {
    await client.query("drop schema if exists public cascade; create schema public");
  } finally {
    await client.end();
  }
  await migrate(owner);
}

// Test files run at the same time, each in its own worker, so the number includes the worker's.
const worker = Number(process.env.VITEST_WORKER_ID ?? process.env.TEST_WORKER_INDEX ?? 0) % 100;
let counter = 0;
/** A valid number that no other test uses. */
export const testPhone = () =>
  `+23480${String(worker).padStart(2, "0")}${String(counter++).padStart(6, "0")}`;

/** Sets up a new estate with its owner contact. For tests, which have no member of staff. */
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
    const { rows } = await tx.execute<{ id: string }>(sql`select uuidv7() as id`);
    const estateId = rows[0]?.id;
    if (!estateId) throw new Error("Could not make an estate id");
    await setScope(tx, { estateId });
    await tx.insert(estates).values({
      id: estateId,
      name: input.name,
      state: input.state,
      managementType: input.managementType,
    });
    await recordAudit(tx, estateId, { kind: "platform" }, { action: "estate.created" });
    const principalId = await insertPerson(tx, estateId, input.principal);
    if (!principalId) throw new Error("Owner contact was not created");
    await insertRole(tx, estateId, { kind: "platform" }, principalId, "principal");
    return { estateId, principalId };
  });
}
