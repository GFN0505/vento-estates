import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { EstateAccess } from "./access.ts";
import { type AuditEvent, actorOf, recordAudit } from "./audit.ts";
import { readOccupancies } from "./occupancies.ts";
import { constraintOf, Refused } from "./refused.ts";
import { estatePeople, homes, occupancies } from "./schema.ts";

/** Puts "House 2" before "House 10". */
const byLabel = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
export const inLabelOrder = <T extends { label: string }>(list: T[]) =>
  list.sort((a, b) => byLabel.compare(a.label, b.label));

const record = (access: EstateAccess, event: AuditEvent) =>
  recordAudit(access.tx, access.estateId, actorOf(access), event);

const thisHome = (access: EstateAccess, homeId: string) =>
  and(eq(homes.estateId, access.estateId), eq(homes.id, homeId));

/**
 * Every change to a home or its people starts here. It makes others wait for this home, and
 * refuses anyone who was looking at an older version, including the second half of a double tap.
 */
export async function lockHome(access: EstateAccess, homeId: string, version: number) {
  const [locked] = await access.tx
    .update(homes)
    .set({ version: sql`${homes.version} + 1` })
    .where(and(thisHome(access, homeId), eq(homes.version, version), isNull(homes.archivedAt)))
    .returning({ label: homes.label });
  if (locked) return locked;
  const [exists] = await access.tx
    .select({ id: homes.id })
    .from(homes)
    .where(thisHome(access, homeId));
  throw new Refused(exists ? "changed" : "not_found");
}

export async function listHomes({ tx, estateId }: EstateAccess) {
  const rows = await tx
    .select({ id: homes.id, label: homes.label, archivedAt: homes.archivedAt })
    .from(homes)
    .where(eq(homes.estateId, estateId));
  const mainPeople = await tx
    .select({ homeId: occupancies.homeId, kind: occupancies.kind, name: estatePeople.fullName })
    .from(occupancies)
    .innerJoin(
      estatePeople,
      and(
        eq(estatePeople.estateId, occupancies.estateId),
        eq(estatePeople.id, occupancies.personId),
      ),
    )
    .where(
      and(
        eq(occupancies.estateId, estateId),
        ne(occupancies.kind, "household"),
        sql`is_current(${occupancies.startsAt}, ${occupancies.endsAt})`,
      ),
    );
  const names = new Map(mainPeople.map(({ homeId, kind, name }) => [`${kind} ${homeId}`, name]));
  return inLabelOrder(
    rows.map(({ id, label, archivedAt }) => ({
      id,
      label,
      archivedAt: archivedAt?.toISOString() ?? null,
      owner: names.get(`owner ${id}`) ?? null,
      tenant: names.get(`tenant ${id}`) ?? null,
    })),
  );
}

export async function getHome(access: EstateAccess, homeId: string) {
  const [home] = await access.tx
    .select({
      id: homes.id,
      label: homes.label,
      version: homes.version,
      archivedAt: homes.archivedAt,
    })
    .from(homes)
    .where(thisHome(access, homeId));
  if (!home) throw new Refused("not_found");
  return {
    ...home,
    archivedAt: home.archivedAt?.toISOString() ?? null,
    ...(await readOccupancies(access, homeId)),
  };
}

/** Adds all of them or none. PostgreSQL compares the names, so it can't disagree with the index. */
export async function addHomes(access: EstateAccess, labels: string[]) {
  const { tx, estateId } = access;
  const sent = sql`(
    select label, place, lower(label) as key
    from jsonb_array_elements_text(${JSON.stringify(labels)}::jsonb) with ordinality t (label, place)
  ) sent`;
  const readDuplicates = async () => {
    const { rows: repeated } = await tx.execute<{ label: string }>(sql`
      select (array_agg(label order by place))[1] as label from ${sent}
      group by key having count(*) > 1 order by min(place)`);
    const { rows: existing } = await tx.execute<{ label: string }>(sql`
      select label from homes
      where estate_id = ${estateId} and archived_at is null
        and lower(label) in (select key from ${sent})`);
    return {
      repeated: repeated.map(({ label }) => label),
      existing: inLabelOrder(existing).map(({ label }) => label),
    };
  };

  const duplicates = await readDuplicates();
  if (duplicates.repeated.length > 0 || duplicates.existing.length > 0) {
    throw new Refused("duplicate_homes", duplicates);
  }
  // In one order, so two people pasting the same list can't block each other.
  const { rows: added } = await tx.execute<{ id: string; label: string }>(sql`
    insert into homes (estate_id, label)
    select ${estateId}, label from ${sent} order by key
    on conflict do nothing returning id, label`);
  // Someone else added one of them in the meantime.
  if (added.length < labels.length) throw new Refused("duplicate_homes", await readDuplicates());
  await record(access, { action: "homes.added", details: { count: added.length } });
  return inLabelOrder(added);
}

export async function renameHome(
  access: EstateAccess,
  homeId: string,
  { version, label }: { version: number; label: string },
) {
  const before = await lockHome(access, homeId, version);
  if (before.label !== label) {
    try {
      await access.tx.update(homes).set({ label }).where(thisHome(access, homeId));
    } catch (error) {
      if (constraintOf(error) !== "homes_one_label") throw error;
      throw new Refused("duplicate_homes", { repeated: [], existing: [label] });
    }
    await record(access, { action: "home.renamed", targetId: homeId });
  }
  return getHome(access, homeId);
}

export async function archiveHome(
  access: EstateAccess,
  homeId: string,
  { version }: { version: number },
) {
  await lockHome(access, homeId, version);
  // The database refuses if anyone still has the home.
  await access.tx.update(homes).set({ archivedAt: sql`now()` }).where(thisHome(access, homeId));
  await record(access, { action: "home.archived", targetId: homeId });
  return getHome(access, homeId);
}
