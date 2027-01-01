import type { EstateRole } from "@vento-estates/domain";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { type EstateAccess, setScope } from "./access.ts";
import { type Actor, recordAudit } from "./audit.ts";
import type { Database, Transaction } from "./client.ts";
import { estatePeople, estateRoles, estates, users } from "./schema.ts";

type NewPerson = { fullName: string; phone: string; role: EstateRole };

/** Finds or creates the sign-in identity. Never tell an estate which of the two happened. */
async function userIdForPhone(tx: Transaction, phone: string): Promise<string> {
  await tx.execute(sql`insert into users (phone) values (${phone}) on conflict (phone) do nothing`);
  const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.phone, phone));
  if (!user) throw new Error("User was not created");
  return user.id;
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

async function insertPerson(tx: Transaction, estateId: string, actor: Actor, person: NewPerson) {
  const userId = await userIdForPhone(tx, person.phone);
  const [row] = await tx
    .insert(estatePeople)
    .values({ estateId, userId, fullName: person.fullName, phone: person.phone })
    .onConflictDoNothing()
    .returning({ id: estatePeople.id });
  if (!row) return null;
  await recordAudit(tx, estateId, actor, { action: "person.added", targetId: row.id });
  const roleId = await insertRole(tx, estateId, actor, row.id, person.role);
  return { personId: row.id, roleId };
}

/** Sets up a new estate with its owner contact. Run by platform staff, not by the API. */
export async function createEstate(
  db: Database,
  input: {
    name: string;
    state: string;
    managementType: "association" | "manager";
    principal: { fullName: string; phone: string };
  },
): Promise<{ estateId: string; principalId: string }> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ id: string }>(sql`select uuidv7() as id`);
    const estateId = rows[0]?.id;
    if (!estateId) throw new Error("Could not make an estate id");
    await setScope(tx, { estateId });
    await tx.insert(estates).values({
      id: estateId,
      name: input.name,
      state: input.state,
      managementType: input.managementType,
    });
    await recordAudit(tx, estateId, { kind: "platform" }, { action: "estate.created" });
    const person = await insertPerson(
      tx,
      estateId,
      { kind: "platform" },
      { ...input.principal, role: "principal" },
    );
    if (!person) throw new Error("Owner contact was not created");
    return { estateId, principalId: person.personId };
  });
}

const actorOf = (access: EstateAccess): Actor => ({ kind: "person", id: access.personId });

export async function getEstate({ tx, estateId }: EstateAccess) {
  const [estate] = await tx.select().from(estates).where(eq(estates.id, estateId));
  if (!estate) throw new Error("Estate disappeared");
  return estate;
}

export async function renameEstate(access: EstateAccess, name: string) {
  await access.tx.update(estates).set({ name }).where(eq(estates.id, access.estateId));
  await recordAudit(access.tx, access.estateId, actorOf(access), { action: "estate.renamed" });
  return getEstate(access);
}

export async function listPeople({ tx, estateId }: EstateAccess) {
  const rows = await tx
    .select({
      id: estatePeople.id,
      fullName: estatePeople.fullName,
      phone: estatePeople.phone,
      roleId: estateRoles.id,
      role: estateRoles.role,
    })
    .from(estatePeople)
    .leftJoin(
      estateRoles,
      and(eq(estateRoles.personId, estatePeople.id), isNull(estateRoles.endedAt)),
    )
    .where(eq(estatePeople.estateId, estateId))
    .orderBy(asc(estatePeople.fullName), asc(estatePeople.id));
  type Person = Pick<(typeof rows)[number], "id" | "fullName" | "phone"> & {
    roles: { id: string; role: EstateRole }[];
  };
  const people = new Map<string, Person>();
  for (const { id, fullName, phone, roleId, role } of rows) {
    const person = people.get(id) ?? { id, fullName, phone, roles: [] };
    if (roleId && role) person.roles.push({ id: roleId, role });
    people.set(id, person);
  }
  return [...people.values()];
}

/** Returns null if someone with that phone number is already in this estate. */
export function addPerson(access: EstateAccess, person: NewPerson) {
  return insertPerson(access.tx, access.estateId, actorOf(access), person);
}

export async function giveRole(access: EstateAccess, personId: string, role: EstateRole) {
  const [person] = await access.tx
    .select({ id: estatePeople.id })
    .from(estatePeople)
    .where(and(eq(estatePeople.estateId, access.estateId), eq(estatePeople.id, personId)));
  if (!person) return "no-person" as const;
  const id = await insertRole(access.tx, access.estateId, actorOf(access), personId, role);
  return id ? { id } : ("already-has-role" as const);
}

export async function findCurrentRole({ tx, estateId }: EstateAccess, roleId: string) {
  const [role] = await tx
    .select({ id: estateRoles.id, role: estateRoles.role })
    .from(estateRoles)
    .where(
      and(
        eq(estateRoles.estateId, estateId),
        eq(estateRoles.id, roleId),
        isNull(estateRoles.endedAt),
      ),
    );
  return role ?? null;
}

/** Access stops at the person's next request. The record of the role stays. */
export async function endRole(access: EstateAccess, roleId: string): Promise<boolean> {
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
  if (!ended) return false;
  await recordAudit(access.tx, access.estateId, actorOf(access), {
    action: "role.ended",
    targetId: roleId,
    details: ended,
  });
  return true;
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
    );
}
