import {
  blockReasons,
  managementTypes,
  nigerianStates,
  staffRoles,
  trialReasons,
} from "@vento-estates/domain";
import { z } from "zod";
import { date, idParam, name, phone, version, visibleText } from "./fields.ts";

// What the staff server accepts. Every `id` is made once by the browser when a form opens, so a
// request sent twice is recognised.

const encoded = z.base64url().min(1);
// Browsers and passkey managers add fields of their own. We keep the ones we check and drop the
// rest, so these two aren't strict.
const passkey = {
  id: encoded,
  rawId: encoded,
  type: z.literal("public-key"),
  clientExtensionResults: z.unknown().transform(() => ({})),
};
/** What `startRegistration` in the browser returns. */
const newPasskeyAnswer = z.object({
  ...passkey,
  response: z.object({ clientDataJSON: encoded, attestationObject: encoded }),
});
/** What `startAuthentication` in the browser returns. */
const passkeyAnswer = z.object({
  ...passkey,
  response: z.object({ clientDataJSON: encoded, authenticatorData: encoded, signature: encoded }),
});

/** The part of the set-up link after "#". A damaged one is answered with `link_not_valid`. */
const linkToken = z.string().max(200);

export const startSetUpBody = z.strictObject({ token: linkToken });
export const finishSetUpBody = z.strictObject({
  token: linkToken,
  challengeId: idParam,
  answer: newPasskeyAnswer,
});
export const finishStaffSignInBody = z.strictObject({
  challengeId: idParam,
  answer: passkeyAnswer,
});

export const setUpEstateBody = z.strictObject({
  id: idParam,
  name,
  state: z.enum(nigerianStates, "Choose a state."),
  managementType: z.enum(managementTypes, "Choose who manages the estate."),
  contact: z.strictObject({ fullName: name, phone }),
});
export const changeTrialBody = z.strictObject({
  /** The new last day of the trial. */
  endsOn: date,
  /** The last day as the person saw it. If it has changed since, the answer is `changed`. */
  previousEndsOn: date,
  reason: z.enum(trialReasons, "Choose a reason."),
});
/** For one estate's switch and for the master switch. */
export const switchElectricityBody = z.strictObject({ on: z.boolean() });
export const correctContactNameBody = z
  .strictObject({
    /**
     * The name as the estate sees it now, in the same capitals. Spaces and accents are tidied.
     * If it is different, the answer is `name_differs`. After 10 of those in an hour, the answer
     * is `too_many_tries`.
     */
    previousName: visibleText.pipe(z.string().max(120, "Use 120 letters or fewer.")),
    fullName: name,
  })
  // Otherwise it would be a way to check a name without changing it.
  .refine(({ previousName, fullName }) => previousName !== fullName, {
    path: ["fullName"],
    message: "The new name is the same as the old one.",
  });

export const addCompanyBody = z.strictObject({
  id: idParam,
  name,
  /** The first company admin. Staff can't add another later. */
  admin: z.strictObject({ fullName: name, phone }),
});

export const blockPhoneBody = z.strictObject({
  phone,
  reason: z.enum(blockReasons, "Choose a reason."),
});
export const unblockPhoneBody = z.strictObject({ phone });

export const changeTrialLengthBody = z.strictObject({
  days: z
    .int("Enter a whole number of days.")
    .min(1, "Enter 1 day or more.")
    .max(365, "Enter 365 days or fewer."),
  /** The first day it applies to new trials. */
  startsOn: date,
  /** `trial.latestId` from the settings. If there is a newer one, the answer is `changed`. */
  latestId: idParam,
});

const staffRole = z.enum(staffRoles, "Choose a role.");
export const inviteStaffBody = z.strictObject({ id: idParam, fullName: name, role: staffRole });
export const changeStaffRoleBody = z.strictObject({ version, role: staffRole });
export const renewStaffLinkBody = z.strictObject({ version });
export const removeStaffBody = z.strictObject({ version });

// What each body looks like before checking, for the code that sends it.
export type StartSetUpBody = z.input<typeof startSetUpBody>;
export type FinishSetUpBody = z.input<typeof finishSetUpBody>;
export type FinishStaffSignInBody = z.input<typeof finishStaffSignInBody>;
export type SetUpEstateBody = z.input<typeof setUpEstateBody>;
export type ChangeTrialBody = z.input<typeof changeTrialBody>;
export type SwitchElectricityBody = z.input<typeof switchElectricityBody>;
export type CorrectContactNameBody = z.input<typeof correctContactNameBody>;
export type AddCompanyBody = z.input<typeof addCompanyBody>;
export type BlockPhoneBody = z.input<typeof blockPhoneBody>;
export type UnblockPhoneBody = z.input<typeof unblockPhoneBody>;
export type ChangeTrialLengthBody = z.input<typeof changeTrialLengthBody>;
export type InviteStaffBody = z.input<typeof inviteStaffBody>;
export type ChangeStaffRoleBody = z.input<typeof changeStaffRoleBody>;
export type RenewStaffLinkBody = z.input<typeof renewStaffLinkBody>;
export type RemoveStaffBody = z.input<typeof removeStaffBody>;
