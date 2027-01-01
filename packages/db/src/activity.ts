import type { BlockReason, LagosDate, StaffRole, TrialReason } from "@vento-estates/domain";
import { and, desc, eq, like, lt, sql } from "drizzle-orm";
import { recordAudit } from "./audit.ts";
import type { Transaction } from "./client.ts";
import { platformActivity, platformStaff } from "./platform-schema.ts";
import { estates, managementCompanies } from "./schema.ts";
import type { AccountAccess, StaffAccess } from "./staff-access.ts";

/** What our staff do to one estate. Its own history gets the same entry. */
export type AccountEvent =
  | { action: "estate.created" }
  | {
      action: "trial.changed";
      details: { from: LagosDate; to: LagosDate; reason: TrialReason };
    }
  | { action: "electricity.changed"; details: { on: boolean } }
  /** The contact's name. Activity doesn't keep `targetId`, because staff don't see people. */
  | { action: "person.renamed"; targetId: string };

/** What only we see. As in `audit.ts`, the types keep names, phone numbers and free text out. */
export type StaffEvent =
  /** A wrong guess at a contact's name. Not in the estate's history, because nothing changed. */
  | { action: "person.rename_refused"; estateId: string }
  | { action: "company.created"; targetId: string }
  | { action: "staff.invited"; targetId: string; details: { role: StaffRole } }
  | { action: "staff.invited_by_command"; targetId: string; details: { lostPasskeys?: true } }
  | { action: "staff.link_renewed"; targetId: string }
  | { action: "staff.passkey_set_up"; targetId: string }
  | {
      action: "staff.role_changed";
      targetId: string;
      details: { previousRole: StaffRole; role: StaffRole };
    }
  | { action: "staff.removed"; targetId: string }
  | { action: "phone.blocked"; targetId: string; details: { reason: BlockReason } }
  | { action: "phone.unblocked"; targetId: string }
  | {
      action: "settings.trial_changed";
      targetId: string;
      details: { days: number; startsOn: LagosDate };
    }
  | { action: "settings.electricity_changed"; targetId: string; details: { on: boolean } };

type ActivityAction = AccountEvent["action"] | StaffEvent["action"];
export type ActivityDetails = {
  from?: LagosDate;
  to?: LagosDate;
  reason?: TrialReason | BlockReason;
  on?: boolean;
  role?: StaffRole;
  previousRole?: StaffRole;
  days?: number;
  startsOn?: LagosDate;
  lostPasskeys?: true;
};

/** The database fills in who did it, from `setStaffScope`. */
async function insertActivity(
  tx: Transaction,
  entry: { action: string; estateId?: string; targetId?: string; details: object },
) {
  // Plain SQL, because Drizzle names every column and we aren't allowed to set the others.
  await tx.execute(sql`
    insert into platform_activity (action, about_estate_id, target_id, details)
    values (${entry.action}, ${entry.estateId ?? null}, ${entry.targetId ?? null},
            ${JSON.stringify(entry.details)}::jsonb)`);
}

/** Call these in the same transaction as the change, so neither can exist without the other. */
export async function recordStaffAction(tx: Transaction, event: StaffEvent): Promise<void> {
  const { action, ...about } = event;
  await insertActivity(tx, { details: {}, ...about, action });
}

export async function recordAccountAction(
  { tx, staffId, estateId }: AccountAccess,
  event: AccountEvent,
): Promise<void> {
  const details = "details" in event ? event.details : {};
  await insertActivity(tx, { action: event.action, estateId, details });
  await recordAudit(tx, estateId, { kind: "platform", id: staffId }, event);
}

/** Newest first, with today's names looked up. `next` is set only when there is another page. */
export async function readActivity({ tx }: StaffAccess, before?: string, limit = 50) {
  const rows = await tx
    .select({
      id: platformActivity.id,
      createdAt: platformActivity.createdAt,
      action: platformActivity.action,
      staffId: platformActivity.staffId,
      staffName: platformStaff.fullName,
      targetId: platformActivity.targetId,
      details: platformActivity.details,
      estate: { id: estates.id, name: estates.name },
      company: { id: managementCompanies.id, name: managementCompanies.name },
    })
    .from(platformActivity)
    .innerJoin(platformStaff, eq(platformStaff.id, platformActivity.staffId))
    .leftJoin(estates, eq(estates.id, platformActivity.aboutEstateId))
    .leftJoin(
      managementCompanies,
      and(
        eq(managementCompanies.id, platformActivity.targetId),
        like(platformActivity.action, "company.%"),
      ),
    )
    .where(and(before ? lt(platformActivity.id, before) : undefined))
    .orderBy(desc(platformActivity.id))
    .limit(limit + 1);
  const everyone = await tx
    .select({ id: platformStaff.id, fullName: platformStaff.fullName })
    .from(platformStaff);
  const members = new Map(everyone.map((member) => [member.id, member]));

  // `targetId` stays here. For a phone number it holds the time the account was made, which
  // would show whether we already knew the number.
  const entries = rows.slice(0, limit).map(({ targetId, createdAt, action, ...row }) => ({
    ...row,
    action: action as ActivityAction,
    createdAt: createdAt.toISOString(),
    member: (action.startsWith("staff.") && targetId && members.get(targetId)) || null,
  }));
  return { entries, next: rows.length > limit ? (entries.at(-1)?.id ?? null) : null };
}
