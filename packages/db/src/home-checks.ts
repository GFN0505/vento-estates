import { createHash } from "node:crypto";
import type { OccupancyKind } from "@vento-living/domain";
import { type SQL, sql } from "drizzle-orm";
import type { EstateAccess } from "./access.ts";
import { actorOf, recordAudits } from "./audit.ts";
import { inLabelOrder } from "./homes.ts";
import { kindOrder, lastDayOf } from "./occupancies.ts";
import { codeOf, Refused } from "./refused.ts";

// Homes that someone should look at again, because whoever stood behind a person there has stopped
// managing the estate, or the person has lost a role. See decision 0020.

type Group = "one_by_one" | "recent" | "other";
type Reason = "was_manager" | "had_role" | "added_themselves" | "nobody_stands_behind";

/** Never backwards, even if the computer's clock once was, or the whole list would fail. */
const span = (start: SQL, end: SQL) =>
  sql`tstzrange(${start}, case when ${end} is not null then greatest(${start}, ${end}) end)`;
/** The end of the last time that is over. A time that is still running doesn't count. */
const lastLoss = (spans: SQL) =>
  sql`(select max(upper(r)) from unnest(${spans}) r where not upper_inf(r))`;

/**
 * `judged` has each person's current link, with what is true of the whole home beside it. Dated
 * rows that touch are joined, so a gap is a real stop and coming back never hides one.
 *
 * It starts from the short role and access tables and reads the estate's links once. Looking up
 * each person in turn takes seconds in a big estate. Everything is compared with the clock and
 * not with now(), because we may have waited for someone being added.
 */
const standing = (estateId: string, homeIds?: string[]) => sql`
  with spans as (
    select person_id, role in ('manager', 'principal') as manages,
           ${span(sql`started_at`, sql`ended_at`)} as span
    from estate_roles where estate_id = ${estateId}
    union all
    select x.person_id, true,
           ${span(sql`x.started_at`, sql`least(x.ended_at, a.ended_at, m.ended_at)`)}
    from company_estate_access x
    join management_appointments a on a.id = x.appointment_id
    join company_members m on m.id = x.member_id
    where x.estate_id = ${estateId}
  ), held as (
    select person_id, range_agg(span) as roles,
           coalesce(range_agg(span) filter (where manages), '{}') as managing
    from spans group by person_id
  ), people as materialized (
    select person_id, managing, ${lastLoss(sql`managing`)} as lost_manager,
           ${lastLoss(sql`roles`)} as lost_role
    from held
  ), links as (
    select o.id, o.home_id, o.person_id, o.kind, o.lives_here, o.under_id, o.ends_at,
           o.checked_at, o.typed_name is not null as by_resident,
           -- Not for someone a resident added: added_by is whoever stood behind the main person.
           coalesce(o.added_by = o.person_id and o.typed_name is null, false) as added_self,
           p.lost_manager, p.lost_role, greatest(p.lost_manager, p.lost_role) as lost_at,
           coalesce(o.checked_by, o.added_by) as behind_id,
           coalesce(o.checked_at, o.added_at) as behind_at, b.managing
    from occupancies o
    left join people p on p.person_id = o.person_id
    left join people b on b.person_id = coalesce(o.checked_by, o.added_by)
    where o.estate_id = ${estateId}
      and is_current(o.starts_at, o.ends_at, (select clock_timestamp()))
      ${homeIds ? sql`and o.home_id = any(${sql.param(homeIds)}::uuid[])` : sql``}
  ), facts as (
    select *,
           not coalesce(managing @> tstzrange(behind_at, null), false) as nobody,
           coalesce(lost_at >= coalesce(checked_at, '-infinity'), false) as lost_since,
           -- From when they were added or checked until the person behind it first stopped.
           coalesce((select upper(r) from unnest(managing) r where r @> behind_at), behind_at)
             - behind_at <= interval '2160 hours' as was_recent
    from links
  ), judged as materialized (
    select *, bool_or(nobody or lost_since) over home as listed,
           case when bool_or(added_self or lost_at is not null) over home then 'one_by_one'
                when bool_or(nobody and was_recent) over home then 'recent'
                else 'other' end as "group"
    from facts window home as (partition by home_id)
  )`;

const groupOrder: Record<Group, number> = { one_by_one: 0, recent: 1, other: 2 };

type Row = {
  homeId: string;
  group: Group;
  id: string;
  personId: string;
  kind: OccupancyKind;
  livesHere: boolean;
  underId: string | null;
  endsAt: Date | null;
  wasManager: boolean;
  hadRole: boolean;
  addedSelf: boolean;
  byResident: boolean;
  nobody: boolean;
  checked: boolean;
  behindId: string | null;
  behindAt: Date | null;
  companyThen: string | null;
  facts: string;
};
type HomeRow = { id: string; label: string; version: number };

/** Changes whenever the line would say something else, or the person has lost something again. */
const fingerprint = ({ id, version }: HomeRow, here: Row[], names: Map<string, string>) => {
  const shown = here.map(({ facts, personId, behindId }) =>
    JSON.stringify([facts, names.get(personId), behindId && names.get(behindId)]),
  );
  return createHash("sha256")
    .update(JSON.stringify([id, version, ...shown.sort()]))
    .digest("hex");
};

/**
 * What to show for each of these homes that is on the list now. The homes are read before this,
 * so a change in between makes `seen` too old, and never too new.
 */
async function readLines(access: EstateAccess, homes: HomeRow[]) {
  const { tx, estateId, personId, roles } = access;
  const ids = homes.map(({ id }) => id);
  const { rows } = await tx.execute<Row>(sql`
    ${standing(estateId, ids)}, appointed as materialized (
      select a.started_at, a.ended_at, c.name from management_appointments a
      join management_companies c on c.id = a.company_id where a.estate_id = ${estateId}
    )
    select j.home_id as "homeId", j."group", j.id, j.person_id as "personId", j.kind,
      j.lives_here as "livesHere", j.under_id as "underId", j.ends_at as "endsAt",
      j.lost_manager is not null as "wasManager", j.lost_role is not null as "hadRole",
      j.added_self as "addedSelf", j.by_resident as "byResident", j.nobody, j.checked_at is not null as checked,
      j.behind_id as "behindId", j.behind_at as "behindAt", a.name as "companyThen",
      -- To the microsecond, which a date in JavaScript isn't.
      jsonb_build_array(j.id, j.nobody, j.lost_since, j.added_self, j.checked_at is not null,
        j.behind_id, extract(epoch from j.behind_at), extract(epoch from j.lost_manager),
        extract(epoch from j.lost_role))::text as facts
    from judged j left join appointed a on is_current(a.started_at, a.ended_at, j.behind_at)
    where j.listed`);
  // By themselves, because joining them made PostgreSQL look up each person in turn.
  const people = [...new Set(rows.flatMap((row) => [row.personId, row.behindId ?? row.personId]))];
  const { rows: named } = await tx.execute<{ id: string; name: string }>(sql`
    select id, full_name as name from estate_people
    where estate_id = ${estateId} and id = any(${sql.param(people)}::uuid[])`);
  const names = new Map(named.map(({ id, name }) => [id, name]));

  const byHome = new Map<string, Row[]>();
  for (const row of rows) {
    const here = byHome.get(row.homeId);
    if (here) here.push(row);
    else byHome.set(row.homeId, [row]);
  }
  const mayCheckOwn = roles.includes("principal");
  return homes.flatMap((home) => {
    const here = byHome.get(home.id);
    if (!here?.[0]) return [];
    return {
      homeId: home.id,
      label: home.label,
      seen: fingerprint(home, here, names),
      group: here[0].group,
      mayCheck: mayCheckOwn || here.every((row) => row.personId !== personId),
      people: here
        .sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind] || (a.id < b.id ? -1 : 1))
        .map((row) => personLine(row, names)),
    };
  });
}

function personLine(row: Row, names: Map<string, string>) {
  const reasons: Reason[] = [];
  if (row.wasManager) reasons.push("was_manager");
  else if (row.hadRole) reasons.push("had_role");
  if (row.addedSelf) reasons.push("added_themselves");
  if (row.nobody) reasons.push("nobody_stands_behind");
  // Their own name beside a company would say that a resident works there.
  const companyThen = row.behindId === row.personId ? null : row.companyThen;
  return {
    id: row.id,
    fullName: names.get(row.personId) ?? "",
    kind: row.kind,
    livesHere: row.livesHere,
    underId: row.underId,
    lastDay: row.endsAt && lastDayOf(new Date(row.endsAt)),
    reasons,
    addedByResident: row.byResident,
    // Nobody has looked at someone a resident added until there is a check. Whoever stands behind
    // them only added or checked the main person.
    standsBehind:
      row.behindId && row.behindAt && (row.checked || !row.byResident)
        ? {
            did: row.checked ? ("checked" as const) : ("added" as const),
            name: names.get(row.behindId) ?? "",
            at: new Date(row.behindAt).toISOString(),
            companyThen: companyThen === null ? null : { name: companyThen },
          }
        : null,
  };
}

/** The groups and names first. Who lives there is read only for the homes shown. */
export async function listHomesToCheck(access: EstateAccess, limit: number) {
  const { tx, estateId } = access;
  const { rows } = await tx.execute<HomeRow & { group: Group }>(sql`
    ${standing(estateId)}
    select h.id, h.label, h.version, j."group"
    from (select distinct home_id, "group" from judged where listed) j
    join homes h on h.estate_id = ${estateId} and h.id = j.home_id`);
  // The sort by group keeps the name order within each.
  const shown = inLabelOrder(rows)
    .sort((a, b) => groupOrder[a.group] - groupOrder[b.group])
    .slice(0, limit);
  const total = rows.length;
  // A home that someone checked since is left out of the lines.
  return { total, homes: shown.length === 0 ? [] : await readLines(access, shown) };
}

type Wanted = { homeId: string; seen: string }[];

/** Refuses unless every home is listed, is as it was shown, and may be checked with the others. */
function assertAsShown(lines: Awaited<ReturnType<typeof readLines>>, wanted: Wanted) {
  if (lines.some(({ mayCheck }) => !mayCheck)) throw new Refused("own_home");
  const seenNow = new Map(lines.map(({ homeId, seen }) => [homeId, seen]));
  if (wanted.some(({ homeId, seen }) => seenNow.get(homeId) !== seen)) throw new Refused("changed");
  if (lines.length > 1 && lines.some(({ group }) => group === "one_by_one")) {
    throw new Refused("check_one_by_one");
  }
}

/**
 * How long a check may spend getting all its locks. Each wait has its own limit, but 50 homes that
 * come free one after another would add up, and the estate's lock is held meanwhile.
 */
const lockBudget = 700;

/** Runs one statement that waits for several locks. Later statements have the limit they had. */
async function takeLocks<T extends Record<string, unknown>>(
  tx: EstateAccess["tx"],
  milliseconds: number,
  query: SQL,
): Promise<T[]> {
  const { rows: limits } = await tx.execute<{ before: string }>(sql`
    with now as materialized (select current_setting('statement_timeout') as before)
    select before, set_config('statement_timeout', ${`${milliseconds}ms`}, true) from now`);
  // Our own limit, so it isn't reported as a slow query.
  const { rows } = await tx.execute<T>(query).catch((error: unknown) => {
    throw codeOf(error) === "57014" ? new Refused("busy") : error;
  });
  await tx.execute(sql`select set_config('statement_timeout', ${limits[0]?.before}, true)`);
  return rows as T[];
}

/** Checks all of them or none. `seen` is what the person was shown for that home. */
export async function checkHomes(access: EstateAccess, wanted: Wanted): Promise<void> {
  const { tx, estateId } = access;
  const homeIds = sql`any(${sql.param(wanted.map(({ homeId }) => homeId))}::uuid[])`;
  const started = performance.now();
  // Homes, then people, each in id order, so two checks can't block each other. Each is its own
  // statement, so what we read after it has whatever the one who held the lock saved.
  const homes = await takeLocks<HomeRow>(
    tx,
    lockBudget,
    sql`select id, label, version from homes where estate_id = ${estateId} and id = ${homeIds}
        order by id for no key update`,
  );
  if (homes.length < wanted.length) throw new Refused("not_found");
  // Before we lock any people. Otherwise a manager could hold up the end of their own role with
  // checks that are refused anyway.
  assertAsShown(await readLines(access, homes), wanted);
  await takeLocks(
    tx,
    Math.max(100, Math.round(lockBudget - (performance.now() - started))),
    sql`select take_person(person_id) from (
          select distinct person_id from occupancies
          where estate_id = ${estateId} and home_id = ${homeIds}
            and is_current(starts_at, ends_at, clock_timestamp())
          order by person_id) here`,
  );
  // Again, because someone may have lost a role while we waited.
  const lines = await readLines(access, homes);
  assertAsShown(lines, wanted);

  const links = lines.flatMap(({ people }) => people.map(({ id }) => id));
  // Any change asks for a check. The database fills in who and when.
  await tx.execute(sql`
    update occupancies set checked_at = now()
    where estate_id = ${estateId} and id = any(${sql.param(links)}::uuid[])`);
  await tx.execute(sql`
    update homes set version = version + 1 where estate_id = ${estateId} and id = ${homeIds}`);
  await recordAudits(
    tx,
    estateId,
    actorOf(access),
    lines.map(({ homeId, people }) => ({
      action: "home.checked",
      targetId: homeId,
      details: { occupancyIds: people.map(({ id }) => id) },
    })),
  );
}
