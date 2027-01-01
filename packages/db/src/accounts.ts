import {
  type BlockReason,
  electricityIsOn,
  type LagosDate,
  lagosDate,
  type ManagementType,
  type TrialReason,
} from "@vento-living/domain";
import { and, asc, eq, gt, ne, sql } from "drizzle-orm";
import { recordAccountAction, recordStaffAction } from "./activity.ts";
import { recordAudit } from "./audit.ts";
import { lockNumber } from "./people.ts";
import { platformActivity } from "./platform-schema.ts";
import { Refused } from "./refused.ts";
import { estates, managementCompanies } from "./schema.ts";
import { masterElectricityIsOn } from "./settings.ts";
import type { AccountAccess, StaffAccess } from "./staff-access.ts";

// What our staff can see and change about an estate as a customer. The database gives them no way
// to read its homes, people or history.

async function readAccounts(access: StaffAccess, estateId?: string) {
  const master = await masterElectricityIsOn(access);
  const rows = await access.tx
    .select()
    .from(estates)
    .where(estateId ? eq(estates.id, estateId) : undefined)
    .orderBy(asc(sql`lower(${estates.name})`), asc(estates.id));
  return rows.map(({ id, name, state, managementType, ...row }) => ({
    id,
    name,
    state,
    managementType,
    trial: { startsOn: row.trialStartsOn, endsOn: row.trialEndsOn },
    electricity: {
      switchedOn: row.electricityOn,
      isOn: electricityIsOn(master, row.electricityOn),
    },
  }));
}

export const listAccounts = (access: StaffAccess) => readAccounts(access);

export async function getAccount(access: AccountAccess) {
  const [account] = await readAccounts(access, access.estateId);
  if (!account) throw new Refused("not_found");
  return account;
}

/** The estate's id comes from the browser, so a repeat finds the estate and adds nothing. */
export async function setUpEstate(
  access: AccountAccess,
  input: {
    name: string;
    state: string;
    managementType: ManagementType;
    contact: { fullName: string; phone: string };
  },
): Promise<{ personId: string | null }> {
  const { tx, estateId, staffId } = access;
  await lockNumber(tx, input.contact.phone);
  const { rows } = await tx.execute<{
    repeated: boolean;
    personId: string | null;
    roleId: string | null;
  }>(sql`
    select repeated, person_id as "personId", role_id as "roleId"
    from set_up_estate(${input.name}, ${input.state}, ${input.managementType},
                       ${input.contact.fullName}, ${input.contact.phone})`);
  const made = rows[0];
  if (made?.repeated) return { personId: null };
  if (!made?.personId || !made.roleId) throw new Error("The estate was not set up");
  await recordAccountAction(access, { action: "estate.created" });
  // In the estate's history only. For us it is part of setting up the estate.
  await recordAudit(
    tx,
    estateId,
    { kind: "platform", id: staffId },
    {
      action: "role.given",
      targetId: made.roleId,
      details: { personId: made.personId, role: "principal" },
    },
  );
  return { personId: made.personId };
}

export async function changeTrialEnd(
  access: AccountAccess,
  {
    endsOn,
    previousEndsOn,
    reason,
  }: {
    endsOn: LagosDate;
    previousEndsOn: LagosDate;
    reason: TrialReason;
  },
) {
  if (endsOn < lagosDate(new Date())) throw new Refused("date_passed");
  const [changed] = await access.tx
    .update(estates)
    .set({ trialEndsOn: endsOn })
    .where(and(eq(estates.id, access.estateId), eq(estates.trialEndsOn, previousEndsOn)))
    .returning({ id: estates.id });
  const account = await getAccount(access);
  if (!changed) throw new Refused("changed");
  if (endsOn !== previousEndsOn) {
    await recordAccountAction(access, {
      action: "trial.changed",
      details: { from: previousEndsOn, to: endsOn, reason },
    });
  }
  return account;
}

export async function switchEstateElectricity(access: AccountAccess, on: boolean) {
  const changed = await access.tx
    .update(estates)
    .set({ electricityOn: on })
    .where(and(eq(estates.id, access.estateId), ne(estates.electricityOn, on)))
    .returning({ id: estates.id });
  if (changed.length > 0) {
    await recordAccountAction(access, { action: "electricity.changed", details: { on } });
  }
  return getAccount(access);
}

export const correctionLimits = { refusedPerHour: 10 } as const;

/**
 * Only the owner contact's, and only by giving the name as it is now. A refusal is an answer and
 * not an error, because an error would undo the record of it.
 */
export async function correctContactName(
  access: AccountAccess,
  { previousName, fullName }: { previousName: string; fullName: string },
): Promise<"corrected" | "name_differs" | "too_many_tries"> {
  const { tx, staffId, estateId } = access;
  await getAccount(access);
  // One at a time for each person, so the limit can't be raced.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${staffId}, 0))`);
  const refused = await tx.$count(
    platformActivity,
    and(
      eq(platformActivity.staffId, staffId),
      eq(platformActivity.action, "person.rename_refused"),
      gt(platformActivity.createdAt, sql`now() - interval '1 hour'`),
    ),
  );
  if (refused >= correctionLimits.refusedPerHour) return "too_many_tries";

  const { rows } = await tx.execute<{ personId: string | null }>(
    sql`select correct_contact_name(${previousName}, ${fullName}) as "personId"`,
  );
  const personId = rows[0]?.personId;
  if (!personId) {
    await recordStaffAction(tx, { action: "person.rename_refused", estateId });
    return "name_differs";
  }
  await recordAccountAction(access, { action: "person.renamed", targetId: personId });
  return "corrected";
}

/** Says nothing about whether the number had an account or was blocked already. */
export async function blockPhone(
  { tx }: StaffAccess,
  { phone, reason }: { phone: string; reason: BlockReason },
): Promise<void> {
  await lockNumber(tx, phone);
  const { rows } = await tx.execute<{ id: string | null }>(
    sql`select set_phone_blocked(${phone}, true) as id`,
  );
  if (rows[0]?.id) {
    const targetId = rows[0].id;
    await recordStaffAction(tx, { action: "phone.blocked", targetId, details: { reason } });
  }
}

export async function unblockPhone({ tx }: StaffAccess, phone: string): Promise<void> {
  await lockNumber(tx, phone);
  const { rows } = await tx.execute<{ id: string | null }>(
    sql`select set_phone_blocked(${phone}, false) as id`,
  );
  if (rows[0]?.id) {
    await recordStaffAction(tx, { action: "phone.unblocked", targetId: rows[0].id });
  }
}

// Management companies. We see their names and codes, never their people or estates.

async function readCompanies({ tx }: StaffAccess, companyId?: string) {
  const rows = await tx
    .select()
    .from(managementCompanies)
    .where(companyId ? eq(managementCompanies.id, companyId) : undefined)
    .orderBy(asc(sql`lower(${managementCompanies.name})`), asc(managementCompanies.id));
  return rows.map(({ createdAt, ...company }) => ({
    ...company,
    createdAt: createdAt.toISOString(),
  }));
}

export const listCompanies = (access: StaffAccess) => readCompanies(access);

/** Needs `companyId` in the staff scope. A repeat answers with the code made the first time. */
export async function setUpCompany(
  access: StaffAccess,
  input: {
    id: string;
    name: string;
    code: string;
    admin: { fullName: string; phone: string };
  },
) {
  await lockNumber(access.tx, input.admin.phone);
  const { rows } = await access.tx.execute<{ repeated: boolean }>(sql`
    select set_up_company(${input.name}, ${input.code}, ${input.admin.fullName},
                          ${input.admin.phone}) as repeated`);
  if (!rows[0]?.repeated) {
    await recordStaffAction(access.tx, { action: "company.created", targetId: input.id });
  }
  const [company] = await readCompanies(access, input.id);
  if (!company) throw new Error("The company was not set up");
  return company;
}
