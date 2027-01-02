import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiFailure, checkAddress, codeOf, createApi, messageOf } from "../src/request.ts";

const address = "https://api.example.test";
const fetched = vi.fn<typeof fetch>();
beforeEach(() => void vi.stubGlobal("fetch", fetched));
afterEach(() => {
  fetched.mockReset();
  vi.useRealTimers();
});

const online = { address, isOnline: async () => true };
const offline = { address, isOnline: async () => false };
const json = (status: number, body: unknown) => Response.json(body, { status });
const refusal = (code: string) => ({ error: { code, message: `About ${code}`, requestId: "r" } });
const failureOf = async (request: Promise<unknown>) => {
  const error = await request.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiFailure);
  return error as ApiFailure;
};

describe("a request", () => {
  test("sends the token, the estate and the body", async () => {
    fetched.mockResolvedValue(json(200, { ok: true }));
    const api = createApi(online, { token: "made-up-token", onSignedOut: () => {} });

    await expect(api.post("/thing", { a: 1 }, "estate-1")).resolves.toEqual({ ok: true });

    const [url, sent] = fetched.mock.calls[0] ?? [];
    expect(url).toBe(`${address}/thing`);
    expect(sent).toMatchObject({ method: "POST", credentials: "omit", body: '{"a":1}' });
    expect(sent?.headers).toEqual({
      authorization: "Bearer made-up-token",
      "content-type": "application/json",
      "x-estate-id": "estate-1",
    });
  });

  test("without a session has no token", async () => {
    fetched.mockResolvedValue(json(200, {}));
    await createApi(online).get("/thing");
    expect(fetched.mock.calls[0]?.[1]?.headers).toEqual({});
  });

  test("with no content answers nothing", async () => {
    fetched.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(createApi(online).post("/thing")).resolves.toBeUndefined();
  });

  test("is never sent without internet", async () => {
    const error = await failureOf(createApi(offline).post("/thing", {}));
    expect(error.problem.code).toBe("offline");
    expect(error.message).toContain("nothing was saved");
    expect(fetched).not.toHaveBeenCalled();
  });

  test.each([
    ["the connection drops", () => Promise.reject(new TypeError("Network request failed"))],
    ["the answer is cut short", async () => new Response('{"home":', { status: 201 })],
    [
      "something in between answers",
      async () => new Response("<h1>Bad gateway</h1>", { status: 502 }),
    ],
    ["the answer isn't ours", async () => json(503, { oops: true })],
  ])("has no clear answer when %s", async (_, answer) => {
    fetched.mockImplementation(answer);
    const error = await failureOf(createApi(online).post("/thing", {}));
    expect(error.problem.code).toBe("unreachable");
    expect(error.message).toContain("can't tell if this was saved");
  });

  test("gives up after 20 seconds", async () => {
    vi.useFakeTimers();
    fetched.mockImplementation(
      (_, sent) =>
        new Promise((_, reject) => {
          sent?.signal?.addEventListener("abort", () => reject(new Error("Aborted")));
        }),
    );
    const failure = failureOf(createApi(online).get("/slow"));
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await failure).problem.code).toBe("unreachable");
  });

  test("keeps the server's own words", async () => {
    fetched.mockResolvedValue(json(429, refusal("too_many_tries")));
    const error = await failureOf(createApi(online).post("/thing", {}));
    expect(codeOf(error)).toBe("too_many_tries");
    expect(messageOf(error)).toBe("About too_many_tries");
  });

  test("says when the session has ended, and only then", async () => {
    const onSignedOut = vi.fn();
    const api = createApi(online, { token: "made-up-token", onSignedOut });
    fetched.mockResolvedValueOnce(json(404, refusal("no_home_access")));
    await failureOf(api.get("/thing"));
    expect(onSignedOut).not.toHaveBeenCalled();
    fetched.mockResolvedValueOnce(json(401, refusal("signed_out")));
    await failureOf(api.get("/thing"));
    expect(onSignedOut).toHaveBeenCalledOnce();
  });

  test("never shows a programming error to people", () => {
    expect(messageOf(new TypeError("x is undefined"))).toBe("Something went wrong. Try again.");
  });
});

describe("the API's address", () => {
  test.each(["https://api.example.test", "https://api.example.test:8443"])(
    "%s is right in a release",
    (right) => expect(checkAddress(right, false)).toBe(right),
  );

  test.each([
    undefined,
    "",
    "http://api.example.test",
    "http://10.0.2.2:8797",
    "HTTP://api.example.test",
    "ftp://api.example.test",
    "https://",
    "https://api.example.test/",
    "https://api.example.test/v1",
    "https://name@api.example.test",
    " https://api.example.test",
    "https://api.example.test\nhttp://other.example.test",
  ])("%j is refused in a release", (wrong) => {
    expect(() => checkAddress(wrong, false)).toThrow("EXPO_PUBLIC_API_URL");
  });

  test("may be http only in a development build", () => {
    expect(checkAddress("http://10.0.2.2:8797", true)).toBe("http://10.0.2.2:8797");
    expect(() => checkAddress(undefined, true)).toThrow("EXPO_PUBLIC_API_URL");
  });
});
