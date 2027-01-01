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

const name = z.string().trim().min(1, "Enter a name.").max(120, "Use 120 letters or fewer.");

export const requestCodeBody = z.strictObject({ phone });
export const verifyCodeBody = z.strictObject({
  phone,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code."),
  /** Web gets a cookie. Mobile gets a token to keep in secure storage. */
  client: z.enum(["web", "mobile"]),
});
export const editEstateBody = z.strictObject({ name });
export const addPersonBody = z.strictObject({ fullName: name, phone, role: z.enum(estateRoles) });
export const giveRoleBody = z.strictObject({ role: z.enum(estateRoles) });
export const idParam = z.uuid();

export type ApiError = { error: { code: string; message: string; requestId: string } };
