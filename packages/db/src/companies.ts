import { sql } from "drizzle-orm";
import { limitRowWaits, scopeSettings, setScope } from "./access.ts";
import { recordAudit } from "./audit.ts";
import type { Database, Transaction } from "./client.ts";
import { insertPerson, userIdForPhone } from "./people.ts";
import { asRefused, Refused } from "./refused.ts";

// What a company admin can see and change: their company, its people, and who opens which estate.

export type CompanyAccess = {
  tx: Transaction;
  companyId: string;
  /** The admin's place in this company. */
  memberId: string;
};

/** Not a current admin of that company, or it doesn't exist. We never say which. */
export class NoCompanyAccess extends Error {}

async function findAdmin(
  tx: Transaction,
  { userId, companyId }: { userId: string; companyId: string },
): Promise<string> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    select id from company_members
    where company_id = ${companyId} and user_id = ${userId} and is_admin and ended_at is null`);
  if (!rows[0]) throw new NoCompanyAccess();
  return rows[0].id;
}

/**
 * The only way for a company admin to reach their company. `claim.companyId` is what the client
 * asked for and is not trusted, so we look for the person's own current admin row first.
 *
 * A `change` takes the company's lock, so changes happen one at a time. We check the person before
 * it, so a stranger can't make anyone wait, and again after it, so an admin who was removed while
 * waiting is refused. It gives up with `busy` after two seconds.
 */
export async function withCompany<T>(
  db: Database,
  claim: { userId: string; companyId: string },
  work: (access: CompanyAccess) => Promise<T>,
  { change = false } = {},
): Promise<T> {
  const scope = scopeSettings({ userId: claim.userId });
  try {
    if (change) {
      await db.transaction(async (tx) => {
        await tx.execute(sql`select ${scope}, ${limitRowWaits}`);
        await findAdmin(tx, claim);
      });
    }
    return await db.transaction(async (tx) => {
      await tx.execute(sql`
        select ${scope} ${
          change ? sql`, ${limitRowWaits}, take_company(${claim.companyId})` : sql``
        }`);
      // A separate statement, so it sees what whoever held the lock has saved.
      const memberId = await findAdmin(tx, claim);
      await setScope(tx, { companyId: claim.companyId, memberId });
      return work({ tx, companyId: claim.companyId, memberId });
    });
  } catch (error) {
    throw asRefused(error);
  }
}

/** Companies a signed-in person is an admin of now. */
export async function listMyCompanies(db: Database, userId: string) {
  return db.transaction(async (tx) => {
    await setScope(tx, { userId });
    const { rows } = await tx.execute<{ id: string; name: string }>(sql`
      select c.id, c.name from company_members m
      join management_companies c on c.id = m.company_id
      where m.user_id = ${userId} and m.is_admin and m.ended_at is null
      order by c.name, c.id`);
    return rows;
  });
}

/**
 * Work in one estate that has appointed this company, about one of its people. The database hides
 * the estate's homes, roles, history and everyone else. This isn't an `EstateAccess`, so functions
 * that read them can't be called with it either.
 */
type AppointedEstate = CompanyAccess & {
  appointedEstateId: string;
  appointmentId: string;
  chosenUserId: string;
};

/** Does nothing, and answers with null, if the estate has no current appointment with them. */
async function inAppointedEstate<T>(
  access: CompanyAccess,
  estateId: string,
  chosenUserId: string,
  work: (estate: AppointedEstate) => Promise<T>,
): Promise<T | null> {
  const { tx, companyId, memberId } = access;
  await tx.execute(sql`
    select ${scopeSettings({ companyId, memberId, estateId, chosenUserId })},
           share_estate(${estateId})`);
  const { rows } = await tx.execute<{ id: string }>(sql`
    select id from management_appointments
    where estate_id = ${estateId} and company_id = ${companyId} and ended_at is null`);
  const appointmentId = rows[0]?.id;
  const result = appointmentId
    ? await work({ ...access, appointedEstateId: estateId, appointmentId, chosenUserId })
    : null;
  await setScope(tx, { companyId, memberId });
  return result;
}

export async function listCompanyEstates({ tx, companyId }: CompanyAccess) {
  const { rows: companies } = await tx.execute<{ id: string; name: string; code: string }>(
    sql`select id, name, code from management_companies where id = ${companyId}`,
  );
  const company = companies[0];
  if (!company) throw new Error("Company disappeared");
  const { rows } = await tx.execute<{ id: string; name: string; since: Date }>(sql`
    select e.id, e.name, a.started_at as since
    from management_appointments a join estates e on e.id = a.estate_id
    where a.company_id = ${companyId} and a.ended_at is null
    order by e.name, e.id`);
  const estates = rows.map((row) => ({ ...row, since: new Date(row.since).toISOString() }));
  return { company, estates };
}

/** Uses the company's own name for each person, and never an estate's. */
async function readPeople({ tx, companyId, memberId }: CompanyAccess, onlyId?: string) {
  const { rows } = await tx.execute<{
    id: string;
    fullName: string;
    phone: string;
    isAdmin: boolean;
    since: Date;
    estates: { accessId: string; estateId: string; name: string }[];
  }>(sql`
    select m.id, m.full_name as "fullName", u.phone, m.is_admin as "isAdmin",
      m.created_at as since,
      coalesce((
        select jsonb_agg(jsonb_build_object('accessId', x.id, 'estateId', e.id, 'name', e.name)
                         order by e.name, e.id)
        from company_estate_access x
        join management_appointments a on a.id = x.appointment_id and a.ended_at is null
        join estates e on e.id = x.estate_id
        where x.member_id = m.id and x.ended_at is null), '[]') as estates
    from company_members m join users u on u.id = m.user_id
    where m.company_id = ${companyId} and m.ended_at is null
      ${onlyId ? sql`and m.id = ${onlyId}` : sql``}
    order by m.full_name, m.id`);
  return rows.map((row) => ({
    ...row,
    since: new Date(row.since).toISOString(),
    isSelf: row.id === memberId,
  }));
}

export const listCompanyPeople = (access: CompanyAccess) => readPeople(access);

async function getPerson(access: CompanyAccess, id: string) {
  const [person] = await readPeople(access, id);
  if (!person) throw new Refused("not_found");
  return person;
}

export async function addCompanyPerson(
  access: CompanyAccess,
  input: { fullName: string; phone: string; isAdmin: boolean },
) {
  const userId = await userIdForPhone(access.tx, input.phone);
  // Plain SQL, because Drizzle names every column and the database fills in the others.
  const { rows } = await access.tx.execute<{ id: string }>(sql`
    insert into company_members (company_id, user_id, full_name, is_admin)
    values (${access.companyId}, ${userId}, ${input.fullName}, ${input.isAdmin})
    returning id`);
  return getPerson(access, rows[0]?.id ?? "");
}

/** Ends their access in every estate, each with its own history entry. */
export async function removeCompanyPerson(access: CompanyAccess, id: string): Promise<void> {
  const { tx, companyId, memberId } = access;
  if (id === memberId) throw new Refused("not_yourself");
  const { rows } = await tx.execute<{ ended: boolean; userId: string }>(sql`
    select ended_at is not null as ended, user_id as "userId" from company_members
    where company_id = ${companyId} and id = ${id}`);
  const person = rows[0];
  if (!person) throw new Refused("not_found");
  if (person.ended) throw new Refused("changed");

  // In id order, so this and a change to several estates can't block each other. Nobody can be
  // chosen meanwhile, because that needs the company's lock. An appointment that ends before we
  // get there took the access with it.
  const { rows: open } = await tx.execute<{ id: string; estateId: string }>(sql`
    select id, estate_id as "estateId" from company_estate_access
    where member_id = ${id} and ended_at is null order by estate_id`);
  for (const { id: accessId, estateId } of open) {
    await inAppointedEstate(access, estateId, person.userId, (estate) =>
      endAccess(estate, accessId),
    );
  }
  await tx.execute(sql`update company_members set ended_at = now() where id = ${id}`);
}

/**
 * Finds or adds the person's record in the estate. If the number is already saved there, that
 * person and the estate's name for them stay. The answer is the same either way, because a
 * company must not learn who an estate already knows.
 */
async function personInEstate(
  { tx, appointedEstateId, chosenUserId }: AppointedEstate,
  person: { fullName: string; phone: string },
): Promise<string> {
  const added = await insertPerson(tx, appointedEstateId, person);
  if (added) return added;
  const { rows } = await tx.execute<{ id: string }>(sql`
    select id from estate_people
    where estate_id = ${appointedEstateId} and user_id = ${chosenUserId}`);
  if (!rows[0]) throw new Error("Person was not added");
  return rows[0].id;
}

const recordAccess = (
  { tx, appointedEstateId, companyId, memberId }: AppointedEstate,
  action: "company_access.given" | "company_access.ended",
  accessId: string,
  personId: string,
) =>
  recordAudit(
    tx,
    appointedEstateId,
    { kind: "company", id: memberId },
    { action, targetId: accessId, details: { companyId, personId } },
  );

export async function giveCompanyAccess(access: CompanyAccess, memberId: string, estateId: string) {
  const person = await getPerson(access, memberId);
  const { rows: users } = await access.tx.execute<{ id: string }>(
    sql`select user_id as id from company_members where id = ${memberId}`,
  );
  const userId = users[0]?.id ?? "";
  const given = await inAppointedEstate(access, estateId, userId, async (estate) => {
    const personId = await personInEstate(estate, person);
    const { rows } = await estate.tx.execute<{ id: string }>(sql`
      insert into company_estate_access
        (estate_id, appointment_id, company_id, member_id, person_id)
      values (${estateId}, ${estate.appointmentId}, ${estate.companyId}, ${memberId}, ${personId})
      returning id`);
    const accessId = rows[0]?.id;
    if (!accessId) throw new Error("Access was not given");
    await recordAccess(estate, "company_access.given", accessId, personId);
    return accessId;
  });
  if (!given) throw new Refused("not_found");
  return getPerson(access, memberId);
}

/** Null if it had ended already. */
async function endAccess(estate: AppointedEstate, accessId: string): Promise<string | null> {
  const { rows } = await estate.tx.execute<{ personId: string }>(sql`
    update company_estate_access set ended_at = now()
    where id = ${accessId} and appointment_id = ${estate.appointmentId} and ended_at is null
    returning person_id as "personId"`);
  if (!rows[0]) return null;
  await recordAccess(estate, "company_access.ended", accessId, rows[0].personId);
  return accessId;
}

export async function endCompanyAccess(access: CompanyAccess, accessId: string): Promise<void> {
  const { rows } = await access.tx.execute<{ estateId: string; userId: string }>(sql`
    select x.estate_id as "estateId", m.user_id as "userId"
    from company_estate_access x join company_members m on m.id = x.member_id
    where x.id = ${accessId} and x.company_id = ${access.companyId}`);
  const found = rows[0];
  if (!found) throw new Refused("not_found");
  const ended = await inAppointedEstate(access, found.estateId, found.userId, (estate) =>
    endAccess(estate, accessId),
  );
  if (!ended) throw new Refused("changed");
}
