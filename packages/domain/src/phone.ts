import { tidyText } from "./text.ts";

/**
 * Turns what a person types into one standard form, such as +2348031234567.
 * Returns null when it can't be a phone number. Numbers outside Nigeria need a "+".
 */
export function normalisePhone(input: string): string | null {
  const compact = tidyText(input).replace(/[\s().\p{Dash_Punctuation}]/gu, "");
  if (!/^\+?\d+$/.test(compact)) return null;

  const nigerian = /^(?:\+?234|0)0?([789][01]\d{8})$/.exec(compact);
  if (nigerian) return `+234${nigerian[1]}`;

  if (compact.startsWith("+234")) return null;
  return /^\+[1-9]\d{7,14}$/.test(compact) ? compact : null;
}
