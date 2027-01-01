import { can, type EstateRole, tidyText } from "@vento-living/domain";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { companyManagersNow, type EstateAccess } from "./access.ts";
import { type Actor, actorOf, recordAudit } from "./audit.ts";
import type { Transaction } from "./client.ts";
import { inLabelOrder } from "./homes.ts";
import { Refused } from "./refused.ts";
import { companyEstateAccess, estatePeople, estateRoles, users } from "./schema.ts";

type NewPerson = { fullName: string; phone: string };
/** Someone new, or someone already saved in this estate. */
export type PersonInput = NewPerson | { personId: string };

/**
 * One at a time for each phone number, in every estate and company, until the transaction ends. An
 * insert waits for another one of the same number only if the number is new. Without this lock, two
 * people adding a number at the same moment could tell whether we knew it. So take it before
 * anything that adds or changes a number, known or not. It comes after the homes.
 */
export const lockNumber = (tx: Transaction, phone: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('number:' || ${phone}::text, 0))`);

/** Finds or creates the sign-in identity. Never tell an estate which of the two happened. */
export async function userIdForPhone(tx: Transaction, phone: string): Promise<string> {
  await lockNumber(tx, phone);
  await tx.execute(sql`insert into users (phone) values (${phone}) on conflict (phone) do nothing`);
  const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.phone, phone));
  if (!user) throw new Error("User was not created");
  return user.id;
}

/**
 * Returns null if that phone number is already in this estate. Only its first statement can wait,
 * because that locks the number.
 */
export async function insertPerson(tx: Transaction, estateId: string, person: NewPerson) {
  const userId = await userIdForPhone(tx, person.phone);
  const [row] = await tx
    .insert(estatePeople)
    .values({ estateId, userId, fullName: person.fullName, phone: person.phone })
    .onConflictDoNothing()
    .returning({ id: estatePeople.id });
  return row?.id ?? null;
}

async function insertRole(
  tx: Transaction,
  estateId: string,
  actor: Actor,
  personId: string,
  role: EstateRole,
): Promise<string | null> {
  // Plain SQL, because Drizzle names every column and we aren't allowed to set the time.
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into estate_roles (estate_id, person_id, role)
    values (${estateId}, ${personId}, ${role}) on conflict do nothing returning id`);
  const row = rows[0];
  if (!row) return null;
  await recordAudit(tx, estateId, actor, {
    action: "role.given",
    targetId: row.id,
    details: { personId, role },
  });
  return row.id;
}

/** Looks only in this estate, by id or phone number. */
export async function findPerson({ tx, estateId }: EstateAccess, person: PersonInput) {
  const match =
    "personId" in person
      ? eq(estatePeople.id, person.personId)
      : eq(estatePeople.phone, person.phone);
  const [found] = await tx
    .select({ id: estatePeople.id, fullName: estatePeople.fullName })
    .from(estatePeople)
    .where(and(eq(estatePeople.estateId, estateId), match));
  return found ?? null;
}

/** The id settles equal names, so the order never changes between two answers. */
const nameOrder = new Intl.Collator("en");
const byName = (a: { fullName: string; id: string }, b: { fullName: string; id: string }) =>
  nameOrder.compare(a.fullName, b.fullName) || (a.id < b.id ? -1 : 1);

export const sameName = (a: string, b: string) => {
  const plain = (name: string) => tidyText(name).toLowerCase();
  return plain(a) === plain(b);
};

/** A saved number under another name is refused, so a typing mistake can't link a stranger. */
export async function findOrAddPerson(access: EstateAccess, person: PersonInput): Promise<string> {
  if ("phone" in person) {
    const added = await insertPerson(access.tx, access.estateId, person);
    if (added) return added;
  }
  const found = await findPerson(access, person);
  if (!found) throw new Refused("not_found");
  if ("fullName" in person && !sameName(person.fullName, found.fullName)) {
    throw new Refused("person_exists", { personId: found.id, fullName: found.fullName });
  }
  return found.id;
}

export async function renamePerson(
  access: EstateAccess,
  personId: string,
  { fullName, previousName }: { fullName: string; previousName: string },
) {
  const [renamed] = await access.tx
    .update(estatePeople)
    .set({ fullName })
    .where(
      and(
        eq(estatePeople.estateId, access.estateId),
        eq(estatePeople.id, personId),
        eq(estatePeople.fullName, previousName),
      ),
    )
    .returning({ id: estatePeople.id, fullName: estatePeople.fullName });
  if (!renamed) {
    throw new Refused((await findPerson(access, { personId })) ? "changed" : "not_found");
  }
  if (fullName !== previousName) {
    await recordAudit(access.tx, access.estateId, actorOf(access), {
      action: "person.renamed",
      targetId: personId,
    });
  }
  return renamed;
}

/**
 * People who hold a role now or come from the company. Residents are reached through their homes.
 * Two queries that each start from a short list. One query over everyone in the estate took
 * seconds in a big one.
 */
export async function listPeople({ tx, estateId, roles }: EstateAccess) {
  const fromRoles = await tx
    .select({
      id: estatePeople.id,
      fullName: estatePeople.fullName,
      phone: estatePeople.phone,
      roleId: estateRoles.id,
      role: estateRoles.role,
    })
    .from(estatePeople)
    .innerJoin(
      estateRoles,
      and(
        eq(estateRoles.estateId, estatePeople.estateId),
        eq(estateRoles.personId, estatePeople.id),
        isNull(estateRoles.endedAt),
      ),
    )
    .where(eq(estatePeople.estateId, estateId))
    .orderBy(asc(estateRoles.id));
  const { rows: fromCompany } = await tx.execute<{
    id: string;
    fullName: string;
    phone: string;
    companyName: string;
  }>(sql`
    select p.id, p.full_name as "fullName", p.phone, c.name as "companyName"
    from ${companyManagersNow(estateId)}
    join estate_people p on p.estate_id = x.estate_id and p.id = x.person_id
    join management_companies c on c.id = x.company_id`);

  type Person = {
    id: string;
    fullName: string;
    phone: string;
    roles: { id: string; role: EstateRole }[];
    company: { name: string } | null;
    homes: { id: string; label: string }[] | null;
  };
  const people = new Map<string, Person>();
  const find = ({ id, fullName, phone }: Pick<Person, "id" | "fullName" | "phone">) => {
    const person = people.get(id) ?? {
      id,
      fullName,
      phone,
      roles: [],
      company: null,
      homes: null,
    };
    people.set(id, person);
    return person;
  };
  for (const row of fromRoles) find(row).roles.push({ id: row.roleId, role: row.role });
  for (const row of fromCompany) find(row).company = { name: row.companyName };
  if (can(roles, "homes.check")) {
    const { rows } = await tx.execute<{ personId: string; id: string; label: string }>(sql`
      select distinct r.person_id as "personId", h.id, h.label from estate_roles r
      join occupancies o on o.estate_id = r.estate_id and o.person_id = r.person_id
        and is_current(o.starts_at, o.ends_at)
      join homes h on h.estate_id = o.estate_id and h.id = o.home_id
      where r.estate_id = ${estateId} and r.ended_at is null`);
    // Only for people with a role to end here. Someone who is here only for the company has none,
    // so we don't say that a resident works there. Someone with both does show a company and a
    // home, on purpose: whoever ends that role must see that the home still opens the estate.
    for (const person of people.values()) if (person.roles.length > 0) person.homes = [];
    for (const { personId, id, label } of inLabelOrder(rows)) {
      people.get(personId)?.homes?.push({ id, label });
    }
  }
  return [...people.values()].sort(byName);
}

export async function giveRole(access: EstateAccess, person: PersonInput, role: EstateRole) {
  const personId = await findOrAddPerson(access, person);
  const roleId = await insertRole(access.tx, access.estateId, actorOf(access), personId, role);
  if (!roleId) throw new Refused("already_has_role");
  return { roleId, personId };
}

/** Finds ended roles too, so the caller can say "already ended" instead of "not found". */
export async function findRole({ tx, estateId }: EstateAccess, roleId: string) {
  const [role] = await tx
    .select({ id: estateRoles.id, role: estateRoles.role })
    .from(estateRoles)
    .where(and(eq(estateRoles.estateId, estateId), eq(estateRoles.id, roleId)));
  return role ?? null;
}

/** Access stops at the person's next request. The record of the role stays. */
export async function endRole(access: EstateAccess, roleId: string): Promise<void> {
  const [ended] = await access.tx
    .update(estateRoles)
    .set({ endedAt: sql`now()` })
    .where(
      and(
        eq(estateRoles.estateId, access.estateId),
        eq(estateRoles.id, roleId),
        isNull(estateRoles.endedAt),
      ),
    )
    .returning({ personId: estateRoles.personId, role: estateRoles.role });
  if (!ended) throw new Refused("changed");
  await recordAudit(access.tx, access.estateId, actorOf(access), {
    action: "role.ended",
    targetId: roleId,
    details: ended,
  });
}

/**
 * Includes roles that have ended. Locks the person first, so nobody can be given a role between
 * this check and the change it allows. Giving a role, or company access, waits for the same row.
 */
export async function rolesEverHeld({ tx, estateId }: EstateAccess, personId: string) {
  await tx
    .select({ id: estatePeople.id })
    .from(estatePeople)
    .where(and(eq(estatePeople.estateId, estateId), eq(estatePeople.id, personId)))
    .for("update");
  const rows = await tx
    .selectDistinct({ role: estateRoles.role })
    .from(estateRoles)
    .where(and(eq(estateRoles.estateId, estateId), eq(estateRoles.personId, personId)));
  const roles = rows.map(({ role }) => role);
  // Anyone a company ever chose for this estate has been its manager.
  const fromCompany = await tx.$count(
    companyEstateAccess,
    and(eq(companyEstateAccess.estateId, estateId), eq(companyEstateAccess.personId, personId)),
  );
  return fromCompany > 0 ? [...roles, "manager" as const] : roles;
}

export async function currentRolesOf({ tx, estateId }: EstateAccess, personId: string) {
  return tx
    .select({ id: estateRoles.id, role: estateRoles.role })
    .from(estateRoles)
    .where(
      and(
        eq(estateRoles.estateId, estateId),
        eq(estateRoles.personId, personId),
        isNull(estateRoles.endedAt),
      ),
    )
    .orderBy(asc(estateRoles.id));
}
