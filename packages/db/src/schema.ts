import type { EstateRole, ManagementType, OccupancyKind } from "@vento-living/domain";
import { sql } from "drizzle-orm";
import { boolean, date, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import type { AuditDetails } from "./audit.ts";
import { bytea, createdAt, newId, time } from "./columns.ts";

// Describes the tables for queries. The SQL files in migrations/ create them.

const id = () => uuid("id").primaryKey().notNull();

export const users = pgTable("users", {
  id: newId(),
  phone: text("phone").notNull(),
  status: text("status").$type<"active" | "blocked">().notNull().default("active"),
  /** Goes up when the number is blocked. Codes and sessions from an older round never work. */
  signInRound: integer("sign_in_round").notNull().default(1),
  createdAt: createdAt(),
});

export const loginCodes = pgTable("login_codes", {
  id: newId(),
  phoneHash: bytea("phone_hash").notNull(),
  ipHash: bytea("ip_hash").notNull(),
  codeHash: bytea("code_hash").notNull(),
  /** The user's round when the code was sent. Null if none was sent. */
  signInRound: integer("sign_in_round"),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: time("expires_at").notNull(),
  consumedAt: time("consumed_at"),
  createdAt: createdAt(),
});

export const signInTries = pgTable("sign_in_tries", {
  id: newId(),
  ipHash: bytea("ip_hash").notNull(),
  createdAt: createdAt(),
});

export const sessions = pgTable("sessions", {
  id: newId(),
  userId: uuid("user_id").notNull(),
  tokenHash: bytea("token_hash").notNull(),
  signInRound: integer("sign_in_round").notNull(),
  client: text("client").$type<"web" | "mobile">().notNull(),
  expiresAt: time("expires_at").notNull(),
  revokedAt: time("revoked_at"),
  createdAt: createdAt(),
});

export const estates = pgTable("estates", {
  id: id(),
  name: text("name").notNull(),
  state: text("state").notNull(),
  managementType: text("management_type").$type<ManagementType>().notNull(),
  trialStartsOn: date("trial_starts_on").notNull(),
  /** The last day. */
  trialEndsOn: date("trial_ends_on").notNull(),
  /** This estate's own switch. Electricity is on only when the master switch is too. */
  electricityOn: boolean("electricity_on").notNull().default(false),
  createdAt: createdAt(),
});

export const estatePeople = pgTable("estate_people", {
  id: newId(),
  estateId: uuid("estate_id").notNull(),
  userId: uuid("user_id").notNull(),
  fullName: text("full_name").notNull(),
  phone: text("phone").notNull(),
  createdAt: createdAt(),
});

export const estateRoles = pgTable("estate_roles", {
  id: newId(),
  estateId: uuid("estate_id").notNull(),
  personId: uuid("person_id").notNull(),
  role: text("role").$type<EstateRole>().notNull(),
  startedAt: time("started_at").notNull().defaultNow(),
  endedAt: time("ended_at"),
});

export const homes = pgTable("homes", {
  id: newId(),
  estateId: uuid("estate_id").notNull(),
  label: text("label").notNull(),
  version: integer("version").notNull().default(1),
  archivedAt: time("archived_at"),
  createdAt: createdAt(),
});

export const occupancies = pgTable("occupancies", {
  id: newId(),
  estateId: uuid("estate_id").notNull(),
  homeId: uuid("home_id").notNull(),
  personId: uuid("person_id").notNull(),
  kind: text("kind").$type<OccupancyKind>().notNull(),
  livesHere: boolean("lives_here").notNull(),
  underId: uuid("under_id"),
  startsAt: time("starts_at").notNull().default(sql`clock_timestamp()`),
  /** What the manager chose. Never use it to decide access. */
  ownEndsAt: time("own_ends_at"),
  /** When access really stops. */
  endsAt: time("ends_at"),
  createdAt: createdAt(),
  /**
   * The database fills in these four. Null for a link whose start isn't in the history. For
   * someone a resident added, `addedBy` is whoever stood behind the main person then.
   */
  addedBy: uuid("added_by"),
  addedAt: time("added_at"),
  /** The latest check. History keeps them all. */
  checkedBy: uuid("checked_by"),
  checkedAt: time("checked_at"),
  /** As a resident typed it. Set only for someone a resident added. Residents see this name. */
  typedName: text("typed_name"),
  /** "Can answer gate requests". Only for household. */
  answersGate: boolean("answers_gate").notNull().default(false),
});

/** Shared across estates. Estates see only those they have appointed. */
export const managementCompanies = pgTable("management_companies", {
  id: newId(),
  name: text("name").notNull(),
  code: text("code").notNull(),
  createdAt: createdAt(),
});

export const companyMembers = pgTable("company_members", {
  id: newId(),
  companyId: uuid("company_id").notNull(),
  userId: uuid("user_id").notNull(),
  fullName: text("full_name").notNull(),
  isAdmin: boolean("is_admin").notNull(),
  /** The database fills in who and when. Null for the first admin. */
  addedBy: uuid("added_by"),
  createdAt: createdAt(),
  endedBy: uuid("ended_by"),
  endedAt: time("ended_at"),
});

export const managementAppointments = pgTable("management_appointments", {
  id: newId(),
  estateId: uuid("estate_id").notNull(),
  companyId: uuid("company_id").notNull(),
  startedAt: time("started_at").notNull(),
  endedAt: time("ended_at"),
});

/** Works only while the appointment and the company person are current too. */
export const companyEstateAccess = pgTable("company_estate_access", {
  id: newId(),
  estateId: uuid("estate_id").notNull(),
  appointmentId: uuid("appointment_id").notNull(),
  companyId: uuid("company_id").notNull(),
  memberId: uuid("member_id").notNull(),
  personId: uuid("person_id").notNull(),
  startedAt: time("started_at").notNull(),
  endedAt: time("ended_at"),
});

export const auditLog = pgTable("audit_log", {
  id: newId(),
  estateId: uuid("estate_id").notNull(),
  actorKind: text("actor_kind").$type<"person" | "platform" | "company">().notNull(),
  actorId: uuid("actor_id"),
  action: text("action").notNull(),
  targetId: uuid("target_id"),
  details: jsonb("details").$type<AuditDetails>().notNull().default({}),
  createdAt: createdAt(),
});
