import { estateRoles, normalisePhone } from "@vento-estates/domain";
import { z } from "zod";

const phone = z
  .string()
  .max(30)
  .transform((value, context) => {
    const normalised = normalisePhone(value);
    if (normalised) return normalised;
    context.addIssue({ code: "custom", message: "Enter a valid phone number." });
    return z.NEVER;
  });

const name = z
  .string()
  .regex(/^\P{Cc}*$/u, "Use letters, numbers and normal punctuation.")
  .trim()
  .min(1, "Enter a name.")
  .max(120, "Use 120 letters or fewer.");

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
export const addPersonBody = z.strictObject({ fullName: name, phone, role: z.enum(estateRoles) });
export const giveRoleBody = z.strictObject({ role: z.enum(estateRoles) });
/** Lowercase, as the database writes them, so two spellings of one id always compare equal. */
export const idParam = z.uuid().toLowerCase();

export type ApiError = { error: { code: string; message: string; requestId: string } };
