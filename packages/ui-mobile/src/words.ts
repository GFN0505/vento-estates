import { type LagosDate, lagosDate, normalisePhone } from "@vento-living/domain";

// Written out by hand, because some phones have only part of `Intl`.

const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** 25 Nov 2026 */
export function showDay(day: LagosDate): string {
  const [year, month, date] = day.split("-").map(Number);
  return `${date} ${months[(month ?? 1) - 1]} ${year}`;
}

/** 10:42 in Lagos, which is an hour ahead of UTC all year. With the day, if that isn't today. */
export function showTime(at: Date, now = new Date()): string {
  const time = new Date(at.getTime() + 3_600_000).toISOString().slice(11, 16);
  const day = lagosDate(at);
  return day === lagosDate(now) ? time : `${time} on ${showDay(day)}`;
}

/** Nigerian numbers the way people write them: 0803 123 4567. */
export function showPhone(phone: string): string {
  const local = /^\+234(\d{3})(\d{3})(\d{4})$/.exec(phone);
  return local ? `0${local[1]} ${local[2]} ${local[3]}` : phone;
}

/** Hidden marks that make what follows read from the right. */
const turnsRound = /[\u061c\u200f\u202b\u202e\u2067]/;

export function phoneError(phone: string) {
  // Pasted, they can show one number while another is sent.
  if (turnsRound.test(phone)) return "This number has hidden characters. Clear it, then type it.";
  return normalisePhone(phone) ? undefined : "Enter a full phone number, such as 0803 123 4567.";
}

/** Hebrew, Arabic, N'Ko, Adlam and others that are read from the right. */
const fromTheRight =
  /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;

/**
 * A name to put in a sentence. An Arabic one would otherwise turn the number and full stop after it
 * round. For the screen only: never send it or compare it.
 */
export const isolate = (name: string) => (fromTheRight.test(name) ? `\u2068${name}\u2069` : name);

/** "Ada", "Ada and Bola", "Ada, Bola and Chidi" */
export function listNames(all: readonly string[]): string {
  const names = all.map(isolate);
  const last = names.at(-1) ?? "";
  return names.length < 2 ? last : `${names.slice(0, -1).join(", ")} and ${last}`;
}
