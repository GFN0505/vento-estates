import type { EstateRole, LagosDate, OccupancyKind, TrialReason } from "@vento-estates/domain";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { EstateAccess } from "./access.ts";
import type { Transaction } from "./client.ts";
import { auditLog, estatePeople, homes } from "./schema.ts";

type RoleDetails = { personId: string; role: EstateRole };
type TrialDetails = { from: LagosDate; to: LagosDate; reason: TrialReason };
type OccupancyDetails = { homeId: string; personId: string; kind: OccupancyKind };

/**
 * Everything we record. The types keep names, phone numbers and free text out:
 * add a new action here instead of passing loose details.
 */
export type AuditEvent =
  | { action: "estate.created" }
  | { action: "estate.renamed" }
  | { action: "person.renamed"; targetId: string }
  | { action: "role.given"; targetId: string; details: RoleDetails }
  | { action: "role.ended"; targetId: string; details: RoleDetails }
  | { action: "homes.added"; details: { count: number } }
  | { action: "home.renamed"; targetId: string }
  | { action: "home.archived"; targetId: string }
  | { action: "occupancy.added"; targetId: string; details: OccupancyDetails }
  | {
      action: "occupancy.ended";
      targetId: string;
      details: OccupancyDetails & { lastDay: LagosDate; household: number };
    }
  | { action: "occupancy.end_cancelled"; targetId: string; details: OccupancyDetails }
  | {
      action: "occupancy.lives_here_changed";
      targetId: string;
      details: OccupancyDetails & { livesHere: boolean; household: number };
    }
  // Only our staff write these. See `activity.ts`.
  | { action: "trial.changed"; details: TrialDetails }
  | { action: "electricity.changed"; details: { on: boolean } };

/** Older entries also say when a person was added. Now the role or home entry covers that. */
type AuditAction = AuditEvent["action"] | "person.added";
export type AuditDetails = Partial<
  RoleDetails &
    OccupancyDetails &
    TrialDetails & {
      count: number;
      lastDay: LagosDate;
      household: number;
      livesHere: boolean;
      on: boolean;
    }
>;

/** For "platform", the id of the member of staff. Estates are never told it. */
export type Actor = { kind: "person" | "platform"; id: string };

export const actorOf = (access: EstateAccess): Actor => ({ kind: "person", id: access.personId });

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
    values (${estateId}, ${actor.kind}, ${actor.id},
            ${event.action}, ${"targetId" in event ? event.targetId : null},
            ${JSON.stringify("details" in event ? event.details : {})}::jsonb)`);
}

/** Newest first, with today's names looked up. `next` is set only when there is another page. */
export async function readAudit({ tx, estateId }: EstateAccess, before?: string, limit = 50) {
  const rows = await tx
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.estateId, estateId), before ? lt(auditLog.id, before) : undefined))
    .orderBy(desc(auditLog.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit).map((row) => ({
    ...row,
    actorId: row.actorKind === "person" ? row.actorId : null,
    personId: row.details.personId ?? (row.action.startsWith("person.") ? row.targetId : null),
    homeId: row.details.homeId ?? (row.action.startsWith("home.") ? row.targetId : null),
  }));

  const ids = (values: (string | null)[]) => [...new Set(values.filter((id) => id !== null))];
  const people = await tx
    .select({ id: estatePeople.id, name: estatePeople.fullName })
    .from(estatePeople)
    .where(
      and(
        eq(estatePeople.estateId, estateId),
        inArray(estatePeople.id, ids(page.flatMap((row) => [row.actorId, row.personId]))),
      ),
    );
  const places = await tx
    .select({ id: homes.id, name: homes.label })
    .from(homes)
    .where(and(eq(homes.estateId, estateId), inArray(homes.id, ids(page.map((r) => r.homeId)))));
  const names = new Map([...people, ...places].map(({ id, name }) => [id, name]));
  const nameOf = (id: string | null) => (id && names.get(id)) || null;

  const entries = page.map(({ id, createdAt, action, actorId, personId, homeId, details }) => {
    const { personId: _person, homeId: _home, ...rest } = details;
    return {
      id,
      createdAt: createdAt.toISOString(),
      action: action as AuditAction,
      actorId,
      actorName: nameOf(actorId),
      personName: nameOf(personId),
      homeLabel: nameOf(homeId),
      companyName: null,
      previousCompanyName: null,
      details: rest,
    };
  });
  return { entries, next: rows.length > limit ? (entries.at(-1)?.id ?? null) : null };
}
