import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { recordStaffAction } from "./activity.ts";
import type { Database } from "./client.ts";
import { platformChallenges, platformStaff } from "./platform-schema.ts";
import { constraintOf, Refused } from "./refused.ts";
import { setStaffScope, takeLock } from "./staff-access.ts";

export const passkeyLimits = {
  challengeMinutes: 5,
  /**
   * Unused ones at a time from one place. This only stops the table growing without end. It
   * doesn't need to limit guessing, and a low number would let one office lock itself out.
   */
  challengesPerAddress: 300,
  sessionHours: 8,
} as const;

export type Passkey = { credentialId: string; publicKey: Buffer; counter: number };

/** Returns null when one place has too many unused challenges. */
export async function saveChallenge(
  db: Database,
  input: { challenge: string; ipHash: Buffer; setUpFor?: string },
): Promise<string | null> {
  return db.transaction(async (tx) => {
    // Requests from one address wait their turn, so the limit can't be raced.
    const lock = input.ipHash.readBigInt64BE(0).toString();
    await tx.execute(sql`select pg_advisory_xact_lock(${lock}::bigint)`);
    await tx.delete(platformChallenges).where(lt(platformChallenges.expiresAt, sql`now()`));
    const unused = await tx.$count(platformChallenges, eq(platformChallenges.ipHash, input.ipHash));
    if (unused >= passkeyLimits.challengesPerAddress) return null;
    const [saved] = await tx
      .insert(platformChallenges)
      .values({
        purpose: input.setUpFor ? "set_up" : "sign_in",
        staffId: input.setUpFor ?? null,
        challenge: input.challenge,
        ipHash: input.ipHash,
        expiresAt: sql`now() + make_interval(mins => ${passkeyLimits.challengeMinutes})` as never,
      })
      .returning({ id: platformChallenges.id });
    if (!saved) throw new Error("Challenge was not saved");
    return saved.id;
  });
}

/** Deletes the challenge and saves that at once, so a failed try uses it up too. */
export async function takeChallenge(
  db: Database,
  input: { id: string; setUpFor?: string },
): Promise<string | null> {
  const [taken] = await db
    .delete(platformChallenges)
    .where(
      and(
        eq(platformChallenges.id, input.id),
        gt(platformChallenges.expiresAt, sql`now()`),
        input.setUpFor
          ? eq(platformChallenges.staffId, input.setUpFor)
          : eq(platformChallenges.purpose, "sign_in"),
      ),
    )
    .returning({ challenge: platformChallenges.challenge });
  return taken?.challenge ?? null;
}

const invited = (inviteHash: Buffer) =>
  and(
    eq(platformStaff.inviteHash, inviteHash),
    gt(platformStaff.inviteExpiresAt, sql`now()`),
    isNull(platformStaff.removedAt),
  );

/** Whose set-up link this is, if it still works. */
export async function findInvited(db: Database, inviteHash: Buffer) {
  const [member] = await db
    .select({ id: platformStaff.id, fullName: platformStaff.fullName })
    .from(platformStaff)
    .where(invited(inviteHash));
  return member ?? null;
}

/** Swaps the link for the passkey in one update, so a link used twice at once works once. */
export async function savePasskey(
  db: Database,
  input: Passkey & { staffId: string; inviteHash: Buffer },
): Promise<void> {
  const { credentialId, publicKey, counter } = input;
  try {
    await db.transaction(async (tx) => {
      // So the rescue command can't run half way through this.
      await takeLock(tx, "staff");
      const [member] = await tx
        .update(platformStaff)
        .set({
          credentialId,
          publicKey,
          counter,
          inviteHash: null,
          inviteExpiresAt: null,
          version: sql`${platformStaff.version} + 1` as never,
        })
        .where(and(eq(platformStaff.id, input.staffId), invited(input.inviteHash)))
        .returning({ id: platformStaff.id });
      if (!member) throw new Refused("link_not_valid");
      await setStaffScope(tx, member.id);
      await recordStaffAction(tx, { action: "staff.passkey_set_up", targetId: member.id });
    });
  } catch (error) {
    if (constraintOf(error) === "platform_staff_credential_id_key") {
      throw new Refused("wrong_passkey");
    }
    throw error;
  }
}

const holds = (credentialId: string) =>
  and(eq(platformStaff.credentialId, credentialId), isNull(platformStaff.removedAt));

export async function findPasskey(db: Database, credentialId: string): Promise<Passkey | null> {
  const [found] = await db
    .select({ publicKey: platformStaff.publicKey, counter: platformStaff.counter })
    .from(platformStaff)
    .where(holds(credentialId));
  if (!found?.publicKey || found.counter === null) return null;
  return { credentialId, publicKey: found.publicKey, counter: found.counter };
}

/**
 * Call only after checking the passkey's answer. Updating the staff row makes this wait for a
 * removal or new link that is under way, and then refuses.
 */
export async function startStaffSession(
  db: Database,
  input: { credentialId: string; counter: number; tokenHash: Buffer },
) {
  return db.transaction(async (tx) => {
    const { credentialId, counter, tokenHash } = input;
    const [member] = await tx
      .update(platformStaff)
      .set({ counter })
      .where(
        and(
          holds(credentialId),
          // A device that counts must go up each time. Most passkeys always say 0.
          or(
            lt(platformStaff.counter, counter),
            counter === 0 ? eq(platformStaff.counter, 0) : undefined,
          ),
        ),
      )
      .returning({
        id: platformStaff.id,
        fullName: platformStaff.fullName,
        role: platformStaff.role,
      });
    if (!member) throw new Refused("wrong_passkey");
    // Plain SQL, because Drizzle names every column and we aren't allowed to set the others.
    await tx.execute(sql`
      insert into platform_sessions (staff_id, credential_id, token_hash, expires_at)
      values (${member.id}, ${credentialId}, ${tokenHash},
              now() + make_interval(hours => ${passkeyLimits.sessionHours}))`);
    return member;
  });
}
