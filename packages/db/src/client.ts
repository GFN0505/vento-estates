import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";

export type Database = NodePgDatabase;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function connect(url: string, options: { max?: number } = {}) {
  const pool = new pg.Pool({
    connectionString: url,
    max: options.max ?? 10,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
    idle_in_transaction_session_timeout: 15_000,
  });
  // The pool replaces a lost connection. Without a listener, Node would stop the process.
  // The pool listens only while a connection is idle, so each connection needs its own too.
  const lost = (error: Error & { code?: string }) =>
    console.error(JSON.stringify({ error: "database_connection_lost", code: error.code }));
  pool.on("error", lost);
  pool.on("connect", (client) => client.on("error", lost));
  return { db: drizzle(pool) as Database, close: () => pool.end() };
}

/** Stops startup if the database role could see past row-level security. */
export async function assertSafeRole(db: Database): Promise<void> {
  const { rows } = await db.execute<{ unsafe: boolean }>(sql`
    select (r.rolsuper or r.rolbypassrls or exists (
      select 1 from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and pg_has_role(current_user, c.relowner, 'member')
    )) as unsafe
    from pg_roles r where r.rolname = current_user`);
  if (rows[0]?.unsafe !== false) {
    throw new Error("The API's database role is too powerful. Use a role that owns no tables.");
  }
}
