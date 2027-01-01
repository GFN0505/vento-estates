import {
  type BlockReason,
  electricityIsOn,
  type LagosDate,
  lagosDate,
  type ManagementType,
  type TrialReason,
} from "@vento-estates/domain";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { recordAccountAction, recordStaffAction } from "./activity.ts";
import { recordAudit } from "./audit.ts";
import { Refused } from "./refused.ts";
import { estates } from "./schema.ts";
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

/** Only the owner contact's, and only by giving the name as it is now. */
export async function correctContactName(
  access: AccountAccess,
  { previousName, fullName }: { previousName: string; fullName: string },
): Promise<void> {
  await getAccount(access);
  const { rows } = await access.tx.execute<{ personId: string | null }>(
    sql`select correct_contact_name(${previousName}, ${fullName}) as "personId"`,
  );
  const personId = rows[0]?.personId;
  if (!personId) throw new Refused("name_differs");
  if (fullName !== previousName) {
    await recordAccountAction(access, { action: "person.renamed", targetId: personId });
  }
}

/** Says nothing about whether the number had an account or was blocked already. */
export async function blockPhone(
  { tx }: StaffAccess,
  { phone, reason }: { phone: string; reason: BlockReason },
): Promise<void> {
  const { rows } = await tx.execute<{ id: string | null }>(
    sql`select set_phone_blocked(${phone}, true) as id`,
  );
  if (rows[0]?.id) {
    const targetId = rows[0].id;
    await recordStaffAction(tx, { action: "phone.blocked", targetId, details: { reason } });
  }
}

export async function unblockPhone({ tx }: StaffAccess, phone: string): Promise<void> {
  const { rows } = await tx.execute<{ id: string | null }>(
    sql`select set_phone_blocked(${phone}, false) as id`,
  );
  if (rows[0]?.id) {
    await recordStaffAction(tx, { action: "phone.unblocked", targetId: rows[0].id });
  }
}
