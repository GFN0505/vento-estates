import { estateRoles, normalisePhone, tidyText } from "@vento-estates/domain";
import { z } from "zod";

export type * from "./responses.ts";

/** Lowercase, as the database writes them, so two spellings of one id always compare equal. */
export const idParam = z.uuid().toLowerCase();

const phone = z
  .string()
  .max(30)
  .transform((value, context) => {
    const normalised = normalisePhone(value);
    if (normalised) return normalised;
    context.addIssue({ code: "custom", message: "Enter a valid phone number." });
    return z.NEVER;
  });

const normalText = "Use letters, numbers and normal punctuation.";
/**
 * Refuses control characters and broken Unicode, and tidies the rest, so two names that look
 * the same are saved the same.
 */
const visibleText = z
  .string()
  .regex(/^[^\p{Cc}\p{Cs}]*$/u, normalText)
  .transform(tidyText);
const tidied = z.string().regex(/^\P{Cf}*$/u, normalText);

const name = visibleText.pipe(tidied.min(1, "Enter a name.").max(120, "Use 120 letters or fewer."));

const homeLabel = visibleText.pipe(
  tidied.min(1, "Enter a home name.").max(60, "Use 60 letters or fewer for a home."),
);

/** The home as the person saw it. If it has changed since, the answer is `changed`. */
const version = z.int().min(1).max(2_147_483_647);

/** Someone new, or someone already saved in this estate. */
const person = z.union([
  z.strictObject({ fullName: name, phone }),
  z.strictObject({ personId: idParam }),
]);

export const requestCodeBody = z.strictObject({ phone });
export const verifyCodeBody = z.strictObject({
  /** From /auth/code. Ties the code to the person who asked for it. */
  requestId: z.uuid(),
  phone,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code."),
  /** Web gets a cookie. Mobile gets a token to keep in secure storage. */
  client: z.enum(["web", "mobile"]),
});
export const editEstateBody = z.strictObject({ name });

export const addHomesBody = z.strictObject({
  labels: z
    .array(homeLabel)
    .min(1, "Enter at least one home.")
    .max(500, "Add 500 homes or fewer at a time."),
});
export const renameHomeBody = z.strictObject({ version, label: homeLabel });
export const archiveHomeBody = z.strictObject({ version });
export const addOccupancyBody = z.discriminatedUnion("kind", [
  z.strictObject({ version, kind: z.literal("owner"), livesHere: z.boolean(), person }),
  z.strictObject({ version, kind: z.literal("tenant"), person }),
  /** `underId` is the occupancy of the owner or tenant they live with. */
  z.strictObject({ version, kind: z.literal("household"), underId: idParam, person }),
]);
export const endOccupancyBody = z.strictObject({
  version,
  /** Access lasts to the end of this day in Lagos. Null ends it now. */
  lastDay: z.iso
    .date("Enter a date.")
    .refine((date) => date >= "2000-01-01", "Choose a later date.")
    .refine((date) => date < "2200-01-01", "Choose an earlier date.")
    .nullable(),
});
export const cancelEndBody = z.strictObject({ version });
export const livesHereBody = z.strictObject({ version, livesHere: z.boolean() });

export const addRoleBody = z.strictObject({ role: z.enum(estateRoles), person });
export const renamePersonBody = z.strictObject({
  fullName: name,
  /** The name as the person saw it. If it has changed since, the answer is `changed`. */
  // Invisible characters are allowed here, so an older name that has one can still be corrected.
  previousName: z
    .string()
    .regex(/^[^\p{Cc}\p{Cs}]*$/u, "Use letters, numbers and normal punctuation.")
    .max(120),
});

// What each body looks like before checking, for the code that sends it.
export type RequestCodeBody = z.input<typeof requestCodeBody>;
export type VerifyCodeBody = z.input<typeof verifyCodeBody>;
export type PersonInput = z.input<typeof person>;
export type AddHomesBody = z.input<typeof addHomesBody>;
export type RenameHomeBody = z.input<typeof renameHomeBody>;
export type ArchiveHomeBody = z.input<typeof archiveHomeBody>;
export type AddOccupancyBody = z.input<typeof addOccupancyBody>;
export type EndOccupancyBody = z.input<typeof endOccupancyBody>;
export type CancelEndBody = z.input<typeof cancelEndBody>;
export type LivesHereBody = z.input<typeof livesHereBody>;
export type AddRoleBody = z.input<typeof addRoleBody>;
export type RenamePersonBody = z.input<typeof renamePersonBody>;
