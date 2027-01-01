import type { EstateRole, OccupancyKind } from "@vento-estates/domain";
import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { AuditDetails } from "./audit.ts";

// Describes the tables for queries. The SQL files in migrations/ create them.

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
const time = (name: string) => timestamp(name, { withTimezone: true });
const id = () => uuid("id").primaryKey().notNull();
const newId = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => time("created_at").notNull().defaultNow();

export const users = pgTable("users", {
  id: newId(),
  phone: text("phone").notNull(),
  status: text("status").$type<"active" | "blocked">().notNull().default("active"),
  createdAt: createdAt(),
});

export const loginCodes = pgTable("login_codes", {
  id: newId(),
  phoneHash: bytea("phone_hash").notNull(),
  ipHash: bytea("ip_hash").notNull(),
  codeHash: bytea("code_hash").notNull(),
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
  client: text("client").$type<"web" | "mobile">().notNull(),
  expiresAt: time("expires_at").notNull(),
  revokedAt: time("revoked_at"),
  createdAt: createdAt(),
});

export const estates = pgTable("estates", {
  id: id(),
  name: text("name").notNull(),
  state: text("state").notNull(),
  managementType: text("management_type").$type<"association" | "manager">().notNull(),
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
});

export const auditLog = pgTable("audit_log", {
  id: newId(),
  estateId: uuid("estate_id").notNull(),
  actorKind: text("actor_kind").$type<"person" | "platform">().notNull(),
  actorId: uuid("actor_id"),
  action: text("action").notNull(),
  targetId: uuid("target_id"),
  details: jsonb("details").$type<AuditDetails>().notNull().default({}),
  createdAt: createdAt(),
});
