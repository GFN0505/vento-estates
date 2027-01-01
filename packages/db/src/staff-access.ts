import { type StaffPermission, type StaffRole, staffCan } from "@vento-living/domain";
import { sql } from "drizzle-orm";
import type { Database, Transaction } from "./client.ts";
import { asRefused } from "./refused.ts";

export type StaffAccess = {
  tx: Transaction;
  staffId: string;
  fullName: string;
  role: StaffRole;
  sessionId: string;
};
/** Work on one estate. The database refuses changes to any other. */
export type AccountAccess = StaffAccess & { estateId: string };

/** No session that works now: signed out, over 8 hours, removed, or the passkey was replaced. */
export class StaffSignedOut extends Error {}
export class StaffNotAllowed extends Error {}

/** Changes that must happen one at a time, whoever makes them. */
export type StaffLock = "staff" | "settings";
const lockNumbers: Record<StaffLock, number> = { staff: 7236002, settings: 7236003 };
export const takeLock = (tx: Transaction, lock: StaffLock) =>
  tx.execute(sql`select pg_advisory_xact_lock(${lockNumbers[lock]}::bigint)`);

/** For this transaction only. Everything recorded in it names this member of staff. */
export async function setStaffScope(
  tx: Transaction,
  staffId: string,
  estateId = "",
  companyId = "",
) {
  await tx.execute(
    sql`select set_config('app.staff_id', ${staffId}, true),
               set_config('app.estate_id', ${estateId}, true),
               set_config('app.company_id', ${companyId}, true),
               set_config('app.user_id', '', true),
               set_config('app.person_id', '', true),
               set_config('app.member_id', '', true),
               set_config('app.chosen_user_id', '', true),
               set_config('app.company_code', '', true)`,
  );
}

const sessionNow = (tokenHash: Buffer) => sql`
  from platform_sessions s
  join platform_staff m on m.id = s.staff_id and m.credential_id = s.credential_id
  where s.token_hash = ${tokenHash} and s.ended_at is null and s.expires_at > now()
    and m.removed_at is null`;

/** Turns strangers away before we read what they sent. `withStaff` is the real check. */
export async function hasStaffSession(db: Database, tokenHash: Buffer): Promise<boolean> {
  const { rows } = await db.execute(sql`select 1 ${sessionNow(tokenHash)}`);
  return rows.length > 0;
}

/**
 * The only way for our staff to do anything. The staff row stays locked until the work is saved,
 * so removing someone or changing their role waits for it, and applies to their next request.
 */
export async function withStaff<T, E extends string | undefined = undefined>(
  db: Database,
  tokenHash: Buffer,
  permission: StaffPermission | null,
  work: (access: E extends string ? AccountAccess : StaffAccess) => Promise<T>,
  options: { estateId?: E; companyId?: string; lock?: StaffLock } = {},
): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      // Before the staff row, so two admins removing each other wait here and can't block
      // each other.
      if (options.lock) await takeLock(tx, options.lock);
      const { rows } = await tx.execute<Omit<StaffAccess, "tx">>(sql`
        select m.id as "staffId", m.full_name as "fullName", m.role, s.id as "sessionId"
        ${sessionNow(tokenHash)} for share of m`);
      const member = rows[0];
      if (!member) throw new StaffSignedOut();
      if (permission && !staffCan(member.role, permission)) throw new StaffNotAllowed();
      await setStaffScope(tx, member.staffId, options.estateId, options.companyId);
      const access = { tx, ...member, estateId: options.estateId };
      return work(access as Parameters<typeof work>[0]);
    });
  } catch (error) {
    throw asRefused(error);
  }
}

export async function endStaffSession({ tx, sessionId }: StaffAccess): Promise<void> {
  await tx.execute(sql`update platform_sessions set ended_at = now() where id = ${sessionId}`);
}
