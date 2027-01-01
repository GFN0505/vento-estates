import { type ApiError, type ErrorCode, idParam } from "@vento-living/contracts";
import {
  householdLimits,
  NoCompanyAccess,
  NoEstateAccess,
  Refused,
  type RefusedCode,
  StaffNotAllowed,
  StaffSignedOut,
} from "@vento-living/db";
import { type Context, type Env, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { type RequestIdVariables, requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import type { z } from "zod";

// What the estate API and the staff server share.

type Status = 400 | 401 | 403 | 404 | 409 | 410 | 413 | 429 | 500 | 503;
/** Says no with a code for the site and a message for the person. */
export class Refusal extends Error {
  status: Status;
  code: ErrorCode;
  constructor(status: Status, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** What to say when a rule in the database package says no. */
const refusals: Record<RefusedCode, [status: Status, message: string]> = {
  changed: [409, "Someone else changed this first. Here is the latest."],
  busy: [503, "This is busy with other changes. Nothing was changed. Try again."],
  not_found: [404, "We couldn't find that."],
  duplicate_homes: [409, "Some of these homes are repeated or already here."],
  home_occupied: [409, "People still have this home. Move them out first."],
  owner_exists: [409, "This home already has an owner."],
  tenant_exists: [409, "This home already has a main tenant."],
  already_in_home: [409, "This person is already in this home."],
  person_exists: [409, "This phone number is saved under a different name."],
  date_passed: [409, "That day has passed. Choose today or later."],
  ends_with_main: [409, "They stop with the person they live under. Cancel that move-out instead."],
  move_out_pending: [409, "Cancel their move-out first."],
  only_owners_live_elsewhere: [400, "Only an owner can live somewhere else."],
  check_one_by_one: [409, "Check this home by itself."],
  own_home: [
    409,
    "You're linked to this home, so you can't check it. The estate owner contact can. If you shouldn't be linked, a manager can end your link, or move out the main person.",
  ],
  already_has_role: [409, "This person already has that role."],
  already_appointed: [409, "This company already manages this estate."],
  already_in_company: [409, "Someone in this company already uses this phone number."],
  already_has_access: [409, "This person can already open that estate."],
  no_home_access: [404, "You don't have access to this home."],
  not_allowed: [403, "You don't have permission to do that."],
  own_number: [409, "That is your own phone number."],
  household_full: [
    409,
    `Residents have added ${householdLimits.addedByResidents} people to this home, which is the most allowed. Remove someone first.`,
  ],
  too_many_tries: [
    429,
    `That is ${householdLimits.triesPerHour} tries in an hour. Please wait an hour, then try again.`,
  ],
  too_many_switches: [
    429,
    `That is ${householdLimits.switchesPerHour} changes in an hour. Please wait an hour, then try again.`,
  ],
  already_set_up: [409, "This is already set up, with different details."],
  not_yourself: [403, "You can't change your own access. Ask another admin."],
  link_not_valid: [410, "This link no longer works. Ask an admin for a new one."],
  wrong_passkey: [401, "That passkey didn't work. Please try again."],
};

export const notFound = () => new Refusal(404, "not_found", "We couldn't find that.");
const noEstateAccess = () =>
  new Refusal(404, "no_estate_access", "You don't have access to this estate.");
/** The same for a company that doesn't exist, so nobody learns which ids are real. */
const noCompanyAccess = () =>
  new Refusal(404, "no_company_access", "You don't have access to this company.");
/** The same for a wrong code and for a code that isn't for the company shown. */
export const companyNotFound = () =>
  new Refusal(404, "company_not_found", "No company has that code. Check it with the company.");
export const tooManyWrongCodes = () =>
  new Refusal(429, "too_many_tries", "Too many wrong codes. Please wait an hour.");
export const notAllowed = () =>
  new Refusal(403, "not_allowed", "You don't have permission to do that.");

/** For "either this or that" input, the message from the one the person was trying to send. */
function messageOf(issue: z.core.$ZodIssue | undefined): string {
  if (issue?.code !== "invalid_union") return issue?.message ?? "Check what you entered.";
  const meant = issue.errors.find((list) => !list.some((i) => i.code === "unrecognized_keys"));
  return meant ? messageOf(meant[0]) : "Check what you entered.";
}

export async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  // Other websites can send plain text without asking first, but not JSON.
  if (!/^application\/json\b/.test(c.req.header("content-type") ?? "")) {
    throw new Refusal(400, "invalid_input", "Send this as JSON.");
  }
  const body: unknown = await c.req.json().catch(() => undefined);
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  throw new Refusal(400, "invalid_input", messageOf(result.error.issues[0]));
}

export function readId(value: string | undefined): string {
  const result = idParam.safeParse(value);
  if (!result.success) throw notFound();
  return result.data;
}

export const signedOut = () => new Refusal(401, "signed_out", "Please sign in.");

/** Errors from the database package that stand for one of our answers. */
function asRefusal(error: Error): Error {
  if (error instanceof NoEstateAccess) return noEstateAccess();
  if (error instanceof NoCompanyAccess) return noCompanyAccess();
  if (error instanceof StaffSignedOut) return signedOut();
  if (error instanceof StaffNotAllowed) return notAllowed();
  return error;
}

/** Some refusals share a code, and differ only in the message. */
function codeFor(reason: RefusedCode): ErrorCode {
  if (reason === "only_owners_live_elsewhere") return "invalid_input";
  return reason === "too_many_switches" ? "too_many_tries" : reason;
}

const errorBody = (requestId: string, code: ErrorCode, message: string, details?: object) =>
  ({ error: { code, message, requestId, ...(details && { details }) } }) as ApiError;

/** An app with request ids, safe headers, and our answers for errors. */
export function startApp<E extends Env & { Variables: RequestIdVariables }>() {
  const app = new Hono<E>();
  app.use(requestId({ headerName: "" }));
  app.use(async (c, next) => {
    await next();
    c.header("x-request-id", c.var.requestId);
    c.header("cache-control", "no-store");
  });
  app.use(secureHeaders());
  app.notFound((c) =>
    c.json(errorBody(c.var.requestId, "not_found", "We couldn't find that."), 404),
  );
  app.onError((error, c) => {
    if (error instanceof Refused) {
      const reason: RefusedCode = error.code;
      const [status, message] = refusals[reason];
      const code = codeFor(reason);
      return c.json(errorBody(c.var.requestId, code, message, error.details), status);
    }
    const refusal = asRefusal(error);
    if (refusal instanceof Refusal) {
      return c.json(errorBody(c.var.requestId, refusal.code, refusal.message), refusal.status);
    }
    // Database errors can contain the values sent, so log only safe parts.
    const cause = (error.cause ?? error) as { code?: string };
    console.error(
      JSON.stringify({ requestId: c.var.requestId, error: error.name, code: cause.code }),
    );
    return c.json(
      errorBody(c.var.requestId, "server_error", "Something went wrong. Please try again."),
      500,
    );
  });
  return app;
}

/** Each app adds this after its checks on who is asking, so those answer first. */
export const sizeLimit = bodyLimit({
  maxSize: 64 * 1024,
  onError: () => {
    throw new Refusal(413, "too_large", "That is too large to send.");
  },
});
