import type { StaffRole } from "@vento-estates/domain";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { recordStaffAction } from "./activity.ts";
import type { Database, Transaction } from "./client.ts";
import { platformStaff } from "./platform-schema.ts";
import { Refused } from "./refused.ts";
import { type StaffAccess, setStaffScope, takeLock } from "./staff-access.ts";

// Every change here needs the `staff` lock. Each refuses a change to yourself, and so does a
// trigger in the database.

const linkHours = 24;
const linkExpiry = sql`now() + make_interval(hours => ${linkHours})` as never;
const noPasskey = { credentialId: null, publicKey: null, counter: null };
const noInvite = { inviteHash: null, inviteExpiresAt: null };
const oneUp = sql`${platformStaff.version} + 1` as never;

type Status = "invited" | "needs_link" | "active" | "removed";
async function readStaff(tx: Transaction, id?: string) {
  const rows = await tx
    .select({
      id: platformStaff.id,
      fullName: platformStaff.fullName,
      role: platformStaff.role,
      version: platformStaff.version,
      status: sql<Status>`case
        when ${platformStaff.removedAt} is not null then 'removed'
        when ${platformStaff.credentialId} is not null then 'active'
        when ${platformStaff.inviteExpiresAt} > now() then 'invited'
        else 'needs_link' end`,
      linkExpiresAt: platformStaff.inviteExpiresAt,
      createdAt: platformStaff.createdAt,
      removedAt: platformStaff.removedAt,
    })
    .from(platformStaff)
    .where(id ? eq(platformStaff.id, id) : undefined)
    .orderBy(
      asc(isNotNull(platformStaff.removedAt)),
      asc(sql`lower(${platformStaff.fullName})`),
      asc(platformStaff.id),
    );
  return rows.map((row) => ({
    ...row,
    linkExpiresAt: row.status === "invited" ? (row.linkExpiresAt?.toISOString() ?? null) : null,
    createdAt: row.createdAt.toISOString(),
    removedAt: row.removedAt?.toISOString() ?? null,
  }));
}

async function getMember(tx: Transaction, id: string) {
  const [member] = await readStaff(tx, id);
  if (!member) throw new Refused("not_found");
  return member;
}

export const listStaff = ({ tx }: StaffAccess) => readStaff(tx);

export async function inviteStaff(
  { tx }: StaffAccess,
  input: { id: string; fullName: string; role: StaffRole; inviteHash: Buffer },
) {
  await insertMember(tx, input);
  await recordStaffAction(tx, {
    action: "staff.invited",
    targetId: input.id,
    details: { role: input.role },
  });
  return getMember(tx, input.id);
}

async function insertMember(
  tx: Transaction,
  { id, fullName, role, inviteHash }: Parameters<typeof inviteStaff>[1],
) {
  // Plain SQL, because Drizzle names every column and we aren't allowed to set the others.
  await tx.execute(sql`
    insert into platform_staff (id, full_name, role, invite_hash, invite_expires_at)
    values (${id}, ${fullName}, ${role}, ${inviteHash}, ${linkExpiry})`);
}

/** Changes the member as the person saw them, or says that someone else got there first. */
async function change(
  { tx, staffId }: StaffAccess,
  { id, version }: { id: string; version: number },
  set: Partial<typeof platformStaff.$inferInsert>,
) {
  if (id === staffId) throw new Refused("not_yourself");
  const [changed] = await tx
    .update(platformStaff)
    .set({ ...set, version: oneUp })
    .where(
      and(
        eq(platformStaff.id, id),
        eq(platformStaff.version, version),
        isNull(platformStaff.removedAt),
      ),
    )
    .returning({ id: platformStaff.id });
  const member = await getMember(tx, id);
  if (!changed) throw new Refused("changed");
  return member;
}

export async function changeStaffRole(
  access: StaffAccess,
  target: { id: string; version: number; role: StaffRole },
) {
  const before = await getMember(access.tx, target.id);
  if (before.role === target.role && before.version === target.version && !before.removedAt) {
    if (target.id === access.staffId) throw new Refused("not_yourself");
    return before;
  }
  const member = await change(access, target, { role: target.role });
  await recordStaffAction(access.tx, {
    action: "staff.role_changed",
    targetId: target.id,
    details: { previousRole: before.role, role: target.role },
  });
  return member;
}

/** Cancels any older link and the passkey, and with it every session. For a lost device. */
export async function renewStaffLink(
  access: StaffAccess,
  target: { id: string; version: number; inviteHash: Buffer },
) {
  const { inviteHash } = target;
  const set = { ...noPasskey, inviteHash, inviteExpiresAt: linkExpiry };
  const member = await change(access, target, set);
  await recordStaffAction(access.tx, { action: "staff.link_renewed", targetId: target.id });
  return member;
}

/**
 * The database clears their invite and passkey too, ends their sessions, and cancels unused links
 * they made. The record of what they did stays.
 */
export async function removeStaff(access: StaffAccess, target: { id: string; version: number }) {
  const member = await change(access, target, { removedAt: sql`now()` as never });
  await recordStaffAction(access.tx, { action: "staff.removed", targetId: target.id });
  return member;
}

/**
 * For the command on our server: the first admin, or a way back in when no admin can sign in.
 * Returns false if an admin has a passkey, unless `lostPasskeys` says to cancel them all.
 */
export async function inviteAdminByCommand(
  db: Database,
  input: { id: string; fullName: string; inviteHash: Buffer; lostPasskeys: boolean },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await takeLock(tx, "staff");
    const admins = and(eq(platformStaff.role, "admin"), isNull(platformStaff.removedAt));
    const withPasskey = and(admins, isNotNull(platformStaff.credentialId));
    if (input.lostPasskeys) {
      await tx
        .update(platformStaff)
        .set({ ...noPasskey, version: oneUp })
        .where(withPasskey);
    } else if ((await tx.$count(platformStaff, withPasskey)) > 0) {
      return false;
    }
    await tx
      .update(platformStaff)
      .set({ ...noInvite, version: oneUp })
      .where(
        and(
          // With every passkey in doubt, so is every link that was made with one.
          input.lostPasskeys ? undefined : eq(platformStaff.role, "admin"),
          isNotNull(platformStaff.inviteHash),
        ),
      );
    await insertMember(tx, { ...input, role: "admin" });
    await setStaffScope(tx, input.id);
    await recordStaffAction(tx, {
      action: "staff.invited_by_command",
      targetId: input.id,
      details: input.lostPasskeys ? { lostPasskeys: true } : {},
    });
    return true;
  });
}
