import type { ApiError } from "@vento-estates/contracts";

export type Problem =
  | ApiError["error"]
  /** Never sent. */
  | { code: "offline"; message: string }
  /** Sent, but no clear answer came back, so a change may or may not have been saved. */
  | { code: "unreachable"; message: string }
  /** The browser's passkey prompt gave no answer, so nothing was sent. */
  | { code: "passkey_prompt"; message: string };

/** What a request is about: an estate by its id, or a company. Its data is cached under that id. */
export type Place = string | { companyId: string };
const estateOf = (place: Place | undefined) => (typeof place === "string" ? place : undefined);

export class ApiFailure extends Error {
  problem: Problem;
  place: Place | undefined;
  constructor(problem: Problem, place?: Place) {
    super(problem.message);
    this.problem = problem;
    this.place = place;
  }
}

/** The person was signed out or lost access, so they are being moved to another screen. */
export const isLeaving = (code: Problem["code"] | undefined) =>
  code === "signed_out" || code === "no_estate_access" || code === "no_company_access";

/** Long enough for a slow connection, short enough not to look stuck. */
const timeoutMs = 20_000;

async function call<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  place?: Place,
  body?: unknown,
): Promise<T> {
  const estateId = estateOf(place);
  if (!navigator.onLine) {
    const message =
      method === "GET"
        ? "You have no internet. Connect, then try again."
        : "You have no internet, so nothing was saved. Connect, then try again.";
    throw new ApiFailure({ code: "offline", message }, place);
  }
  let status: number;
  let answer: unknown;
  try {
    const response = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(estateId === undefined ? {} : { "x-estate-id": estateId }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    status = response.status;
    if (status === 204) return undefined as T;
    answer = await response.json();
  } catch {
    throw unreachable(method, place);
  }
  if (status >= 200 && status < 300) return answer as T;
  const problem = (answer as Partial<ApiError> | null)?.error;
  throw problem ? new ApiFailure(problem, place) : unreachable(method, place);
}

function unreachable(method: string, place: Place | undefined) {
  const message =
    method === "GET"
      ? "Check your internet, then try again."
      : "We lost the connection, so we can't tell if this was saved. Check before you try again.";
  return new ApiFailure({ code: "unreachable", message }, place);
}

export const api = {
  get: <T>(path: string, place?: Place) => call<T>("GET", path, place),
  post: <T>(path: string, body?: unknown, place?: Place) => call<T>("POST", path, place, body),
  patch: <T>(path: string, body: unknown, place?: Place) => call<T>("PATCH", path, place, body),
  delete: (path: string, place?: Place) => call<void>("DELETE", path, place),
};

/** What went wrong, or undefined when the person is being moved to another screen anyway. */
export function problemOf(error: unknown): Problem | undefined {
  if (!error) return undefined;
  if (!(error instanceof ApiFailure)) {
    return { code: "server_error", message: "Something went wrong. Try again.", requestId: "" };
  }
  const { code } = error.problem;
  return isLeaving(code) ? undefined : error.problem;
}

export function messageOf(error: unknown): string | undefined {
  const problem = problemOf(error);
  return problem?.code === "changed"
    ? "Someone changed this first, so nothing was saved. You're now seeing the latest details. Check them, then try again."
    : problem?.message;
}
