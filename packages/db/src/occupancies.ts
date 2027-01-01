import {
  can,
  endOfLagosDay,
  type LagosDate,
  lagosDate,
  type OccupancyKind,
} from "@vento-living/domain";
import { and, asc, eq, sql } from "drizzle-orm";
import type { EstateAccess } from "./access.ts";
import { type AuditEvent, actorOf, recordAudit } from "./audit.ts";
import { getHome, lockHome } from "./homes.ts";
import { findOrAddPerson, type PersonInput } from "./people.ts";
import { Refused } from "./refused.ts";
import { estatePeople, occupancies } from "./schema.ts";

const record = (access: EstateAccess, event: AuditEvent) =>
  recordAudit(access.tx, access.estateId, actorOf(access), event);

/** A last day ends at midnight, which is already the next day. */
export const lastDayOf = (endsAt: Date): LagosDate => lagosDate(new Date(endsAt.getTime() - 1));

export const kindOrder: Record<OccupancyKind, number> = { owner: 0, tenant: 1, household: 2 };

/** Uses the clock, not the start of the transaction, so a change just made shows its result. */
const notEnded = sql<boolean>`is_current(${occupancies.startsAt}, ${occupancies.endsAt}, clock_timestamp())`;

export async function readOccupancies({ tx, estateId, roles }: EstateAccess, homeId: string) {
  const rows = await tx
    .select({
      id: occupancies.id,
      personId: occupancies.personId,
      fullName: estatePeople.fullName,
      phone: estatePeople.phone,
      kind: occupancies.kind,
      livesHere: occupancies.livesHere,
      underId: occupancies.underId,
      startsAt: occupancies.startsAt,
      endsAt: occupancies.endsAt,
      isCurrent: notEnded,
    })
    .from(occupancies)
    .innerJoin(
      estatePeople,
      and(
        eq(estatePeople.estateId, occupancies.estateId),
        eq(estatePeople.id, occupancies.personId),
      ),
    )
    .where(and(eq(occupancies.estateId, estateId), eq(occupancies.homeId, homeId)))
    .orderBy(asc(occupancies.id));
  const showPhones = can(roles, "homes.phones");
  const ends = new Map(rows.map(({ id, endsAt }) => [id, endsAt?.getTime()]));
  const people = rows.map(({ startsAt, endsAt, phone, ...row }) => ({
    ...row,
    phone: showPhones ? phone : null,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt?.toISOString() ?? null,
    lastDay: endsAt && lastDayOf(endsAt),
    endsWithMain:
      row.underId !== null && endsAt !== null && ends.get(row.underId) === endsAt.getTime(),
  }));
  const pick = (wanted: boolean) =>
    people.filter((p) => p.isCurrent === wanted).map(({ isCurrent: _, ...person }) => person);
  return {
    current: pick(true).sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind]),
    past: pick(false).sort((a, b) => (b.endsAt ?? "").localeCompare(a.endsAt ?? "")),
  };
}

/** Call after `lockHome`. Refuses a link that has ended, because ended links never change. */
async function currentLink({ tx, estateId }: EstateAccess, homeId: string, id: string) {
  const [link] = await tx
    .select({
      id: occupancies.id,
      personId: occupancies.personId,
      kind: occupancies.kind,
      livesHere: occupancies.livesHere,
      endsAt: occupancies.endsAt,
      isCurrent: notEnded,
      household: sql<number>`(
        select count(*)::int from occupancies h
        where h.estate_id = ${estateId} and h.under_id = ${id}
          and is_current(h.starts_at, h.ends_at, clock_timestamp()))`,
    })
    .from(occupancies)
    .where(
      and(
        eq(occupancies.estateId, estateId),
        eq(occupancies.homeId, homeId),
        eq(occupancies.id, id),
      ),
    );
  if (!link) throw new Refused("not_found");
  if (!link.isCurrent) throw new Refused("changed");
  return link;
}

async function setEnd(access: EstateAccess, id: string, end: Date | "now" | null) {
  // PostgreSQL's own clock for "now". JavaScript's is less exact and could land in the past.
  const ownEndsAt = end === "now" ? sql`clock_timestamp()` : end;
  const [row] = await access.tx
    .update(occupancies)
    .set({ ownEndsAt })
    .where(and(eq(occupancies.estateId, access.estateId), eq(occupancies.id, id)))
    .returning({ endsAt: occupancies.endsAt });
  return row?.endsAt ?? null;
}

async function insertOccupancy(
  access: EstateAccess,
  link: {
    homeId: string;
    personId: string;
    kind: OccupancyKind;
    livesHere: boolean;
    underId: string | null;
  },
): Promise<string> {
  // Plain SQL, because Drizzle names every column and we aren't allowed to set the dates.
  const { rows } = await access.tx.execute<{ id: string }>(sql`
    insert into occupancies (estate_id, home_id, person_id, kind, lives_here, under_id)
    values (${access.estateId}, ${link.homeId}, ${link.personId}, ${link.kind},
            ${link.livesHere}, ${link.underId})
    returning id`);
  const id = rows[0]?.id;
  if (!id) throw new Error("Occupancy was not created");
  return id;
}

export type NewOccupancy = { version: number; person: PersonInput } & (
  | { kind: "owner"; livesHere: boolean }
  | { kind: "tenant" }
  | { kind: "household"; underId: string }
);

export async function addOccupancy(access: EstateAccess, homeId: string, input: NewOccupancy) {
  await lockHome(access, homeId, input.version);
  const personId = await findOrAddPerson(access, input.person);
  const { kind } = input;
  const targetId = await insertOccupancy(access, {
    homeId,
    personId,
    kind,
    livesHere: kind === "owner" ? input.livesHere : true,
    underId: kind === "household" ? input.underId : null,
  });
  await record(access, {
    action: "occupancy.added",
    targetId,
    details: { homeId, personId, kind },
  });
  return getHome(access, homeId);
}

/** Ends someone's link now, or at the end of a day in Lagos. Their household ends with them. */
export async function endOccupancy(
  access: EstateAccess,
  homeId: string,
  id: string,
  { version, lastDay }: { version: number; lastDay: LagosDate | null },
) {
  await lockHome(access, homeId, version);
  const { personId, kind, household } = await currentLink(access, homeId, id);
  const endsAt = await setEnd(access, id, lastDay ? endOfLagosDay(lastDay) : "now");
  if (!endsAt) throw new Error("Occupancy did not end");
  await record(access, {
    action: "occupancy.ended",
    targetId: id,
    // Not the day asked for: a household member may stop sooner, with their main person.
    details: {
      homeId,
      personId,
      kind,
      lastDay: lastDayOf(endsAt),
      household,
      ...(lastDay === null && { now: true }),
    },
  });
  return getHome(access, homeId);
}

export async function cancelEnd(
  access: EstateAccess,
  homeId: string,
  id: string,
  { version }: { version: number },
) {
  await lockHome(access, homeId, version);
  const { personId, kind, endsAt } = await currentLink(access, homeId, id);
  if (!endsAt) throw new Refused("changed");
  const after = await setEnd(access, id, null);
  // They would still stop when their main person does. Refusing also keeps their own date.
  if (after?.getTime() === endsAt.getTime()) throw new Refused("ends_with_main");
  await record(access, {
    action: "occupancy.end_cancelled",
    targetId: id,
    details: { homeId, personId, kind },
  });
  return getHome(access, homeId);
}

/** Ends the old link and starts a new one, so the dates of living there stay on record. */
export async function changeLivesHere(
  access: EstateAccess,
  homeId: string,
  id: string,
  { version, livesHere }: { version: number; livesHere: boolean },
) {
  await lockHome(access, homeId, version);
  const link = await currentLink(access, homeId, id);
  const { personId, kind, household } = link;
  if (kind !== "owner") throw new Refused("only_owners_live_elsewhere");
  if (link.endsAt) throw new Refused("move_out_pending");
  if (link.livesHere === livesHere) throw new Refused("changed");
  await setEnd(access, id, "now");
  const targetId = await insertOccupancy(access, {
    homeId,
    personId,
    kind,
    livesHere,
    underId: null,
  });
  await record(access, {
    action: "occupancy.lives_here_changed",
    targetId,
    details: { homeId, personId, kind, livesHere, household },
  });
  return getHome(access, homeId);
}
