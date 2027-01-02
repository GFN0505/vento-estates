import { describe, expect, test } from "vitest";
import { createLoader } from "../src/loader.ts";

/** A loader whose answers come when the test says so. */
function controlled() {
  const waiting: { answer: (value: string) => void; fail: (reason: Error) => void }[] = [];
  const loader = createLoader(
    () => new Promise<string>((answer, fail) => void waiting.push({ answer, fail })),
  );
  return { loader, waiting };
}

describe("loading", () => {
  test("keeps what was there when the next load fails", async () => {
    const { loader, waiting } = controlled();
    const first = loader.reload();
    expect(loader.get().isLoading).toBe(true);
    waiting[0]?.answer("first");
    await expect(first).resolves.toBe(true);
    const { loadedAt } = loader.get();
    expect(loadedAt).toBeInstanceOf(Date);

    const second = loader.reload();
    const problem = new Error("Lost");
    waiting[1]?.fail(problem);
    await expect(second).resolves.toBe(false);
    expect(loader.get()).toEqual({ data: "first", loadedAt, error: problem, isLoading: false });
  });

  test("ignores an older answer that comes last", async () => {
    const { loader, waiting } = controlled();
    const older = loader.reload();
    const newer = loader.reload();
    waiting[1]?.answer("new");
    await newer;
    waiting[0]?.answer("old");
    await expect(older).resolves.toBe(true);
    expect(loader.get().data).toBe("new");
  });

  test("an older failure that comes last says nothing", async () => {
    const { loader, waiting } = controlled();
    const older = loader.reload();
    const newer = loader.reload();
    waiting[1]?.answer("new");
    await newer;
    waiting[0]?.fail(new Error("Lost"));
    await expect(older).resolves.toBe(true);
    expect(loader.get()).toMatchObject({ data: "new", error: undefined, isLoading: false });
  });

  test("an older load waits for the newer one, and takes its result", async () => {
    const { loader, waiting } = controlled();
    const older = loader.reload();
    const newer = loader.reload();
    waiting[0]?.answer("old");
    waiting[1]?.fail(new Error("Lost"));
    await expect(Promise.all([older, newer])).resolves.toEqual([false, false]);
    expect(loader.get().data).toBeUndefined();
  });

  test("the answer to a change beats a load that started before it", async () => {
    const { loader, waiting } = controlled();
    const load = loader.reload();
    loader.replace("changed");
    waiting[0]?.answer("before the change");
    await expect(load).resolves.toBe(true);
    expect(loader.get()).toMatchObject({ data: "changed", isLoading: false });
  });
});
