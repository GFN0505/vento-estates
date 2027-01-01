import { estateRoles } from "@vento-living/domain";
import { z } from "zod";
import {
  companyCode,
  date,
  idParam,
  name,
  phone,
  savedName,
  tidied,
  version,
  visibleText,
} from "./fields.ts";

export { idParam } from "./fields.ts";
export type * from "./responses.ts";
export * from "./staff.ts";
export type * from "./staff-responses.ts";

const homeLabel = visibleText.pipe(
  tidied.min(1, "Enter a home name.").max(60, "Use 60 letters or fewer for a home."),
);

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
  lastDay: date.nullable(),
});
export const cancelEndBody = z.strictObject({ version });
export const livesHereBody = z.strictObject({ version, livesHere: z.boolean() });

/**
 * `?limit=` for GET /estate/homes-to-check, from 0 to 1,000. 100 if it isn't given. 0 gives only
 * the total.
 */
export const homesToCheckLimit = z
  .string()
  .regex(/^\d{1,4}$/, "Ask for 1,000 homes or fewer.")
  .transform(Number)
  .pipe(z.int().max(1_000, "Ask for 1,000 homes or fewer."))
  .default(100);
export const checkHomesBody = z.strictObject({
  homes: z
    .array(
      z.strictObject({
        homeId: idParam,
        /** As it came from GET /estate/homes-to-check. */
        seen: z.string().min(1).max(100),
      }),
    )
    .min(1, "Choose at least one home.")
    .max(50, "Check 50 homes or fewer at a time.")
    .refine(
      (homes) => new Set(homes.map(({ homeId }) => homeId)).size === homes.length,
      "Choose each home once.",
    ),
});

/**
 * For a resident. Sending it again is safe while that person is still there, and capitals and
 * extra spaces in the name don't matter. The name typed first stays. The answer never
 * says whether the estate knew the number. After 10 tries in an hour, it is `too_many_tries`.
 */
export const addHouseholdBody = z.strictObject({ fullName: name, phone });
/**
 * "Can answer gate requests". After 30 changes in an hour, the answer is `too_many_tries`. Sending
 * what it is already is safe, and isn't counted.
 */
export const changeHouseholdBody = z.strictObject({ answersGate: z.boolean() });

export const addRoleBody = z.strictObject({ role: z.enum(estateRoles), person });
export const renamePersonBody = z.strictObject({
  fullName: name,
  /** The name as the person saw it. If it has changed since, the answer is `changed`. */
  previousName: savedName,
});

/**
 * For the owner contact. A code that can't be a code is `invalid_input` and isn't counted. A
 * wrong one is `company_not_found`. After 10 of those in an hour, the answer is `too_many_tries`.
 */
export const checkCompanyBody = z.strictObject({ code: companyCode });
export const appointCompanyBody = z.strictObject({
  code: companyCode,
  /** The company the code was for, from /estate/company/check. */
  companyId: idParam,
  /**
   * `current.id` from GET /estate/company, or null when it showed no company. If it has changed
   * since, the answer is `changed`.
   */
  currentId: idParam.nullable(),
});
export const endCompanyBody = z.strictObject({ currentId: idParam });

/** For a company admin. */
export const addCompanyPersonBody = z.strictObject({
  fullName: name,
  phone,
  /** Admins add and remove people, and choose their estates. They open none until chosen. */
  isAdmin: z.boolean(),
});
/** `estateId` is the `id` of an estate from GET /companies/:id/estates. */
export const giveCompanyAccessBody = z.strictObject({ estateId: idParam });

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
export type CheckHomesBody = z.input<typeof checkHomesBody>;
export type AddHouseholdBody = z.input<typeof addHouseholdBody>;
export type ChangeHouseholdBody = z.input<typeof changeHouseholdBody>;
export type AddRoleBody = z.input<typeof addRoleBody>;
export type RenamePersonBody = z.input<typeof renamePersonBody>;
export type CheckCompanyBody = z.input<typeof checkCompanyBody>;
export type AppointCompanyBody = z.input<typeof appointCompanyBody>;
export type EndCompanyBody = z.input<typeof endCompanyBody>;
export type AddCompanyPersonBody = z.input<typeof addCompanyPersonBody>;
export type GiveCompanyAccessBody = z.input<typeof giveCompanyAccessBody>;
