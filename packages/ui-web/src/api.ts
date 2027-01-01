import type { ApiError } from "@vento-estates/contracts";

export type Problem =
  | ApiError["error"]
  /** Never sent. */
  | { code: "offline"; message: string }
  /** Sent, but no clear answer came back, so a change may or may not have been saved. */
  | { code: "unreachable"; message: string }
  /** The browser's passkey prompt gave no answer, so nothing was sent. */
  | { code: "passkey_prompt"; message: string };

export class ApiFailure extends Error {
  problem: Problem;
  estateId: string | undefined;
  constructor(problem: Problem, estateId?: string) {
    super(problem.message);
    this.problem = problem;
    this.estateId = estateId;
  }
}

/** Long enough for a slow connection, short enough not to look stuck. */
const timeoutMs = 20_000;

async function call<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  estateId?: string,
  body?: unknown,
): Promise<T> {
  if (!navigator.onLine) {
    const message =
      method === "GET"
        ? "You have no internet. Connect, then try again."
        : "You have no internet, so nothing was saved. Connect, then try again.";
    throw new ApiFailure({ code: "offline", message }, estateId);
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
    throw unreachable(method, estateId);
  }
  if (status >= 200 && status < 300) return answer as T;
  const problem = (answer as Partial<ApiError> | null)?.error;
  throw problem ? new ApiFailure(problem, estateId) : unreachable(method, estateId);
}

function unreachable(method: string, estateId: string | undefined) {
  const message =
    method === "GET"
      ? "Check your internet, then try again."
      : "We lost the connection, so we can't tell if this was saved. Check before you try again.";
  return new ApiFailure({ code: "unreachable", message }, estateId);
}

export const api = {
  get: <T>(path: string, estateId?: string) => call<T>("GET", path, estateId),
  post: <T>(path: string, body?: unknown, estateId?: string) =>
    call<T>("POST", path, estateId, body),
  patch: <T>(path: string, body: unknown, estateId?: string) =>
    call<T>("PATCH", path, estateId, body),
  delete: (path: string, estateId?: string) => call<void>("DELETE", path, estateId),
};

/** What went wrong, or undefined when the person is being moved to another screen anyway. */
export function problemOf(error: unknown): Problem | undefined {
  if (!error) return undefined;
  if (!(error instanceof ApiFailure)) {
    return { code: "server_error", message: "Something went wrong. Try again.", requestId: "" };
  }
  const { code } = error.problem;
  return code === "signed_out" || code === "no_estate_access" ? undefined : error.problem;
}

export function messageOf(error: unknown): string | undefined {
  const problem = problemOf(error);
  return problem?.code === "changed"
    ? "Someone changed this first, so nothing was saved. You're now seeing the latest details. Check them, then try again."
    : problem?.message;
}
