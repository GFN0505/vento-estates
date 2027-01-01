import { timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { loginCodes, sessions, signInTries, users } from "./schema.ts";

export const signInLimits = {
  // For one phone number asked for from one place.
  secondsBetweenCodes: 60,
  // Well under the daily limit below, so one place can't use up someone's whole day.
  codesPerDay: 5,
  // For one phone number from anywhere. Limits SMS cost and guessing.
  codesPerPhonePerDay: 15,
  // For one place. Mobile networks put many people behind one address, so this is generous.
  codesPerAddressPerHour: 60,
  triesPerAddressPerHour: 60,
  triesPerCode: 5,
  codeMinutes: 5,
} as const;

/**
 * Saves a code if the limits allow it. `known` is for the server only: callers must give
 * the same answer to the client either way.
 */
export async function saveLoginCode(
  db: Database,
  input: { phone: string; phoneHash: Buffer; ipHash: Buffer; codeHash: Buffer },
): Promise<{ saved: false } | { saved: true; known: boolean; requestId: string }> {
  return db.transaction(async (tx) => {
    // Requests for the same phone or address wait their turn, so the limits can't be raced.
    // Locks are taken in number order so two requests can't block each other.
    const locks = [input.phoneHash, input.ipHash]
      .map((hash) => hash.readBigInt64BE(0))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const lock of locks) {
      await tx.execute(sql`select pg_advisory_xact_lock(${lock.toString()}::bigint)`);
    }
    const { rows } = await tx.execute<{ allowed: boolean }>(sql`
      with phone as (
        select ip_hash, created_at from login_codes
        where phone_hash = ${input.phoneHash} and created_at > now() - interval '1 day'
      ), same_place as (
        select created_at from phone where ip_hash = ${input.ipHash}
      )
      select (
        (select count(*) from phone) < ${signInLimits.codesPerPhonePerDay}
        and (select count(*) from same_place) < ${signInLimits.codesPerDay}
        and not exists (select 1 from same_place
          where created_at > now() - make_interval(secs => ${signInLimits.secondsBetweenCodes}))
        and (select count(*) from login_codes where ip_hash = ${input.ipHash}
          and created_at > now() - interval '1 hour') < ${signInLimits.codesPerAddressPerHour}
      ) as allowed`);
    if (!rows[0]?.allowed) return { saved: false };

    const old = sql`now() - interval '1 day'`;
    await tx.delete(loginCodes).where(lt(loginCodes.createdAt, old));
    await tx.delete(signInTries).where(lt(signInTries.createdAt, old));
    const [user] = await tx
      .select({ round: users.signInRound })
      .from(users)
      .where(and(eq(users.phone, input.phone), eq(users.status, "active")));
    const [code] = await tx
      .insert(loginCodes)
      .values({
        phoneHash: input.phoneHash,
        ipHash: input.ipHash,
        codeHash: input.codeHash,
        signInRound: user?.round ?? null,
        expiresAt: sql`now() + make_interval(mins => ${signInLimits.codeMinutes})` as never,
      })
      .returning({ id: loginCodes.id });
    if (!code) throw new Error("Code was not saved");
    return { saved: true, known: user !== undefined, requestId: code.id };
  });
}

/**
 * Swaps a correct code for a session. A code works only with the request id given to whoever
 * asked for it, so a stranger's wrong guesses can't use up someone else's code.
 */
export async function redeemLoginCode(
  db: Database,
  input: {
    requestId: string;
    phone: string;
    phoneHash: Buffer;
    ipHash: Buffer;
    codeHash: Buffer;
    tokenHash: Buffer;
    client: "web" | "mobile";
    sessionDays: number;
  },
): Promise<"accepted" | "wrong" | "too-many"> {
  // Counted and saved before we look at the code, so a try always costs one.
  const allowed = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${input.ipHash.readBigInt64BE(0).toString()}::bigint)`,
    );
    const tries = await tx.$count(
      signInTries,
      and(
        eq(signInTries.ipHash, input.ipHash),
        gt(signInTries.createdAt, sql`now() - interval '1 hour'`),
      ),
    );
    if (tries >= signInLimits.triesPerAddressPerHour) return false;
    await tx.insert(signInTries).values({ ipHash: input.ipHash });
    return true;
  });
  if (!allowed) return "too-many";

  const [attempt] = await db
    .update(loginCodes)
    .set({ attempts: sql`${loginCodes.attempts} + 1` })
    .where(
      and(
        eq(loginCodes.id, input.requestId),
        eq(loginCodes.phoneHash, input.phoneHash),
        isNull(loginCodes.consumedAt),
        gt(loginCodes.expiresAt, sql`now()`),
        lt(loginCodes.attempts, signInLimits.triesPerCode),
      ),
    )
    .returning({ id: loginCodes.id, codeHash: loginCodes.codeHash });
  if (!attempt || !timingSafeEqual(attempt.codeHash, input.codeHash)) return "wrong";

  return db.transaction(async (tx) => {
    const [used] = await tx
      .update(loginCodes)
      .set({ consumedAt: sql`now()` })
      .where(and(eq(loginCodes.id, attempt.id), isNull(loginCodes.consumedAt)))
      .returning({ round: loginCodes.signInRound });
    // If the number is blocked right after this, the session keeps the round read here, which is
    // then too old to work.
    const [user] = await tx
      .select({ id: users.id, round: users.signInRound })
      .from(users)
      .where(and(eq(users.phone, input.phone), eq(users.status, "active")));
    if (!used || !user || used.round !== user.round) return "wrong";
    await tx.insert(sessions).values({
      userId: user.id,
      tokenHash: input.tokenHash,
      signInRound: user.round,
      client: input.client,
      expiresAt: sql`now() + make_interval(days => ${input.sessionDays})` as never,
    });
    return "accepted";
  });
}

export async function findSession(db: Database, tokenHash: Buffer) {
  const [session] = await db
    .select({ sessionId: sessions.id, userId: users.id })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, sql`now()`),
        eq(users.status, "active"),
        eq(users.signInRound, sessions.signInRound),
      ),
    );
  return session ?? null;
}

export async function endSession(db: Database, sessionId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}

export async function endAllSessions(db: Database, userId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}
