/** Characters that show as nothing, or as a blank. They often come along with pasted text. */
const invisible = /[\p{Default_Ignorable_Code_Point}\u2800]/gu;

/**
 * One form for names that look the same: no invisible characters, single spaces, and each
 * accent stored one way.
 */
export function tidyText(text: string): string {
  return text.replace(invisible, "").replace(/\s+/g, " ").trim().normalize("NFC");
}
