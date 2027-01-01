import pg from "pg";
import { migrate } from "./migrate.ts";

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
