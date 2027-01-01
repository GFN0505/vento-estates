import type { StaffRole } from "@vento-estates/domain";
import { bigint, date, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import type { ActivityDetails } from "./activity.ts";
import { bytea, createdAt, newId, time } from "./columns.ts";

// Our own tables. Only the staff server's database role can reach them.

export const platformStaff = pgTable("platform_staff", {
  id: newId(),
  fullName: text("full_name").notNull(),
  role: text("role").$type<StaffRole>().notNull(),
  version: integer("version").notNull().default(1),
  inviteHash: bytea("invite_hash"),
  inviteExpiresAt: time("invite_expires_at"),
  /** Who made the live link. The database sets it. */
  invitedBy: uuid("invited_by"),
  credentialId: text("credential_id"),
  publicKey: bytea("public_key"),
  counter: bigint("counter", { mode: "number" }),
  createdAt: createdAt(),
  removedAt: time("removed_at"),
});

export const platformSessions = pgTable("platform_sessions", {
  id: newId(),
  staffId: uuid("staff_id").notNull(),
  credentialId: text("credential_id").notNull(),
  tokenHash: bytea("token_hash").notNull(),
  expiresAt: time("expires_at").notNull(),
  endedAt: time("ended_at"),
  createdAt: createdAt(),
});

export const platformChallenges = pgTable("platform_challenges", {
  id: newId(),
  purpose: text("purpose").$type<"sign_in" | "set_up">().notNull(),
  staffId: uuid("staff_id"),
  challenge: text("challenge").notNull(),
  ipHash: bytea("ip_hash").notNull(),
  expiresAt: time("expires_at").notNull(),
  createdAt: createdAt(),
});

export const platformSettings = pgTable("platform_settings", {
  id: newId(),
  name: text("name").$type<"trial_days" | "electricity_on">().notNull(),
  value: integer("value").notNull(),
  startsOn: date("starts_on").notNull(),
  createdAt: createdAt(),
});

export const platformActivity = pgTable("platform_activity", {
  id: newId(),
  staffId: uuid("staff_id").notNull(),
  action: text("action").notNull(),
  aboutEstateId: uuid("about_estate_id"),
  targetId: uuid("target_id"),
  details: jsonb("details").$type<ActivityDetails>().notNull().default({}),
  createdAt: createdAt(),
});
