type Refusals = {
  /** Someone changed it first, or it has already ended. */
  changed: undefined;
  /** Waited too long for other changes. */
  busy: undefined;
  not_found: undefined;
  duplicate_homes: { repeated: string[]; existing: string[] };
  home_occupied: undefined;
  owner_exists: undefined;
  tenant_exists: undefined;
  already_in_home: undefined;
  person_exists: { personId: string; fullName: string };
  date_passed: undefined;
  ends_with_main: undefined;
  move_out_pending: undefined;
  only_owners_live_elsewhere: undefined;
  check_one_by_one: undefined;
  own_home: undefined;
  already_has_role: undefined;
  already_appointed: undefined;
  already_in_company: undefined;
  already_has_access: undefined;
  not_yourself: undefined;
  // For residents.
  no_home_access: undefined;
  not_allowed: undefined;
  own_number: undefined;
  household_full: undefined;
  too_many_tries: undefined;
  /** Answered as `too_many_tries`, with its own message. */
  too_many_switches: undefined;
  // For our own staff.
  already_set_up: undefined;
  link_not_valid: undefined;
  wrong_passkey: undefined;
};
export type RefusedCode = keyof Refusals;

/** A rule said no. Throwing it undoes everything else in the transaction. */
export class Refused<Code extends RefusedCode = RefusedCode> extends Error {
  code: Code;
  details: Refusals[Code] | undefined;
  constructor(code: Code, ...[details]: Refusals[Code] extends undefined ? [] : [Refusals[Code]]) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

/** Rules in the migrations that a normal request can run into, mostly when two happen at once. */
const byConstraint = {
  occupancies_one_owner: "owner_exists",
  occupancies_one_tenant: "tenant_exists",
  occupancies_one_link_each: "already_in_home",
  occupancies_end_not_past: "date_passed",
  occupancies_ended: "changed",
  occupancies_under_who_lives_here: "changed",
  occupancies_under_same_home: "not_found",
  occupancies_not_own_check: "own_home",
  occupancies_household_full: "household_full",
  homes_archived: "changed",
  homes_archive_when_empty: "home_occupied",
  // A role given and ended at the same moment by two people.
  estate_roles_check: "changed",
  estates_already_set_up: "already_set_up",
  // An id that was used before.
  platform_staff_pkey: "changed",
  platform_staff_removed: "changed",
  platform_staff_not_self: "not_yourself",
  platform_settings_not_past: "date_passed",
  management_companies_already_set_up: "already_set_up",
  management_appointments_one_current: "changed",
  management_appointments_ended: "changed",
  company_members_one_current: "already_in_company",
  company_members_ended: "changed",
  company_members_not_self: "not_yourself",
  company_estate_access_one_current: "already_has_access",
  company_estate_access_ended: "changed",
  company_estate_access_is_current: "not_found",
} as const satisfies Record<string, RefusedCode>;

export function constraintOf(error: unknown): string | undefined {
  return (error as { cause?: { constraint?: string } } | undefined)?.cause?.constraint;
}

export const codeOf = (error: unknown): string | undefined =>
  (error as { cause?: { code?: string } } | undefined)?.cause?.code;

/**
 * So a slow query isn't hidden behind `busy`. The query's text has $1 in place of each value. The
 * error's own message has the values, so it stays out.
 */
function logIfTooSlow(error: unknown) {
  const { query, cause } = error as { query?: string; cause?: { message?: string } };
  // PostgreSQL also gives this code when a wait for a lock runs out just as the lock comes free.
  if (cause?.message?.includes("user request")) return;
  const text = query?.replace(/\s+/g, " ").trim().slice(0, 300);
  console.error(JSON.stringify({ error: "statement_timeout", code: "57014", query: text }));
}

/** Turns a broken database rule into the matching refusal, and leaves other errors alone. */
export function asRefused(error: unknown): unknown {
  const code = codeOf(error);
  // Two changes waiting for each other, such as swapping two names. PostgreSQL stops one.
  if (code === "40P01") return new Refused("changed");
  // Waited longer than `lock_timeout`, for a row or for a whole estate or company.
  if (code === "55P03") return new Refused("busy");
  // Stopped half way, so nothing was saved.
  if (code === "57014") {
    logIfTooSlow(error);
    return new Refused("busy");
  }
  const constraint = constraintOf(error) ?? "";
  return constraint in byConstraint
    ? new Refused(byConstraint[constraint as keyof typeof byConstraint])
    : error;
}
