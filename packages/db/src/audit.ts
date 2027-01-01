import type { EstateRole, LagosDate, OccupancyKind, TrialReason } from "@vento-living/domain";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type { EstateAccess } from "./access.ts";
import type { Transaction } from "./client.ts";
import { auditLog, estatePeople, homes, managementCompanies } from "./schema.ts";

type RoleDetails = { personId: string; role: EstateRole };
type TrialDetails = { from: LagosDate; to: LagosDate; reason: TrialReason };
type CompanyDetails = { companyId: string };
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
      /** `now`: access stopped at once, and not at the end of the last day. */
      details: OccupancyDetails & { lastDay: LagosDate; household: number; now?: true };
    }
  | { action: "occupancy.end_cancelled"; targetId: string; details: OccupancyDetails }
  | {
      action: "occupancy.lives_here_changed";
      targetId: string;
      details: OccupancyDetails & { livesHere: boolean; household: number };
    }
  /** From the person they live under: whether they can answer gate requests. */
  | {
      action: "occupancy.gate_answers_changed";
      targetId: string;
      details: OccupancyDetails & { on: boolean };
    }
  /** The links that were checked, for our own records. Screens don't get them. */
  | { action: "home.checked"; targetId: string; details: { occupancyIds: string[] } }
  // From the owner contact.
  | { action: "company.appointed" | "company.ended"; targetId: string; details: CompanyDetails }
  | {
      action: "company.replaced";
      targetId: string;
      details: CompanyDetails & { previousCompanyId: string };
    }
  // From the company's admin. See `companies.ts`.
  | {
      action: "company_access.given" | "company_access.ended";
      targetId: string;
      details: CompanyDetails & { personId: string };
    }
  // Only our staff write these. See `activity.ts`.
  | { action: "trial.changed"; details: TrialDetails }
  | { action: "electricity.changed"; details: { on: boolean } };

/** Older entries also say when a person was added. Now the role or home entry covers that. */
type AuditAction = AuditEvent["action"] | "person.added";
export type AuditDetails = Partial<
  RoleDetails &
    OccupancyDetails &
    TrialDetails &
    CompanyDetails & {
      previousCompanyId: string;
      occupancyIds: string[];
      count: number;
      lastDay: LagosDate;
      household: number;
      livesHere: boolean;
      on: boolean;
      now: true;
    }
>;

/**
 * For "platform", the id of the member of staff. For "company", the admin's id in their company,
 * because they may have no record in this estate. Estates are never told either.
 */
export type Actor = { kind: "person" | "platform" | "company"; id: string };

export const actorOf = (access: Pick<EstateAccess, "personId">): Actor => ({
  kind: "person",
  id: access.personId,
});

/** Call these in the same transaction as the change, so neither can exist without the other. */
export async function recordAudits(
  tx: Transaction,
  estateId: string,
  actor: Actor,
  events: AuditEvent[],
): Promise<void> {
  const rows = events.map(
    (event) => sql`(${estateId}, ${actor.kind}, ${actor.id},
      ${event.action}, ${"targetId" in event ? event.targetId : null},
      ${JSON.stringify("details" in event ? event.details : {})}::jsonb)`,
  );
  // Plain SQL, because Drizzle names every column and we aren't allowed to set the time.
  await tx.execute(sql`
    insert into audit_log (estate_id, actor_kind, actor_id, action, target_id, details)
    values ${sql.join(rows, sql`, `)}`);
}

export const recordAudit = (
  tx: Transaction,
  estateId: string,
  actor: Actor,
  event: AuditEvent,
): Promise<void> => recordAudits(tx, estateId, actor, [event]);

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
  const companyIds = ids(
    page.flatMap(({ details }) => [details.companyId ?? null, details.previousCompanyId ?? null]),
  );
  const companies = await tx
    .select({ id: managementCompanies.id, name: managementCompanies.name })
    .from(managementCompanies)
    .where(inArray(managementCompanies.id, companyIds));
  const names = new Map([...people, ...places, ...companies].map(({ id, name }) => [id, name]));
  const nameOf = (id: string | null | undefined) => (id && names.get(id)) || null;

  const entries = page.map((row) => {
    const { id, createdAt, action, actorId, personId, homeId, details } = row;
    const { companyId, previousCompanyId, ...others } = details;
    const { personId: _person, homeId: _home, occupancyIds: _links, ...rest } = others;
    const companyName = nameOf(companyId);
    return {
      id,
      createdAt: createdAt.toISOString(),
      action: action as AuditAction,
      actorId,
      actorName: row.actorKind === "company" ? companyName : nameOf(actorId),
      personName: nameOf(personId),
      homeLabel: nameOf(homeId),
      companyName,
      previousCompanyName: nameOf(previousCompanyId),
      details: rest,
    };
  });
  return { entries, next: rows.length > limit ? (entries.at(-1)?.id ?? null) : null };
}
