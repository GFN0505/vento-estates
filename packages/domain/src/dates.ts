/** Lagos is one hour ahead of UTC all year. */
const lagosAheadMs = 3_600_000;
const dayMs = 86_400_000;

/** A calendar date in Lagos, such as "2027-01-31". */
export type LagosDate = string;

export function lagosDate(at: Date): LagosDate {
  return new Date(at.getTime() + lagosAheadMs).toISOString().slice(0, 10);
}

/** The first moment after a Lagos date, for things that last "until the end of" that day. */
export function endOfLagosDay(date: LagosDate): Date {
  return new Date(Date.parse(`${date}T00:00:00Z`) - lagosAheadMs + dayMs);
}
