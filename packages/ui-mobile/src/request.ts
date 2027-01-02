import type { ApiError } from "@vento-living/contracts";

export type Problem =
  | ApiError["error"]
  /** Never sent. */
  | { code: "offline"; message: string }
  /** Sent, but no clear answer came back, so a change may or may not have been saved. */
  | { code: "unreachable"; message: string };

export class ApiFailure extends Error {
  problem: Problem;
  constructor(problem: Problem) {
    super(problem.message);
    this.problem = problem;
  }
}

export const codeOf = (error: unknown): Problem["code"] | undefined =>
  error instanceof ApiFailure ? error.problem.code : undefined;

export const messageOf = (error: unknown): string =>
  error instanceof ApiFailure ? error.message : "Something went wrong. Try again.";

/** Long enough for a slow connection, short enough not to look stuck. */
const timeoutMs = 20_000;

/**
 * Where the API is. Only a development build may use anything but https, because the address also
 * gets the session token.
 */
export function checkAddress(address: string | undefined, isDevelopment: boolean): string {
  const right = isDevelopment ? /^https?:\/\/[^/?#@\s]+$/ : /^https:\/\/[^/?#@\s]+$/;
  if (address && right.test(address)) return address;
  throw new Error(
    `EXPO_PUBLIC_API_URL must be ${isDevelopment ? "http:// or https://" : "https://"} and a host, with nothing after it.`,
  );
}

export type Connection = {
  address: string;
  isOnline: () => Promise<boolean>;
};
type Session = { token: string; onSignedOut: () => void };

export function createApi({ address, isOnline }: Connection, session?: Session) {
  async function call<T>(
    method: "GET" | "POST" | "PATCH",
    path: string,
    estateId?: string,
    body?: unknown,
  ): Promise<T> {
    if (!(await isOnline())) {
      const message =
        method === "GET"
          ? "You have no internet. Connect, then try again."
          : "You have no internet, so nothing was saved. Connect, then try again.";
      throw new ApiFailure({ code: "offline", message });
    }
    const stop = new AbortController();
    // Lasts until the whole answer is here, not only its first part.
    const timer = setTimeout(() => stop.abort(), timeoutMs);
    let status: number;
    let answer: unknown;
    try {
      const response = await fetch(`${address}${path}`, {
        method,
        credentials: "omit",
        signal: stop.signal,
        headers: {
          ...(session && { authorization: `Bearer ${session.token}` }),
          ...(body !== undefined && { "content-type": "application/json" }),
          ...(estateId !== undefined && { "x-estate-id": estateId }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      status = response.status;
      if (status === 204) return undefined as T;
      answer = await response.json();
    } catch {
      throw unreachable(method);
    } finally {
      clearTimeout(timer);
    }
    if (status >= 200 && status < 300) return answer as T;
    const problem = (answer as Partial<ApiError> | null)?.error;
    if (!problem) throw unreachable(method);
    if (problem.code === "signed_out") session?.onSignedOut();
    // The server's words are about a change.
    if (problem.code === "busy" && method === "GET") {
      throw new ApiFailure({ ...problem, message: "We're busy right now. Try again in a moment." });
    }
    throw new ApiFailure(problem);
  }
  return {
    get: <T>(path: string, estateId?: string) => call<T>("GET", path, estateId),
    post: <T>(path: string, body?: unknown, estateId?: string) =>
      call<T>("POST", path, estateId, body),
    patch: <T>(path: string, body: unknown, estateId?: string) =>
      call<T>("PATCH", path, estateId, body),
  };
}
export type Api = ReturnType<typeof createApi>;

function unreachable(method: string) {
  const message =
    method === "GET"
      ? "We couldn't connect. Check your internet, then try again."
      : "We lost the connection, so we can't tell if this was saved. Check before you try again.";
  return new ApiFailure({ code: "unreachable", message });
}
