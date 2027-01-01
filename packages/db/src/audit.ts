import type { EstateRole } from "@vento-estates/domain";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import type { EstateAccess } from "./access.ts";
import type { Transaction } from "./client.ts";
import { auditLog } from "./schema.ts";

/**
 * Everything we record. The types keep names, phone numbers and free text out:
 * add a new action here instead of passing loose details.
 */
export type AuditEvent =
  | { action: "estate.created" }
  | { action: "estate.renamed" }
  | { action: "person.added"; targetId: string }
  | { action: "role.given"; targetId: string; details: { personId: string; role: EstateRole } }
  | { action: "role.ended"; targetId: string; details: { personId: string; role: EstateRole } };

export type Actor = { kind: "person"; id: string } | { kind: "platform" };

/** Call this in the same transaction as the change, so neither can exist without the other. */
export async function recordAudit(
  tx: Transaction,
  estateId: string,
  actor: Actor,
  event: AuditEvent,
): Promise<void> {
  // Plain SQL, because Drizzle names every column and we aren't allowed to set the time.
  await tx.execute(sql`
    insert into audit_log (estate_id, actor_kind, actor_id, action, target_id, details)
    values (${estateId}, ${actor.kind}, ${actor.kind === "person" ? actor.id : null},
            ${event.action}, ${"targetId" in event ? event.targetId : null},
            ${JSON.stringify("details" in event ? event.details : {})}::jsonb)`);
}

/** Newest first. `next` is set only when there is another page. */
export async function readAudit({ tx, estateId }: EstateAccess, before?: string, limit = 50) {
  const rows = await tx
    .select({
      id: auditLog.id,
      actorKind: auditLog.actorKind,
      actorId: auditLog.actorId,
      action: auditLog.action,
      targetId: auditLog.targetId,
      details: auditLog.details,
      createdAt: auditLog.createdAt,
    })
    .from(auditLog)
    .where(and(eq(auditLog.estateId, estateId), before ? lt(auditLog.id, before) : undefined))
    .orderBy(desc(auditLog.id))
    .limit(limit + 1);
  const entries = rows.slice(0, limit);
  return { entries, next: rows.length > limit ? (entries.at(-1)?.id ?? null) : null };
}
