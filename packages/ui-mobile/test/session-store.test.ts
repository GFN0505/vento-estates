import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createSession, type Saved } from "../src/session-store.ts";

const fetched = vi.fn<typeof fetch>();
beforeEach(() => void vi.stubGlobal("fetch", fetched));
afterEach(() => void fetched.mockReset());

/** Like the phone's secure storage, but slow enough for two changes to overlap. */
function phone(first: Record<string, string> = {}) {
  const values = new Map(Object.entries(first));
  const pause = () => new Promise((done) => setTimeout(done));
  const saved: Saved = {
    read: async (key) => values.get(key) ?? null,
    write: async (key, value) => {
      await pause();
      values.set(key, value);
    },
    remove: async (key) => {
      await pause();
      values.delete(key);
    },
  };
  return { values, saved };
}
const make = (saved: Saved) =>
  createSession({
    address: "https://api.example.test",
    isOnline: async () => true,
    saved,
    alsoClear: ["last-home"],
  });
const signedOut = () =>
  Response.json(
    { error: { code: "signed_out", message: "Please sign in.", requestId: "r" } },
    { status: 401 },
  );
function apiOf(session: ReturnType<typeof make>) {
  const state = session.get();
  if (state.status !== "signed_in") throw new Error(`The session is ${state.status}`);
  return state.api;
}

describe("the session", () => {
  test("starts signed out on a new phone", async () => {
    const session = make(phone().saved);
    expect(session.get().status).toBe("loading");
    await session.start();
    expect(session.get()).toEqual({ status: "signed_out", notice: undefined });
  });

  test("carries on with a saved token", async () => {
    const session = make(phone({ session: "made-up-token" }).saved);
    await session.start();
    expect(session.get().status).toBe("signed_in");
  });

  test("starts signed out if secure storage can't be read", async () => {
    const session = make({ ...phone().saved, read: () => Promise.reject(new Error("Locked")) });
    await session.start();
    expect(session.get().status).toBe("signed_out");
  });

  test("signing in saves the token, and nothing from the last person stays", async () => {
    const { saved, values } = phone({ "last-home": "someone else's" });
    const session = make(saved);
    await session.start();
    await session.signIn("made-up-token");
    expect(session.get().status).toBe("signed_in");
    expect(Object.fromEntries(values)).toEqual({ session: "made-up-token" });
  });

  test("signing out clears the phone and ends the session on the server", async () => {
    const { saved, values } = phone({ session: "made-up-token", "last-home": "a/b" });
    const session = make(saved);
    await session.start();
    fetched.mockResolvedValue(new Response(null, { status: 204 }));

    session.signOut();

    expect(session.get().status).toBe("signed_out");
    await vi.waitFor(() => expect(values.size).toBe(0));
    expect(fetched.mock.calls[0]?.[0]).toBe("https://api.example.test/auth/sign-out");
    expect(fetched.mock.calls[0]?.[1]?.headers).toEqual({ authorization: "Bearer made-up-token" });
  });

  test("signing out works when the server can't be reached", async () => {
    const { saved, values } = phone({ session: "made-up-token" });
    const session = make(saved);
    await session.start();
    fetched.mockRejectedValue(new TypeError("Network request failed"));
    session.signOut();
    expect(session.get()).toEqual({ status: "signed_out", notice: undefined });
    await vi.waitFor(() => expect(values.size).toBe(0));
  });

  test("a token that can't be deleted is emptied", async () => {
    const { saved, values } = phone({ session: "made-up-token" });
    const session = make({ ...saved, remove: () => Promise.reject(new Error("Stuck")) });
    await session.start();
    fetched.mockResolvedValue(new Response(null, { status: 204 }));
    session.signOut();
    await vi.waitFor(() => expect(values.get("session")).toBe(""));
    const next = make(saved);
    await next.start();
    expect(next.get().status).toBe("signed_out");
  });

  test("a session ended by the server clears the phone, and says only that", async () => {
    const { saved, values } = phone({ session: "made-up-token", "last-home": "a/b" });
    const session = make(saved);
    await session.start();
    fetched.mockResolvedValue(signedOut());
    await apiOf(session)
      .get("/me/homes")
      .catch(() => {});
    expect(session.get()).toEqual({
      status: "signed_out",
      notice: "You've been signed out. Sign in to carry on.",
    });
    await vi.waitFor(() => expect(values.size).toBe(0));
  });

  test("a late answer about an old session leaves the new one alone", async () => {
    const { saved, values } = phone({ session: "old-token" });
    const session = make(saved);
    await session.start();
    const old = apiOf(session);
    fetched.mockResolvedValue(new Response(null, { status: 204 }));
    session.signOut();
    // Before the old token has been deleted.
    await session.signIn("new-token");
    fetched.mockResolvedValue(signedOut());
    await old.get("/me/homes").catch(() => {});
    expect(session.get().status).toBe("signed_in");
    expect(Object.fromEntries(values)).toEqual({ session: "new-token" });
  });

  test("signing in before the phone has been read isn't undone by what it finds", async () => {
    const { saved } = phone();
    let found = (_: string | null) => {};
    const read = () => new Promise<string | null>((done) => (found = done));
    const session = make({ ...saved, read });
    const started = session.start();
    await session.signIn("new-token");
    found("old-token");
    await started;
    fetched.mockResolvedValue(Response.json({}));
    await apiOf(session).get("/me/homes");
    expect(fetched.mock.calls[0]?.[1]?.headers).toEqual({ authorization: "Bearer new-token" });
  });

  test("someone who signs in while the last token is being deleted keeps theirs", async () => {
    const { saved, values } = phone({ session: "old-token", "last-home": "a/b" });
    // The first one is much slower than the rest.
    let isFirst = true;
    const remove = async (key: string) => {
      const wait = isFirst ? 30 : 0;
      isFirst = false;
      await new Promise((done) => setTimeout(done, wait));
      await saved.remove(key);
    };
    const session = make({ ...saved, remove });
    await session.start();
    fetched.mockResolvedValue(new Response(null, { status: 204 }));
    session.signOut();
    await session.signIn("new-token");
    await new Promise((done) => setTimeout(done, 100));
    expect(Object.fromEntries(values)).toEqual({ session: "new-token" });
  });

  test("something that was still being saved at sign-out doesn't stay", async () => {
    const { saved, values } = phone({ session: "old-token" });
    const write = async (key: string, value: string) => {
      if (key === "last-home") await new Promise((done) => setTimeout(done, 30));
      await saved.write(key, value);
    };
    const session = make({ ...saved, write });
    await session.start();
    const state = session.get();
    if (state.status !== "signed_in") throw new Error("Nobody is signed in");
    fetched.mockResolvedValue(new Response(null, { status: 204 }));
    void state.saved.write("last-home", "a/b");
    session.signOut();
    // Late work of theirs doesn't count either.
    void state.saved.write("last-home", "a/c");
    await session.signIn("new-token");
    void state.saved.write("last-home", "a/d");
    void state.saved.remove("session");
    await new Promise((done) => setTimeout(done, 100));
    expect(Object.fromEntries(values)).toEqual({ session: "new-token" });
  });

  test("something that never finishes saving can't keep the token on the phone", async () => {
    const { saved, values } = phone({ session: "old-token" });
    const write = vi.fn(() => new Promise<void>(() => {}));
    const session = make({ ...saved, write });
    await session.start();
    const state = session.get();
    if (state.status !== "signed_in") throw new Error("Nobody is signed in");
    fetched.mockResolvedValue(new Response(null, { status: 204 }));
    void state.saved.write("last-home", "a/b");
    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    session.signOut();
    await vi.waitFor(() => expect(values.has("session")).toBe(false));
  });

  test("a second tap on Sign out sends nothing more", async () => {
    const { saved } = phone({ session: "made-up-token" });
    const session = make(saved);
    await session.start();
    fetched.mockResolvedValue(new Response(null, { status: 204 }));
    session.signOut();
    session.signOut();
    await vi.waitFor(() => expect(fetched).toHaveBeenCalled());
    expect(fetched).toHaveBeenCalledOnce();
  });
});
