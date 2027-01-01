import { normaliseCompanyCode, normalisePhone, tidyText } from "@vento-estates/domain";
import { z } from "zod";

// The parts that requests are made of.

/** Lowercase, as the database writes them, so two spellings of one id always compare equal. */
export const idParam = z.uuid().toLowerCase();

export const phone = z
  .string()
  .max(30)
  .transform((value, context) => {
    const normalised = normalisePhone(value);
    if (normalised) return normalised;
    context.addIssue({ code: "custom", message: "Enter a valid phone number." });
    return z.NEVER;
  });

/** Capitals, spaces and hyphens don't matter. */
export const companyCode = z
  .string()
  .max(30)
  .transform((value, context) => {
    const normalised = normaliseCompanyCode(value);
    if (normalised) return normalised;
    context.addIssue({ code: "custom", message: "Enter the 8-character code, like ABCD-2345." });
    return z.NEVER;
  });

const normalText = "Use letters, numbers and normal punctuation.";
/**
 * Refuses control characters and broken Unicode, and tidies the rest, so two names that look
 * the same are saved the same.
 */
export const visibleText = z
  .string()
  .regex(/^[^\p{Cc}\p{Cs}]*$/u, normalText)
  .transform(tidyText);
export const tidied = z.string().regex(/^\P{Cf}*$/u, normalText);

export const name = visibleText.pipe(
  tidied.min(1, "Enter a name.").max(120, "Use 120 letters or fewer."),
);

/** The record as the person saw it. If it has changed since, the answer is `changed`. */
export const version = z.int().min(1).max(2_147_483_647);

/** A calendar day in Lagos. */
export const date = z.iso
  .date("Enter a date.")
  .refine((value) => value >= "2000-01-01", "Choose a later date.")
  .refine((value) => value < "2200-01-01", "Choose an earlier date.");

/**
 * A name as it is saved now. Invisible characters are allowed here, so an older name that has
 * one can still be corrected.
 */
export const savedName = z
  .string()
  .regex(/^[^\p{Cc}\p{Cs}]*$/u, normalText)
  .max(120);
