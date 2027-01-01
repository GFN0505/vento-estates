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

/** What the database shows this transaction. Only these combinations are safe together. */
export type Scope =
  | { estateId: string }
  | { userId: string }
  | { companyId: string; memberId: string; estateId?: string };

/** Sets or clears every value, so nothing is left over from an earlier scope. */
export const scopeSettings = (scope: Scope) => {
  const all: { estateId?: string; userId?: string; companyId?: string; memberId?: string } = scope;
  return sql`set_config('app.estate_id', ${all.estateId ?? ""}, true),
             set_config('app.user_id', ${all.userId ?? ""}, true),
             set_config('app.company_id', ${all.companyId ?? ""}, true),
             set_config('app.member_id', ${all.memberId ?? ""}, true),
             set_config('app.company_code', '', true)`;
};

/** Applies to this transaction only, so a pooled connection can't carry it to the next request. */
export async function setScope(tx: Transaction, scope: Scope) {
  await tx.execute(sql`select ${scopeSettings(scope)}`);
}

// For a query that calls estate_people "p".

/** The access, the appointment it belongs to and the company person must all be current. */
export const companyAccessNow = sql`
  company_estate_access x
  join management_appointments a on a.id = x.appointment_id and a.ended_at is null
  join company_members m on m.id = x.member_id and m.ended_at is null
  where x.estate_id = p.estate_id and x.person_id = p.id and x.ended_at is null`;
/** A company person is a manager only while that holds. It is never saved as a role. */
const rolesNow = sql`array(
  select role from (
    select r.role, r.id from estate_roles r
    where r.estate_id = p.estate_id and r.person_id = p.id and r.ended_at is null
    union all
    select 'manager', null where exists (select 1 from ${companyAccessNow})
      and not exists (select 1 from estate_roles r where r.estate_id = p.estate_id
                      and r.person_id = p.id and r.role = 'manager' and r.ended_at is null)
  ) now order by id nulls last)`;
const hasHomeNow = sql`exists (
  select 1 from occupancies o
  where o.estate_id = p.estate_id and o.person_id = p.id and is_current(o.starts_at, o.ends_at))`;

/**
 * The only way for a signed-in person to reach estate data.
 *
 * `claim.estateId` is what the client asked for and is not trusted. We look for the person's
 * current roles and homes there first, in the same transaction, and stop if there are none.
 *
 * Every request shares the estate's lock. `exclusive` is for changing the company: it waits for
 * requests already running, and later ones wait for it. So nobody from the old company can save
 * anything after the change.
 */
export async function withEstate<T>(
  db: Database,
  claim: { userId: string; estateId: string },
  work: (access: EstateAccess) => Promise<T>,
  { exclusive = false } = {},
): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      const key = sql`estate_lock_key(${claim.estateId})`;
      await tx.execute(sql`
        select ${scopeSettings({ estateId: claim.estateId })},
               ${exclusive ? sql`pg_advisory_xact_lock(${key})` : sql`pg_advisory_xact_lock_shared(${key})`}`);
      // A separate statement, so it sees what whoever held the lock has saved.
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
