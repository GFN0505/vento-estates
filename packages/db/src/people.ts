import { type EstateRole, tidyText } from "@vento-estates/domain";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { companyAccessNow, type EstateAccess } from "./access.ts";
import { type Actor, actorOf, recordAudit } from "./audit.ts";
import type { Transaction } from "./client.ts";
import { Refused } from "./refused.ts";
import { companyEstateAccess, estatePeople, estateRoles, users } from "./schema.ts";

type NewPerson = { fullName: string; phone: string };
/** Someone new, or someone already saved in this estate. */
export type PersonInput = NewPerson | { personId: string };

/** Finds or creates the sign-in identity. Never tell an estate which of the two happened. */
export async function userIdForPhone(tx: Transaction, phone: string): Promise<string> {
  await tx.execute(sql`insert into users (phone) values (${phone}) on conflict (phone) do nothing`);
  const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.phone, phone));
  if (!user) throw new Error("User was not created");
  return user.id;
}

/** Returns null if that phone number is already in this estate. */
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

const sameName = (a: string, b: string) => {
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

/** People who hold a role now or come from the company. Residents are reached through their homes. */
export async function listPeople({ tx, estateId }: EstateAccess) {
  const { rows } = await tx.execute<{
    id: string;
    fullName: string;
    phone: string;
    roles: { id: string; role: EstateRole }[];
    companyName: string | null;
  }>(sql`
    select * from (
      select p.id, p.full_name as "fullName", p.phone,
        coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'role', r.role) order by r.id)
                  from estate_roles r
                  where r.estate_id = p.estate_id and r.person_id = p.id and r.ended_at is null),
                 '[]') as roles,
        (select c.name from management_companies c
         where c.id = (select x.company_id from ${companyAccessNow})) as "companyName"
      from estate_people p where p.estate_id = ${estateId}
    ) everyone
    where jsonb_array_length(roles) > 0 or "companyName" is not null
    order by "fullName", id`);
  return rows.map(({ companyName, ...person }) => ({
    ...person,
    company: companyName === null ? null : { name: companyName },
  }));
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
