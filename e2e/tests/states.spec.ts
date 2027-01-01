import type { HistoryEntry, HomeAnswer, HomeList } from "@vento-living/contracts";
import type { LagosDate } from "@vento-living/domain";
import {
  codeFor,
  expect,
  expectNoSidewaysScroll,
  open,
  signIn,
  test,
  testPhone,
} from "../helpers.ts";

test("a wrong code is refused and the number is kept", async ({ page, estate }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Phone number").fill("0803");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("alert")).toContainText("Enter a full phone number");
  await page.getByLabel("Phone number").fill(estate.manager.phone);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("6-digit code").fill("12");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("Enter the 6 digits");
  const right = await codeFor(estate.manager.phone);
  await page.getByLabel("6-digit code").fill(right === "000000" ? "000001" : "000000");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("That code is wrong or has expired.");
  await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  await page.getByRole("button", { name: "Use another number" }).click();
  await expect(page.getByLabel("Phone number")).toHaveValue(estate.manager.phone);
});

test("offline keeps the typing and sends nothing, even after reconnecting", async ({
  page,
  context,
  estate,
}) => {
  await open(page, estate.manager.phone, estate, "/homes/add");
  const list = page.getByLabel("Home names");
  await list.fill("Flat 1");
  let changes = 0;
  page.on("request", (request) => {
    if (request.method() !== "GET") changes++;
  });

  await context.setOffline(true);
  await expect(page.getByText(/^No internet\. You can keep typing/)).toBeVisible();
  await list.fill("Flat 1\nFlat 2");
  await page.getByRole("button", { name: "Add 2 homes" }).click();
  await expect(page.getByRole("alert")).toContainText("nothing was saved");

  const reloaded = page.waitForResponse((response) => response.url().endsWith("/api/estate"));
  await context.setOffline(false);
  await reloaded;
  await expect(page.getByText(/^No internet\. You can keep typing/)).toHaveCount(0);
  await expect(list).toHaveValue("Flat 1\nFlat 2");
  expect(changes).toBe(0);
  const { homes } = await estate.manager.send<HomeList>("GET", "/estate/homes");
  expect(homes).toHaveLength(0);

  await page.getByRole("button", { name: "Add 2 homes" }).click();
  await expect(page.getByText("2 homes added.")).toBeVisible();
});

test("a lost answer is never called saved or unsaved", async ({ page, estate }) => {
  await open(page, estate.manager.phone, estate, "/homes/add");
  await page.getByLabel("Home names").fill("Flat 1");
  await page.route("**/api/estate/homes", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await page.getByRole("button", { name: "Add 1 home" }).click();
  await expect(page.getByRole("alert")).toContainText("we can't tell if this was saved");
  await page.unroute("**/api/estate/homes");
  await page.getByRole("button", { name: "Add 1 home" }).click();
  await expect(page.getByRole("alert")).toContainText("Already in the estate");
});

test("shows loading, an error with Try again, and the empty state", async ({ page, estate }) => {
  await signIn(page, estate.manager.phone);
  let answer: "wait" | "fail" | "real" = "wait";
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/estate/homes", async (route) => {
    if (answer === "wait") await released;
    return answer === "real" ? route.fallback() : route.fulfill({ status: 502, body: "" });
  });
  await page.goto(`/e/${estate.id}/homes`);
  await expect(page.getByText("Loading…")).toBeVisible();
  answer = "fail";
  release();
  await expect(page.getByText("We couldn't load this")).toBeVisible();
  answer = "real";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No homes yet")).toBeVisible();
});

test("older changes take focus to the first of them, even when there are more", async ({
  page,
  estate,
}) => {
  await signIn(page, estate.manager.phone);
  await page.route("**/api/estate/audit*", (route) => {
    const from = Number(new URL(route.request().url()).searchParams.get("before") ?? 0);
    const entries = Array.from({ length: 10 }, (_, index) => ({
      id: `entry-${from + index}`,
      createdAt: "2027-01-04T09:00:00.000Z",
      action: "home.archived",
      actorName: "Mary Manager",
      homeLabel: `Flat ${from + index}`,
      details: {},
    })) as unknown as HistoryEntry[];
    return route.fulfill({ json: { entries, next: from < 20 ? String(from + 10) : null } });
  });
  await page.goto(`/e/${estate.id}/history`);
  for (const first of ["Archived Flat 10", "Archived Flat 20"]) {
    await page.getByRole("button", { name: "Show older changes" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: first })).toBeFocused();
  }
});

test("History says access ended only when it stopped at once", async ({ page, estate }) => {
  await signIn(page, estate.manager.phone);
  const ended = (id: string, details: HistoryEntry["details"]): HistoryEntry => ({
    id,
    createdAt: "2027-01-04T09:00:00.000Z",
    action: "occupancy.ended",
    actorId: "mary",
    actorName: "Mary Manager",
    personName: "Bola Brother",
    homeLabel: "Flat 2",
    companyName: null,
    previousCompanyName: null,
    details,
  });
  const today = "2027-01-04" as LagosDate;
  const later = "2027-01-20" as LagosDate;
  const entries = [
    ended("now", { kind: "household", lastDay: today, now: true, household: 0 }),
    ended("now-main", { kind: "tenant", lastDay: today, now: true, household: 2 }),
    ended("today", { kind: "household", lastDay: today, household: 0 }),
    ended("later", { kind: "tenant", lastDay: later, household: 1 }),
    // From before `now` was recorded, when we can't tell. Nothing may say it ended at once.
    ended("old", { kind: "owner", lastDay: today, household: 0 }),
  ];
  await page.route("**/api/estate/audit*", (route) =>
    route.fulfill({ json: { entries, next: null } }),
  );
  await page.goto(`/e/${estate.id}/history`);
  const who = " Mary Manager, 4 Jan 2027 at 10:00";
  await expect(
    page.getByRole("list", { name: "Changes, newest first" }).getByRole("listitem"),
  ).toHaveText([
    `Ended Bola Brother's access to Flat 2${who}`,
    `Ended Bola Brother's access to Flat 2, with 2 household members${who}`,
    `Set Bola Brother's last day at Flat 2 to 4 Jan 2027${who}`,
    `Set Bola Brother's last day at Flat 2 to 20 Jan 2027, with 1 household member${who}`,
    `Set Bola Brother's last day at Flat 2 to 4 Jan 2027${who}`,
  ]);
});

test("a session ended elsewhere leads to Sign in", async ({ page, estate }) => {
  await open(page, estate.manager.phone, estate);
  await expect(page.getByText("Start with your homes")).toBeVisible();
  await estate.manager.send("POST", "/auth/sign-out-everywhere", {});
  await page.getByRole("link", { name: "Homes", exact: true }).click();
  await expect(page.getByText("You've been signed out.")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("an estate that isn't theirs leads back to Choose estate", async ({ page, estate }) => {
  await signIn(page, estate.manager.phone);
  await page.goto("/e/019a0000-0000-7000-8000-000000000000/homes");
  await expect(page.getByText("You can't open that estate any more.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Palm Court/ })).toBeVisible();
});

test("no screen scrolls sideways at 360px, even with long names", async ({ page, estate }) => {
  const { manager, contact } = estate;
  const long = "Oluwaseun-Adebayo".repeat(5);
  const { id, version } = await manager.addHome("BlockA".repeat(10));
  const { home } = await manager.send<HomeAnswer>("POST", `/estate/homes/${id}/occupancies`, {
    version,
    kind: "tenant",
    person: { fullName: long, phone: testPhone() },
  });
  await contact.giveRole("committee", long.toLowerCase(), testPhone());
  await page.goto("/sign-in");
  await expectNoSidewaysScroll(page);
  await signIn(page, manager.phone);
  await expectNoSidewaysScroll(page);
  const screens: [path: string, heading: string | RegExp][] = [
    ["", "Palm Court"],
    ["/homes", "Homes"],
    ["/homes/add", "Add homes"],
    [`/homes/${id}`, /^BlockA/],
    [`/homes/${id}/add-person`, "Add person"],
    [`/homes/${id}/move-out/${home.current[0]?.id}`, /^Move out Olu/],
    ["/people", "People and roles"],
    ["/people/add-role", "Add role"],
    ["/history", "History"],
  ];
  for (const [path, heading] of screens) {
    await page.goto(`/e/${estate.id}${path}`);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText("Loading…")).toHaveCount(0);
    await expectNoSidewaysScroll(page);
  }
});

test("an unknown address inside an estate keeps one header and one page", async ({
  page,
  estate,
}) => {
  await open(page, estate.manager.phone, estate, "/nowhere");
  await expect(page.getByRole("heading", { name: "We couldn't find that page" })).toBeVisible();
  await expect(page.getByRole("banner")).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(1);
});

test("opens in light mode, and keeps a choice of dark or the device's own", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/sign-in");
  const card = page.getByRole("main");
  const light = "rgb(255, 255, 255)";
  const dark = "rgb(20, 24, 51)";
  await expect(page.getByText("Vento Living", { exact: true })).toBeVisible();
  await expect(page).toHaveTitle("Sign in · Vento Living");
  await expect(card).toHaveCSS("background-color", light);

  // Tall enough to tap. Safari's own lists are not.
  const list = await page.getByLabel("Appearance").boundingBox();
  expect(list?.height).toBeGreaterThanOrEqual(44);
  await page.getByLabel("Appearance").selectOption("Dark");
  await expect(card).toHaveCSS("background-color", dark);
  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  await expect(card).toHaveCSS("background-color", dark);

  await page.getByLabel("Appearance").selectOption("Follow my device");
  await expect(card).toHaveCSS("background-color", light);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(card).toHaveCSS("background-color", dark);
});
