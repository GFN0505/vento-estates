import { sql } from "drizzle-orm";
import type { Transaction } from "./client.ts";
import { codeOf, Refused } from "./refused.ts";

// A request holds the estate's lock while it waits for other rows. Each wait has its own limit, but
// several that come free one after another would add up to more than a change of company waits for.

/** How long one request may take to get all its locks, in milliseconds. */
export const lockBudget = 700;
/** The least a statement is given, because it also needs time to run. */
const leastTime = 100;

/**
 * Gives each statement in `work` this long, and answers `busy` if one takes longer. Later
 * statements have the limit they had before.
 */
export async function withinTime<T>(
  tx: Transaction,
  milliseconds: number,
  work: () => Promise<T>,
): Promise<T> {
  const { rows } = await tx.execute<{ before: string }>(sql`
    with now as materialized (select current_setting('statement_timeout') as before)
    select before, set_config('statement_timeout', ${`${milliseconds}ms`}, true) from now`);
  // Our own limit, so it isn't reported as a slow query.
  const result = await work().catch((error: unknown) => {
    throw codeOf(error) === "57014" ? new Refused("busy") : error;
  });
  await tx.execute(sql`select set_config('statement_timeout', ${rows[0]?.before}, true)`);
  return result;
}

export type Wait = <T>(work: () => Promise<T>) => Promise<T>;

/**
 * Shares `lockBudget` between all the statements of one request that may wait, from now on. Give it
 * one such statement at a time, because each could use all that is left.
 */
export function shareLockBudget(tx: Transaction): Wait {
  const started = performance.now();
  return (work) => {
    const left = Math.round(lockBudget - (performance.now() - started));
    return withinTime(tx, Math.max(leastTime, left), work);
  };
}
