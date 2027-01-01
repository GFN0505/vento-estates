import type { EstateRole } from "@vento-estates/domain";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Database, Transaction } from "./client.ts";
import { estatePeople, estateRoles, estates } from "./schema.ts";

export type EstateAccess = {
  tx: Transaction;
  estateId: string;
  personId: string;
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

/**
 * The only way for a signed-in person to reach estate data.
 *
 * `claim.estateId` is what the client asked for and is not trusted. We look for the person's
 * current roles there first, in the same transaction, and stop if there are none.
 */
export async function withEstate<T>(
  db: Database,
  claim: { userId: string; estateId: string },
  work: (access: EstateAccess) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await setScope(tx, { estateId: claim.estateId });
    const links = await tx
      .select({ personId: estatePeople.id, role: estateRoles.role })
      .from(estatePeople)
      .innerJoin(
        estateRoles,
        and(eq(estateRoles.personId, estatePeople.id), isNull(estateRoles.endedAt)),
      )
      .where(and(eq(estatePeople.userId, claim.userId), eq(estatePeople.estateId, claim.estateId)));
    const first = links[0];
    if (!first) throw new NoEstateAccess();
    return work({
      tx,
      estateId: claim.estateId,
      personId: first.personId,
      roles: links.map((link) => link.role),
    });
  });
}

/** Estates a signed-in person can open now. */
export async function listMyEstates(db: Database, userId: string) {
  return db.transaction(async (tx) => {
    await setScope(tx, { userId });
    const rows = await tx
      .select({ id: estates.id, name: estates.name, role: estateRoles.role })
      .from(estatePeople)
      .innerJoin(
        estateRoles,
        and(eq(estateRoles.personId, estatePeople.id), isNull(estateRoles.endedAt)),
      )
      .innerJoin(estates, eq(estates.id, estatePeople.estateId))
      .where(eq(estatePeople.userId, userId))
      .orderBy(asc(estates.name), asc(estates.id));
    const byId = new Map<string, { id: string; name: string; roles: EstateRole[] }>();
    for (const { id, name, role } of rows) {
      const estate = byId.get(id) ?? { id, name, roles: [] };
      estate.roles.push(role);
      byId.set(id, estate);
    }
    return [...byId.values()];
  });
}
