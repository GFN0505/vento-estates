import { type OccupancyKind, type ResidentPermission, residentCan } from "@vento-living/domain";
import { and, eq, gt, sql } from "drizzle-orm";
import { type EstateAccess, NoEstateAccess, setScope, withEstate } from "./access.ts";
import { type AuditEvent, actorOf, recordAudit } from "./audit.ts";
import type { Database } from "./client.ts";
import { inLabelOrder } from "./homes.ts";
import { shareLockBudget, type Wait } from "./lock-time.ts";
import { kindOrder, lastDayOf } from "./occupancies.ts";
import { insertPerson, sameName } from "./people.ts";
import { Refused } from "./refused.ts";
import { signInTries } from "./schema.ts";

// What a resident sees and changes, because of their own link to one home. See decision 0021.

export const householdLimits = {
  triesPerHour: 10,
  /** Current people that residents added to one home. The database has the same limit. */
  addedByResidents: 10,
  /** Changes to "Can answer gate requests". Each one is in the history for good. */
  switchesPerHour: 30,
} as const;

type Link = {
  /** The occupancy. */
  id: string;
  label: string;
  kind: OccupancyKind;
  livesHere: boolean;
  endsAt: string | null;
  answersGate: boolean;
};
/**
 * One home, for someone with a current link to it. It has no roles, so functions that need an
 * `EstateAccess` can't be called with it, and nobody's role helps them here.
 */
export type HomeAccess = Omit<EstateAccess, "roles"> & { homeId: string; link: Link };

/** Uses the clock, not the start of the transaction, because we may have waited. */
const currentNow = sql`is_current(o.starts_at, o.ends_at, clock_timestamp())`;

/** Refuses anyone without a current link to this home that allows this. */
async function readLink(
  { tx, estateId, personId }: Omit<EstateAccess, "roles">,
  homeId: string,
  permission: ResidentPermission,
): Promise<Link> {
  const { rows } = await tx.execute<Link>(sql`
    select o.id, h.label, o.kind, o.lives_here as "livesHere", o.ends_at as "endsAt",
           o.answers_gate as "answersGate"
    from occupancies o join homes h on h.estate_id = o.estate_id and h.id = o.home_id
    where o.estate_id = ${estateId} and o.home_id = ${homeId} and o.person_id = ${personId}
      and ${currentNow}`);
  const link = rows[0];
  if (!link) throw new Refused("no_home_access");
  if (!residentCan(link, permission)) throw new Refused("not_allowed");
  return link;
}

/** The only way for a resident to reach their home. Goes inside `withEstate`. */
export async function withHome<T>(
  { tx, estateId, personId }: EstateAccess,
  homeId: string,
  permission: ResidentPermission,
  work: (access: HomeAccess) => Promise<T>,
): Promise<T> {
  const person = { tx, estateId, personId };
  return work({ ...person, homeId, link: await readLink(person, homeId, permission) });
}

/** Keyed hashes that stand for the person asking, in every home. */
export type HouseholdKeys = { tries: Buffer; switches: Buffer };

/**
 * Every change to a household starts here, before it waits for the home. One at a time for each
 * person, so no limit or double tap can be raced, and one person can't fill a home's queue.
 */
async function takeTurn({ tx }: HomeAccess, { tries }: HouseholdKeys): Promise<Wait> {
  const wait = shareLockBudget(tx);
  await wait(() =>
    tx.execute(sql`select pg_advisory_xact_lock(${tries.readBigInt64BE(0).toString()}::bigint)`),
  );
  return wait;
}

/** How often this was done in the last hour. Call after `takeTurn`. */
const countRecent = ({ tx }: HomeAccess, key: Buffer) =>
  tx.$count(
    signInTries,
    and(eq(signInTries.ipHash, key), gt(signInTries.createdAt, sql`now() - interval '1 hour'`)),
  );

/**
 * Comes after `takeTurn`. `withHome` has checked the person already, so a stranger can't make
 * anyone wait. They may have lost the home while we waited, so we read their link again, in a
 * later statement that sees what the one who held the lock saved.
 */
async function lockMyHome(access: HomeAccess, wait: Wait): Promise<HomeAccess> {
  const { tx, estateId, homeId } = access;
  await wait(() =>
    tx.execute(sql`
      select 1 from homes where estate_id = ${estateId} and id = ${homeId} for no key update`),
  );
  return { ...access, link: await readLink(access, homeId, "household.manage") };
}

/** So a manager who was looking at the home before this is told to look again. */
const raiseVersion = ({ tx, estateId, homeId }: HomeAccess) =>
  tx.execute(sql`
    update homes set version = version + 1 where estate_id = ${estateId} and id = ${homeId}`);

const record = (access: HomeAccess, event: AuditEvent) =>
  recordAudit(access.tx, access.estateId, actorOf(access), event);

const lastDay = (endsAt: string | null) => endsAt && lastDayOf(new Date(endsAt));

/** Never has the estate's own name or number for someone a resident added. */
export async function readMyHome(access: HomeAccess) {
  const { link, homeId } = access;
  const { id, kind, livesHere, answersGate } = link;
  const canManage = residentCan(link, "household.manage");
  const people = canManage ? await readHousemates(access) : [];
  const added = people.filter(({ addedByEstate }) => !addedByEstate).length;
  return {
    id: homeId,
    label: link.label,
    canManage,
    me: {
      id,
      kind,
      livesHere,
      lastDay: lastDay(link.endsAt),
      answersGate: canManage || answersGate,
    },
    placesLeft: canManage ? Math.max(0, householdLimits.addedByResidents - added) : null,
    people,
  };
}

async function readHousemates({ tx, estateId, homeId, link }: HomeAccess) {
  const { rows } = await tx.execute<{
    id: string;
    name: string;
    kind: OccupancyKind;
    endsAt: string | null;
    startsAt: string;
    addedByEstate: boolean;
    isMine: boolean;
    phone: string | null;
    answersGate: boolean;
  }>(sql`
    select o.id, coalesce(o.typed_name, p.full_name) as name, o.kind, o.ends_at as "endsAt",
      o.starts_at as "startsAt", o.typed_name is null as "addedByEstate",
      o.under_id is not distinct from ${link.id} as "isMine",
      case when o.typed_name is not null then p.phone end as phone,
      o.answers_gate as "answersGate"
    from occupancies o
    join estate_people p on p.estate_id = o.estate_id and p.id = o.person_id
    where o.estate_id = ${estateId} and o.home_id = ${homeId} and o.id <> ${link.id}
      and o.lives_here and ${currentNow}
    order by o.id`);
  return rows
    .map(({ endsAt, startsAt, isMine, phone, answersGate, ...person }) => ({
      ...person,
      lastDay: lastDay(endsAt),
      since: new Date(startsAt).toISOString(),
      mine: isMine ? { phone, answersGate } : null,
    }))
    .sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind]);
}

/**
 * How long the list waits for estates whose company is being changed, in milliseconds: for each, and
 * for all of them together. After that, each has only long enough to open if it isn't busy.
 */
const listPatience = { each: 500, together: 1_000, least: 50 };

/**
 * Opens each estate by itself, so no query ever reads two estates' records together. An estate
 * that is busy is left out, and the answer says so.
 */
export async function listMyHomes(db: Database, userId: string) {
  const estateIds = await db.transaction(async (tx) => {
    await setScope(tx, { userId });
    const { rows } = await tx.execute<{ id: string }>(sql`
      select distinct p.estate_id as id from estate_people p
      join occupancies o on o.estate_id = p.estate_id and o.person_id = p.id and ${currentNow}
      where p.user_id = ${userId}`);
    return rows.map(({ id }) => id);
  });
  const homes = [];
  let incomplete = false;
  const started = performance.now();
  for (const estateId of estateIds) {
    const work = async ({ tx, personId }: EstateAccess) => {
      const { rows } = await tx.execute<{
        estateId: string;
        estateName: string;
        homeId: string;
        label: string;
        kind: OccupancyKind;
        livesHere: boolean;
      }>(sql`
        select e.id as "estateId", e.name as "estateName", h.id as "homeId", h.label, o.kind,
               o.lives_here as "livesHere"
        from occupancies o
        join homes h on h.estate_id = o.estate_id and h.id = o.home_id
        join estates e on e.id = o.estate_id
        where o.estate_id = ${estateId} and o.person_id = ${personId} and ${currentNow}`);
      return inLabelOrder(rows);
    };
    try {
      const claim = { userId, estateId };
      const left = Math.round(listPatience.together - (performance.now() - started));
      const patience = Math.max(listPatience.least, Math.min(listPatience.each, left));
      homes.push(...(await withEstate(db, claim, work, { patience })));
    } catch (error) {
      if (error instanceof Refused && error.code === "busy") incomplete = true;
      // Otherwise they lost their last link there since we looked.
      else if (!(error instanceof NoEstateAccess)) throw error;
    }
  }
  // An empty list would say that they have no home.
  if (incomplete && homes.length === 0) throw new Refused("busy");
  const names = new Intl.Collator("en");
  // Each estate's homes keep their order.
  homes.sort(
    (a, b) =>
      names.compare(a.estateName, b.estateName) || a.estateId.localeCompare(b.estateId, "en"),
  );
  return { homes, incomplete };
}

type NewMember = { fullName: string; phone: string };

/**
 * Adds someone under the person asking.
 *
 * Nothing here may tell them whether the estate knew the number, or under what name. So the same
 * statements run for every number that can be added, and the answer has only what they typed.
 *
 * A refusal after the try is counted is an answer and not an error, because an error would undo
 * the count.
 */
export async function addHouseholdMember(
  access: HomeAccess,
  person: NewMember,
  keys: HouseholdKeys,
): Promise<Awaited<ReturnType<typeof readMyHome>> | Refused> {
  const wait = await takeTurn(access, keys);
  if (await alreadyAdded(access, person)) return readMyHome(access);
  if ((await countRecent(access, keys.tries)) >= householdLimits.triesPerHour) {
    return new Refused("too_many_tries");
  }
  await access.tx.insert(signInTries).values({ ipHash: keys.tries });
  return addNow(access, person, wait).catch((error: unknown) => {
    // Only our own refusals, which all come before anything is saved. Not the database's, and not
    // `busy`, which ends the transaction.
    if (error instanceof Refused && error.code !== "busy") return error;
    throw error;
  });
}

/** The answer to an earlier try was lost, or they tapped twice. The name typed first stays. */
async function alreadyAdded({ tx, estateId, homeId, link }: HomeAccess, person: NewMember) {
  const { rows } = await tx.execute<{ name: string }>(sql`
    select o.typed_name as name from occupancies o
    join estate_people p on p.estate_id = o.estate_id and p.id = o.person_id
    where o.estate_id = ${estateId} and o.home_id = ${homeId} and o.under_id = ${link.id}
      and o.typed_name is not null and p.phone = ${person.phone} and ${currentNow}`);
  return rows.some(({ name }) => sameName(name, person.fullName));
}

async function addNow(before: HomeAccess, { fullName, phone }: NewMember, wait: Wait) {
  const access = await lockMyHome(before, wait);
  const { tx, estateId, homeId, link } = access;
  // Before we look at the number, or a full home would be a way to ask about numbers.
  const { rows: added } = await tx.execute<{ count: number }>(sql`
    select count(*)::int as count from occupancies o
    where o.estate_id = ${estateId} and o.home_id = ${homeId} and o.typed_name is not null
      and ${currentNow}`);
  if ((added[0]?.count ?? 0) >= householdLimits.addedByResidents) {
    throw new Refused("household_full");
  }

  // Does nothing for a number the estate has, which keeps the estate's own name. Which of the two
  // happened must not change anything below.
  await wait(() => insertPerson(tx, estateId, { fullName, phone }));
  const { rows } = await tx.execute<{ id: string; isHere: boolean }>(sql`
    select p.id, exists (
      select 1 from occupancies o
      where o.estate_id = p.estate_id and o.home_id = ${homeId} and o.person_id = p.id
        and ${currentNow}) as "isHere"
    from estate_people p where p.estate_id = ${estateId} and p.phone = ${phone}`);
  const person = rows[0];
  if (!person) throw new Error("The person was not added");
  if (person.id === access.personId) throw new Refused("own_number");
  if (person.isHere) throw new Refused("already_in_home");

  // This waits for anyone who is correcting the name of the person it points to.
  const { rows: links } = await wait(() =>
    tx.execute<{ id: string }>(sql`
      insert into occupancies
        (estate_id, home_id, person_id, kind, lives_here, under_id, typed_name)
      values (${estateId}, ${homeId}, ${person.id}, 'household', true, ${link.id}, ${fullName})
      returning id`),
  );
  const targetId = links[0]?.id;
  if (!targetId) throw new Error("Occupancy was not created");
  await raiseVersion(access);
  await record(access, {
    action: "occupancy.added",
    targetId,
    details: { homeId, personId: person.id, kind: "household" },
  });
  return readMyHome(access);
}

/** Call after `lockMyHome`. Finds someone under the person asking, including one who has ended. */
async function findMine({ tx, estateId, homeId, link }: HomeAccess, id: string) {
  const { rows } = await tx.execute<{
    personId: string;
    isMine: boolean;
    isCurrent: boolean;
    livesHere: boolean;
    answersGate: boolean;
  }>(sql`
    select o.person_id as "personId", o.under_id is not distinct from ${link.id} as "isMine",
      ${currentNow} as "isCurrent", o.lives_here as "livesHere", o.answers_gate as "answersGate"
    from occupancies o
    where o.estate_id = ${estateId} and o.home_id = ${homeId} and o.id = ${id}`);
  const found = rows[0];
  if (found?.isMine) return found;
  // Someone they can see is "not allowed". Anyone else isn't theirs to know about.
  throw new Refused(found?.isCurrent && found.livesHere ? "not_allowed" : "not_found");
}

/** Ends someone's link now. Someone who has already gone is not an error. */
export async function removeHouseholdMember(before: HomeAccess, id: string, keys: HouseholdKeys) {
  const access = await lockMyHome(before, await takeTurn(before, keys));
  const { tx, estateId, homeId } = access;
  const { personId, isCurrent } = await findMine(access, id);
  if (isCurrent) {
    const { rows } = await tx.execute<{ endsAt: string }>(sql`
      update occupancies set own_ends_at = clock_timestamp()
      where estate_id = ${estateId} and id = ${id} returning ends_at as "endsAt"`);
    const endsAt = rows[0]?.endsAt;
    if (!endsAt) throw new Error("Occupancy did not end");
    await raiseVersion(access);
    await record(access, {
      action: "occupancy.ended",
      targetId: id,
      details: {
        homeId,
        personId,
        kind: "household",
        lastDay: lastDayOf(new Date(endsAt)),
        household: 0,
        now: true,
      },
    });
  }
  return readMyHome(access);
}

/**
 * "Can answer gate requests". It doesn't raise the home's version, or a resident could keep a
 * manager's move-out failing with `changed`. Only real changes count towards the limit.
 */
export async function changeGateAnswers(
  before: HomeAccess,
  id: string,
  on: boolean,
  keys: HouseholdKeys,
) {
  const access = await lockMyHome(before, await takeTurn(before, keys));
  const { tx, estateId, homeId } = access;
  const { personId, isCurrent, answersGate } = await findMine(access, id);
  if (!isCurrent) throw new Refused("changed");
  if (answersGate !== on) {
    if ((await countRecent(access, keys.switches)) >= householdLimits.switchesPerHour) {
      throw new Refused("too_many_switches");
    }
    await tx.insert(signInTries).values({ ipHash: keys.switches });
    await tx.execute(sql`
      update occupancies set answers_gate = ${on} where estate_id = ${estateId} and id = ${id}`);
    await record(access, {
      action: "occupancy.gate_answers_changed",
      targetId: id,
      details: { homeId, personId, kind: "household", on },
    });
  }
  return readMyHome(access);
}
