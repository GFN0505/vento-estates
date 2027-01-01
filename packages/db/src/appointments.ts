import type { EstateRole } from "@vento-living/domain";
import { and, eq, gt, sql } from "drizzle-orm";
import type { EstateAccess } from "./access.ts";
import { type AuditEvent, actorOf, recordAudit } from "./audit.ts";
import { Refused } from "./refused.ts";
import { signInTries } from "./schema.ts";

// The owner contact's side of a management company: appoint, replace, end, and review who else
// has access. The server checks that the person is the contact.

export const companyCodeLimits = { wrongPerHour: 10 } as const;

const record = (access: EstateAccess, event: AuditEvent) =>
  recordAudit(access.tx, access.estateId, actorOf(access), event);

async function currentAppointment({ tx, estateId }: EstateAccess) {
  const { rows } = await tx.execute<{ id: string; companyId: string; name: string; since: Date }>(
    sql`select a.id, a.company_id as "companyId", c.name, a.started_at as since
        from management_appointments a join management_companies c on c.id = a.company_id
        where a.estate_id = ${estateId} and a.ended_at is null`,
  );
  return rows[0] ?? null;
}

export async function getCurrentCompany(access: EstateAccess) {
  const current = await currentAppointment(access);
  if (!current) return null;
  const { id, companyId, name, since } = current;
  return { id, companyId, name, since: new Date(since).toISOString() };
}

export type CodeAnswer = { id: string; name: string } | "company_not_found" | "too_many_tries";

/**
 * Finds a company by its code. `companyId` is the company the person was shown, when they have
 * been shown one. A wrong code is an answer and not an error, because an error would undo the
 * count. `triesKey` stands for the person.
 */
export async function checkCompany(
  { tx }: EstateAccess,
  { code, companyId, triesKey }: { code: string; companyId?: string; triesKey: Buffer },
): Promise<CodeAnswer> {
  // One at a time for each person, so the limit can't be raced.
  await tx.execute(
    sql`select pg_advisory_xact_lock(${triesKey.readBigInt64BE(0).toString()}::bigint)`,
  );
  const wrong = await tx.$count(
    signInTries,
    and(
      eq(signInTries.ipHash, triesKey),
      gt(signInTries.createdAt, sql`now() - interval '1 hour'`),
    ),
  );
  if (wrong >= companyCodeLimits.wrongPerHour) return "too_many_tries";

  await tx.execute(sql`select set_config('app.company_code', ${code}, true)`);
  const { rows } = await tx.execute<{ id: string; name: string }>(
    sql`select id, name from management_companies where code = ${code}`,
  );
  await tx.execute(sql`select set_config('app.company_code', '', true)`);
  const found = rows[0];
  if (!found || (companyId && found.id !== companyId)) {
    await tx.insert(signInTries).values({ ipHash: triesKey });
    return "company_not_found";
  }
  return found;
}

/**
 * Appoints a company, in place of the one on screen if there was one. Needs the estate's
 * exclusive lock. Everything is one transaction, so if any part fails the old company stays.
 */
export async function appointCompany(
  access: EstateAccess,
  input: { code: string; companyId: string; currentId: string | null; triesKey: Buffer },
): Promise<CodeAnswer> {
  const found = await checkCompany(access, input);
  if (typeof found === "string") return found;
  const { tx, estateId } = access;
  const current = await currentAppointment(access);
  if ((current?.id ?? null) !== input.currentId) throw new Refused("changed");
  if (current?.companyId === found.id) throw new Refused("already_appointed");

  if (current) {
    await tx.execute(
      sql`update management_appointments set ended_at = now() where id = ${current.id}`,
    );
  }
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into management_appointments (estate_id, company_id)
    values (${estateId}, ${found.id}) returning id`);
  const targetId = rows[0]?.id;
  if (!targetId) throw new Error("The company was not appointed");
  await record(
    access,
    current
      ? {
          action: "company.replaced",
          targetId,
          details: { companyId: found.id, previousCompanyId: current.companyId },
        }
      : { action: "company.appointed", targetId, details: { companyId: found.id } },
  );
  return found;
}

/** Needs the estate's exclusive lock. */
export async function endAppointment(access: EstateAccess, currentId: string): Promise<void> {
  const current = await currentAppointment(access);
  if (current?.id !== currentId) throw new Refused("changed");
  await access.tx.execute(
    sql`update management_appointments set ended_at = now() where id = ${currentId}`,
  );
  await record(access, {
    action: "company.ended",
    targetId: currentId,
    details: { companyId: current.companyId },
  });
}

/** Everyone who would keep a role without the company that is here now. */
export async function reviewAccess({ tx, estateId }: EstateAccess) {
  const { rows: roles } = await tx.execute<{
    id: string;
    personId: string;
    fullName: string;
    phone: string;
    role: EstateRole;
    since: Date;
    companyName: string | null;
  }>(sql`
    select r.id, p.id as "personId", p.full_name as "fullName", p.phone, r.role,
      r.started_at as since,
      (select c.name from management_appointments a
       join management_companies c on c.id = a.company_id
       where a.estate_id = r.estate_id and is_current(a.started_at, a.ended_at, r.started_at)
      ) as "companyName"
    from estate_roles r join estate_people p on p.estate_id = r.estate_id and p.id = r.person_id
    where r.estate_id = ${estateId} and r.ended_at is null and r.role <> 'principal'
    order by p.full_name, p.id, r.id`);
  return {
    roles: roles.map(({ companyName, since, ...row }) => ({
      ...row,
      since: new Date(since).toISOString(),
      givenUnder: companyName === null ? null : { name: companyName },
    })),
  };
}
