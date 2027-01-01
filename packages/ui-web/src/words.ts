import { type LagosDate, lagosDate, normalisePhone, type TrialReason } from "@vento-estates/domain";

const inLagos = { timeZone: "Africa/Lagos" } as const;
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  ...inLagos,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("en-GB", {
  ...inLagos,
  hour: "2-digit",
  minute: "2-digit",
});

export const showDate = (iso: string) => dateFormat.format(new Date(iso));
export const showTime = (iso: string) => timeFormat.format(new Date(iso));
/** Noon, so the day is the same whichever way the clock is read. */
export const showDay = (day: LagosDate) => showDate(`${day}T12:00:00Z`);

/** Nigerian numbers the way people write them: 0803 123 4567. */
export function showPhone(phone: string): string {
  const local = /^\+234(\d{3})(\d{3})(\d{4})$/.exec(phone);
  return local ? `0${local[1]} ${local[2]} ${local[3]}` : phone;
}

export const count = (number: number, one: string, many: string) =>
  `${number.toLocaleString("en-NG")} ${number === 1 ? one : many}`;

/** "Ada", "Ada and Bola", "Ada, Bola and Chidi" */
export const listNames = (names: string[]) =>
  new Intl.ListFormat("en-GB", { type: "conjunction" }).format(names);

export const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export const phoneError = (phone: string) =>
  normalisePhone(phone) ? undefined : "Enter a full phone number, such as 0803 123 4567.";

/** The estate sees these in its history, and our staff in Activity. */
export const trialReasonNames: Record<TrialReason, string> = {
  estate_asked: "The estate asked",
  set_up_delayed: "Setting up took longer",
  our_mistake: "We made a mistake",
  agreed_change: "An agreed change",
};

/** `endsOn` is the last day, so the trial still counts on it. */
export const trialHasEnded = (endsOn: LagosDate) => endsOn < lagosDate(new Date());
export const describeTrialEnd = (endsOn: LagosDate) =>
  `Trial ${trialHasEnded(endsOn) ? "ended" : "ends"} on ${showDay(endsOn)}`;

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** For a search box. Every word typed must appear somewhere, whatever its accents or capitals. */
export function matchesSearch(text: string, search: string): boolean {
  const searched = plain(text);
  return plain(search)
    .split(/\s+/)
    .every((word) => searched.includes(word));
}
