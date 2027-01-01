import { timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type { Database } from "./client.ts";
import { loginCodes, sessions, users } from "./schema.ts";

export const signInLimits = {
  secondsBetweenCodes: 60,
  codesPerPhonePerHour: 5,
  codesPerAddressPerHour: 30,
  attemptsPerCode: 5,
  codeMinutes: 5,
} as const;

/**
 * Saves a code if the limits allow it. `known` is for the server only: callers must give
 * the same answer to the client either way.
 */
export async function saveLoginCode(
  db: Database,
  input: { phone: string; phoneHash: Buffer; ipHash: Buffer; codeHash: Buffer },
): Promise<{ saved: false } | { saved: true; known: boolean }> {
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
      select (
        (select count(*) from login_codes where phone_hash = ${input.phoneHash}
           and created_at > now() - interval '1 hour') < ${signInLimits.codesPerPhonePerHour}
        and (select count(*) from login_codes where ip_hash = ${input.ipHash}
           and created_at > now() - interval '1 hour') < ${signInLimits.codesPerAddressPerHour}
        and not exists (select 1 from login_codes where phone_hash = ${input.phoneHash}
           and created_at > now() - make_interval(secs => ${signInLimits.secondsBetweenCodes}))
      ) as allowed`);
    if (!rows[0]?.allowed) return { saved: false };

    await tx.delete(loginCodes).where(lt(loginCodes.createdAt, sql`now() - interval '1 day'`));
    await tx.insert(loginCodes).values({
      phoneHash: input.phoneHash,
      ipHash: input.ipHash,
      codeHash: input.codeHash,
      expiresAt: sql`now() + make_interval(mins => ${signInLimits.codeMinutes})` as never,
    });
    const [user] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.phone, input.phone), eq(users.status, "active")));
    return { saved: true, known: user !== undefined };
  });
}

/** Swaps a correct code for a session. Only the newest code works, and only once. */
export async function redeemLoginCode(
  db: Database,
  input: {
    phone: string;
    phoneHash: Buffer;
    codeHash: Buffer;
    tokenHash: Buffer;
    client: "web" | "mobile";
    sessionDays: number;
  },
): Promise<boolean> {
  // The attempt is counted and saved first, on its own, so a wrong guess always costs one.
  const newest = db
    .select({ id: loginCodes.id })
    .from(loginCodes)
    .where(eq(loginCodes.phoneHash, input.phoneHash))
    .orderBy(desc(loginCodes.createdAt))
    .limit(1);
  const [attempt] = await db
    .update(loginCodes)
    .set({ attempts: sql`${loginCodes.attempts} + 1` })
    .where(
      and(
        eq(loginCodes.id, sql`(${newest})`),
        isNull(loginCodes.consumedAt),
        gt(loginCodes.expiresAt, sql`now()`),
        lt(loginCodes.attempts, signInLimits.attemptsPerCode),
      ),
    )
    .returning({ id: loginCodes.id, codeHash: loginCodes.codeHash });
  if (!attempt || !timingSafeEqual(attempt.codeHash, input.codeHash)) return false;

  return db.transaction(async (tx) => {
    const [used] = await tx
      .update(loginCodes)
      .set({ consumedAt: sql`now()` })
      .where(and(eq(loginCodes.id, attempt.id), isNull(loginCodes.consumedAt)))
      .returning({ id: loginCodes.id });
    const [user] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.phone, input.phone), eq(users.status, "active")));
    if (!used || !user) return false;
    await tx.insert(sessions).values({
      userId: user.id,
      tokenHash: input.tokenHash,
      client: input.client,
      expiresAt: sql`now() + make_interval(days => ${input.sessionDays})` as never,
    });
    return true;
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
