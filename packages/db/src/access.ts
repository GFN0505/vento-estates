import type { EstateRole } from "@vento-estates/domain";
import { sql } from "drizzle-orm";
import type { Database, Transaction } from "./client.ts";
import { asRefused } from "./refused.ts";

export type EstateAccess = {
  tx: Transaction;
  estateId: string;
  personId: string;
  /** Empty for someone whose only link is a home, so every permission check refuses them. */
  roles: EstateRole[];
};

/** The person has no current link to that estate, or it doesn't exist. We never say which. */
export class NoEstateAccess extends Error {}

/** Applies to this transaction only, so a pooled connection can't carry it to the next request. */
export async function setScope(tx: Transaction, scope: { estateId: string } | { userId: string }) {
  const estateId = "estateId" in scope ? scope.estateId : "";
  const userId = "userId" in scope ? scope.userId : "";
  await tx.execute(
    sql`select set_config('app.estate_id', ${estateId}, true),
               set_config('app.user_id', ${userId}, true)`,
  );
}

// For a query that calls estate_people "p".
const rolesNow = sql`array(
  select r.role from estate_roles r
  where r.estate_id = p.estate_id and r.person_id = p.id and r.ended_at is null
  order by r.id)`;
const hasHomeNow = sql`exists (
  select 1 from occupancies o
  where o.estate_id = p.estate_id and o.person_id = p.id and is_current(o.starts_at, o.ends_at))`;

/**
 * The only way for a signed-in person to reach estate data.
 *
 * `claim.estateId` is what the client asked for and is not trusted. We look for the person's
 * current roles and homes there first, in the same transaction, and stop if there are none.
 */
export async function withEstate<T>(
  db: Database,
  claim: { userId: string; estateId: string },
  work: (access: EstateAccess) => Promise<T>,
): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      await setScope(tx, { estateId: claim.estateId });
      const { rows } = await tx.execute<{
        personId: string;
        roles: EstateRole[];
        hasHome: boolean;
      }>(sql`
        select p.id as "personId", ${rolesNow} as roles, ${hasHomeNow} as "hasHome"
        from estate_people p
        where p.estate_id = ${claim.estateId} and p.user_id = ${claim.userId}`);
      const person = rows[0];
      if (!person || (person.roles.length === 0 && !person.hasHome)) throw new NoEstateAccess();
      return work({
        tx,
        estateId: claim.estateId,
        personId: person.personId,
        roles: person.roles,
      });
    });
  } catch (error) {
    throw asRefused(error);
  }
}

/** Estates a signed-in person can open now. */
export async function listMyEstates(db: Database, userId: string) {
  return db.transaction(async (tx) => {
    await setScope(tx, { userId });
    const { rows } = await tx.execute<{ id: string; name: string; roles: EstateRole[] }>(sql`
      select id, name, roles from (
        select e.id, e.name, ${rolesNow} as roles, ${hasHomeNow} as has_home
        from estate_people p join estates e on e.id = p.estate_id
        where p.user_id = ${userId}
      ) mine
      where has_home or cardinality(roles) > 0
      order by name, id`);
    return rows;
  });
}
