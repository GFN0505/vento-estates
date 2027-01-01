import type { Page } from "@playwright/test";
import type {
  HistoryPage,
  HomeAnswer,
  HomesToCheck,
  HomeToCheck,
  MyHomeAnswer,
} from "@vento-living/contracts";
import { homeToCheck, mockReads, refuse } from "../company-mocks.ts";
import {
  type Actor,
  actAs,
  addCompany,
  expect,
  expectNoSidewaysScroll,
  loseAnswer,
  open,
  test,
  testPhone,
} from "../helpers.ts";

const checkUrl = "**/api/estate/homes-to-check/check";
const row = (page: Page, home: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("link", { name: `Open home ${home}` }) });
const tick = (page: Page, home: string) => page.getByRole("checkbox", { name: home, exact: true });
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).last().click();

/** A home that is checked alone asks first. */
async function checkAlone(page: Page, home: string) {
  await press(page, `Mark as checked ${home}`);
  const question = page.getByRole("dialog", { name: `Mark ${home} as checked?`, exact: true });
  await question.getByRole("button", { name: "Mark as checked", exact: true }).click();
}

/** A home whose people were added by Mary, who has stopped managing. */
const recent = (number: number): HomeToCheck => ({
  ...homeToCheck,
  homeId: `019b0000-0000-7000-8000-0000000${String(number).padStart(5, "0")}`,
  label: `House ${number}`,
  seen: `seen-${number}`,
  group: "recent",
  people: homeToCheck.people.map((person) => ({
    ...person,
    id: `person-${number}`,
    fullName: `Person ${number}`,
    reasons: ["nobody_stands_behind"],
  })),
});
const recents = (size: number) => Array.from({ length: size }, (_, index) => recent(index + 1));

/** The page with made-up homes. Change `data` to change the next answer. */
async function openMocked(page: Page, estateId: string, homes: HomeToCheck[]) {
  const data = await mockReads(page);
  data["/estate/homes-to-check"] = { total: homes.length, homes };
  await page.goto(`/e/${estateId}/homes-to-check`);
  await expect(page.getByRole("heading", { level: 1, name: "Homes to check" })).toBeVisible();
  return data;
}

async function moveIn(actor: Actor, label: string, fullName: string, phone = testPhone()) {
  const { id, version } = await actor.addHome(label);
  await actor.send<HomeAnswer>("POST", `/estate/homes/${id}/occupancies`, {
    version,
    kind: "tenant",
    person: { fullName, phone },
  });
  return id;
}

test.describe("with made-up homes", () => {
  test.beforeEach(({ page, estate }) => open(page, estate.contact.phone, estate));

  test("says why each home is here, and never where anyone works", async ({ page, estate }) => {
    const themselves: HomeToCheck = {
      ...recent(2),
      group: "one_by_one",
      people: [
        {
          ...(recent(2).people[0] as HomeToCheck["people"][number]),
          reasons: ["had_role", "added_themselves"],
          standsBehind: {
            did: "added",
            name: "Person 2",
            at: "2027-01-04T09:00:00.000Z",
            companyThen: null,
          },
        },
        {
          id: "household",
          fullName: "Little One",
          kind: "household",
          livesHere: true,
          underId: "person-2",
          lastDay: "2027-02-01" as NonNullable<HomeToCheck["people"][number]["lastDay"]>,
          reasons: ["nobody_stands_behind"],
          addedByResident: false,
          standsBehind: null,
        },
      ],
    };
    await openMocked(page, estate.id, [homeToCheck, themselves, recent(3)]);
    await expect(page.getByText("3 homes to check")).toBeVisible();
    const femi = row(page, "Flat 9");
    await expect(femi).toContainText("Was a manager here before");
    await expect(femi).toContainText(
      "Added by Mary Manager while Cedar Homes managed the estate, 4 Jan 2027",
    );
    await expect(femi).not.toContainText("manager for");
    await expect(row(page, "House 2")).toContainText("Had a role here before");
    await expect(row(page, "House 2")).toContainText("Added themselves");
    await expect(row(page, "House 2")).not.toContainText("Added by");
    await expect(row(page, "House 2")).toContainText("Household of Person 2");
    await expect(row(page, "House 2")).toContainText("Last day 1 Feb 2027");
    await expect(row(page, "House 2")).toContainText("We don't know who added them");

    // Only the last group can be ticked, and everything is tall enough to tap.
    await expect(page.getByRole("checkbox")).toHaveCount(1);
    await expect(row(page, "House 3").getByRole("button")).toHaveCount(0);
    const label = page.locator("label").filter({ hasText: "House 3" });
    for (const control of [label, femi.getByRole("button"), femi.getByRole("link")]) {
      expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    await expectNoSidewaysScroll(page);
  });

  test("after a refusal, ticks stay only on homes that are the same", async ({ page, estate }) => {
    const data = await openMocked(page, estate.id, recents(4));
    for (const home of ["House 1", "House 2", "House 3"]) await tick(page, home).check();
    const sent: unknown[] = [];
    await page.route(checkUrl, (route) => {
      sent.push(route.request().postDataJSON());
      // House 2 changed, and someone else checked House 3.
      const homes = [recent(1), { ...recent(2), seen: "new" }, recent(4)];
      data["/estate/homes-to-check"] = { total: 3, homes };
      return refuse(route, 409, "changed", "This has changed.");
    });
    await press(page, "Mark 3 homes as checked");
    await expect(page.getByRole("alert")).toContainText("nothing was saved");
    await expect(tick(page, "House 1")).toBeChecked();
    await expect(tick(page, "House 2")).not.toBeChecked();
    await expect(row(page, "House 2")).toContainText("Changed, look again");
    await expect(row(page, "House 3")).toHaveCount(0);
    await expect(tick(page, "House 4")).not.toBeChecked();
    await expect(row(page, "House 4")).not.toContainText("Changed");
    expect(sent).toEqual([{ homes: recents(3).map(({ homeId, seen }) => ({ homeId, seen })) }]);
    // Ticked again, it is sent as it looks now.
    await tick(page, "House 2").check();
    await press(page, "Mark 2 homes as checked");
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toMatchObject({ homes: [{ seen: "seen-1" }, { seen: "new" }] });
  });

  test("without internet ticks stay and nothing is sent later", async ({
    page,
    context,
    estate,
  }) => {
    await openMocked(page, estate.id, [homeToCheck, ...recents(2)]);
    let sent = 0;
    await page.route(checkUrl, (route) => {
      sent++;
      return route.fulfill({ status: 204 });
    });
    await tick(page, "House 1").check();
    await context.setOffline(true);
    await expect(page.getByText(/^No internet\./)).toBeVisible();
    await press(page, "Mark 1 home as checked");
    await expect(page.getByRole("alert")).toContainText("You have no internet");
    await checkAlone(page, "Flat 9");
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("You have no internet");
    await press(page, "Go back");
    await expect(page.getByText("You're offline. Ticks stay,")).toBeInViewport();
    const reloaded = page.waitForResponse((answer) => answer.url().includes("/homes-to-check?"));
    await context.setOffline(false);
    await reloaded;
    await expect(tick(page, "House 1")).toBeChecked();
    await expect(row(page, "Flat 9")).toBeVisible();
    expect(sent).toBe(0);
  });

  test("a double tap sends one check, and a failure keeps the ticks", async ({ page, estate }) => {
    await openMocked(page, estate.id, [homeToCheck, ...recents(2)]);
    await tick(page, "House 1").check();
    await tick(page, "House 2").check();
    for (const name of ["Mark 2 homes as checked", "Mark as checked"]) {
      if (name === "Mark as checked") await press(page, "Mark as checked Flat 9");
      const answer = Promise.withResolvers<void>();
      let sent = 0;
      await page.route(checkUrl, async (route) => {
        sent++;
        await answer.promise;
        return refuse(route, 500, "server_error", "Something went wrong.");
      });
      await page.getByRole("button", { name, exact: true }).last().dblclick();
      await expect(page.getByRole("button", { name: /^Saving…/ })).toBeVisible();
      answer.resolve();
      await expect(page.getByRole("alert").last()).toContainText("Something went wrong.");
      expect(sent).toBe(1);
      await expect(tick(page, "House 1")).toBeChecked();
      await expect(tick(page, "House 2")).toBeChecked();
      await page.unroute(checkUrl);
    }
  });

  test("ticks stay after opening a home and coming back", async ({ page, estate }) => {
    await openMocked(page, estate.id, recents(3));
    await tick(page, "House 2").check();
    await row(page, "House 3").getByRole("link").click();
    await expect(page).toHaveURL(/\/homes\/019b/);
    await page.goBack();
    await expect(tick(page, "House 2")).toBeChecked();
    await expect(tick(page, "House 3")).not.toBeChecked();
  });

  test("50 homes is the most at a time, and the bar stays in view", async ({ page, estate }) => {
    await openMocked(page, estate.id, recents(51));
    for (let number = 1; number <= 50; number++) await tick(page, `House ${number}`).check();
    const mark = page.getByRole("button", { name: "Mark 50 homes as checked" });
    await expect(page.getByText("50 is the most at a time.")).toBeVisible();
    await expect(tick(page, "House 51")).toBeDisabled();
    await tick(page, "House 1").uncheck();
    await expect(tick(page, "House 51")).toBeEnabled();
    await expect(mark).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Mark 49 homes as checked" })).toBeInViewport();
  });

  test("Show more asks for more, survives a failure and moves focus", async ({ page, estate }) => {
    await mockReads(page);
    const all = recents(250);
    let fails = false;
    await page.route("**/api/estate/homes-to-check?*", (route) => {
      const limit = Number(new URL(route.request().url()).searchParams.get("limit"));
      if (fails && limit > 100) return refuse(route, 500, "server_error", "Something went wrong.");
      return route.fulfill({ json: { total: 250, homes: all.slice(0, limit) } });
    });
    await page.goto(`/e/${estate.id}/homes-to-check`);
    await expect(page.getByText("250 homes to check")).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(100);
    await tick(page, "House 100").check();
    fails = true;
    await press(page, "Show more");
    await expect(page.getByRole("alert")).toHaveText("This list may be out of date. Try again");
    await expect(page.getByRole("checkbox")).toHaveCount(100);
    fails = false;
    await press(page, "Show more");
    await expect(page.getByRole("checkbox")).toHaveCount(200);
    // Even while there are more to show.
    await expect(row(page, "House 101")).toBeFocused();
    await press(page, "Show more");
    await expect(row(page, "House 201")).toBeFocused();
    await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
    await expect(tick(page, "House 100")).toBeChecked();
  });

  test("a home checked alone asks first, and keeps what it showed", async ({ page, estate }) => {
    const data = await openMocked(page, estate.id, [homeToCheck, recent(1)]);
    const sent: unknown[] = [];
    await page.route(checkUrl, (route) => {
      sent.push(route.request().postDataJSON());
      return refuse(route, 500, "server_error", "Something went wrong.");
    });
    const opener = page.getByRole("button", { name: "Mark as checked Flat 9" });
    const dialog = page.getByRole("dialog", { name: "Mark Flat 9 as checked?" });
    await opener.click();
    await expect(dialog.getByRole("button", { name: "Go back" })).toBeFocused();
    await expect(dialog).toContainText("these people really live here or own this home:");
    await expect(dialog.getByRole("listitem")).toHaveText(["Femi Former, main tenant"]);
    await expect(dialog).toContainText(
      "Nobody's access changes. History will show that you checked it.",
    );
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(sent).toEqual([]);

    // The list behind it changes. The question still shows and sends what it opened with.
    await opener.click();
    const people = homeToCheck.people.map((person) => ({ ...person, fullName: "Someone New" }));
    const now = { ...homeToCheck, seen: "new", people };
    data["/estate/homes-to-check"] = { total: 2, homes: [now, recent(1)] };
    await dialog.getByRole("button", { name: "Mark as checked" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Something went wrong.");
    await expect(page.getByText("Someone New")).toBeVisible();
    await expect(dialog.getByRole("listitem")).toHaveText(["Femi Former, main tenant"]);
    await dialog.getByRole("button", { name: "Mark as checked" }).click();
    await expect.poll(() => sent.length).toBe(2);
    const asOpened = { homes: [{ homeId: homeToCheck.homeId, seen: "seen-9" }] };
    expect(sent).toEqual([asOpened, asOpened]);
  });

  test("in a long list the result is in view, and focus goes to the next home", async ({
    page,
    estate,
  }) => {
    const homes = recents(40).map((home) => ({ ...home, group: "one_by_one" as const }));
    const data = await openMocked(page, estate.id, homes);
    await page.route(checkUrl, (route) => {
      const { homes: sent } = route.request().postDataJSON();
      const list = data["/estate/homes-to-check"];
      list.homes = list.homes.filter(({ homeId }) => homeId !== sent[0].homeId);
      list.total = list.homes.length;
      return route.fulfill({ status: 204 });
    });
    await expect(page.getByRole("status").last()).toBeAttached();
    await checkAlone(page, "House 20");
    const said = page.getByText("House 20 is checked. 39 homes left.");
    await expect(said).toBeInViewport();
    await expect(row(page, "House 21")).toBeFocused();
    await expect(row(page, "House 21")).toBeInViewport();
    expect(await page.evaluate("window.scrollY")).toBeGreaterThan(1000);
    // The last one has nothing after it, so the one before.
    await checkAlone(page, "House 40");
    await expect(page.getByText("House 40 is checked. 38 homes left.")).toBeInViewport();
    await expect(row(page, "House 39")).toBeFocused();
    await expect(said).toHaveCount(0);
  });

  test("after several, focus goes to the first home left after the first one", async ({
    page,
    estate,
  }) => {
    const data = await openMocked(page, estate.id, recents(42));
    await page.route(checkUrl, (route) => {
      const homes = recents(42).filter(({ label }) => !/^House (20|22|23)$/.test(label));
      data["/estate/homes-to-check"] = { total: 39, homes };
      return route.fulfill({ status: 204 });
    });
    for (const home of ["House 20", "House 22", "House 23"]) await tick(page, home).check();
    await press(page, "Mark 3 homes as checked");
    await expect(page.getByText("3 homes are checked. 39 left.")).toBeInViewport();
    await expect(row(page, "House 21")).toBeFocused();
    await expect(row(page, "House 21")).toBeInViewport();
    await tick(page, "House 24").check();
    await expect(page.getByText("3 homes are checked.")).toHaveCount(0);
  });

  test("a home someone else checked first is not called changed", async ({ page, estate }) => {
    const data = await openMocked(page, estate.id, [homeToCheck, recent(1)]);
    await page.route(checkUrl, (route) => {
      data["/estate/homes-to-check"] = { total: 1, homes: [recent(1)] };
      return refuse(route, 409, "changed", "This has changed.");
    });
    await checkAlone(page, "Flat 9");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveText(
      "Flat 9 isn't on the list any more, so your check wasn't saved. Someone else may have checked it first.",
    );
    await expect(row(page, "House 1")).toBeFocused();
  });

  test("a change is explained when the new list can't be loaded", async ({ page, estate }) => {
    await openMocked(page, estate.id, [homeToCheck, recent(1)]);
    await page.route(checkUrl, async (route) => {
      await page.route("**/api/estate/homes-to-check?*", (list) =>
        refuse(list, 500, "server_error", "Something went wrong."),
      );
      return refuse(route, 409, "changed", "This has changed.");
    });
    const words =
      "Something changed first, so nothing was saved. Load the latest list, then look again.";
    await tick(page, "House 1").check();
    await press(page, "Mark 1 home as checked");
    await expect(page.getByRole("alert")).toContainText(words);
    await expect(page.getByRole("alert")).toContainText("This list may be out of date.");
    await checkAlone(page, "Flat 9");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("alert")).toContainText(words);
  });

  for (const size of ["100%", "200%"]) {
    test(`the bar never hides what has focus, with text at ${size}`, async ({ page, estate }) => {
      await openMocked(page, estate.id, recents(51));
      for (let number = 1; number <= 50; number++) await tick(page, `House ${number}`).check();
      await page.route("**/api/estate/homes-to-check**", (route) => route.abort());
      await press(page, "Mark 50 homes as checked");
      await expect(page.getByRole("alert")).toContainText("This list may be out of date.");
      await page.addStyleTag({ content: `html { font-size: ${size} }` });
      await expect(page.getByRole("button", { name: /^Mark 50/ })).toBeInViewport({ ratio: 1 });
      await tick(page, "House 1").focus();
      const hidden: string[] = [];
      for (let stop = 0; stop < 99; stop++) {
        await page.keyboard.press("Tab");
        const isHidden = await page.evaluate(() => {
          const bar = document.querySelector(".bar");
          const focused = document.activeElement;
          if (!bar || !focused || bar.contains(focused)) return false;
          return focused.getBoundingClientRect().bottom > bar.getBoundingClientRect().top;
        });
        if (isHidden) hidden.push(String(stop));
      }
      expect(hidden).toEqual([]);
    });
  }

  test("with text twice the size, the whole question can be read and answered", async ({
    page,
    estate,
  }) => {
    const long = "Oluwaseun-Adebayo Chukwuemeka Ogunbanjo";
    await openMocked(page, estate.id, [{ ...homeToCheck, label: long }]);
    await page.addStyleTag({ content: "html { font-size: 200% }" });
    await press(page, `Mark as checked ${long}`);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Go back" })).toBeFocused();
    expect(await dialog.evaluate((element) => element.scrollTop)).toBe(0);
    // Nothing is left behind in a smaller scrolling box.
    const hidden = await dialog
      .locator(".dialog-body")
      .evaluate((body) => body.scrollHeight - body.clientHeight);
    expect(hidden).toBe(0);
    await dialog.getByRole("button", { name: "Go back" }).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole("button", { name: "Go back" })).toBeInViewport({ ratio: 1 });
  });

  test("the same line for everyone is said once", async ({ page, estate }) => {
    const [first] = homeToCheck.people;
    if (!first) throw new Error("The mock has no people");
    const second = { ...first, id: "second", fullName: "Ada Former", reasons: [] };
    const other = {
      ...second,
      standsBehind: first.standsBehind && { ...first.standsBehind, name: "Olu Other" },
    };
    await openMocked(page, estate.id, [
      { ...homeToCheck, people: [first, second] },
      { ...recent(1), people: [first, other] },
    ]);
    await expect(row(page, "Flat 9")).toContainText(
      "Everyone here was added by Mary Manager while Cedar Homes managed the estate, 4 Jan 2027.",
    );
    await expect(row(page, "Flat 9").getByText(/added by/i)).toHaveCount(1);
    await expect(row(page, "House 1")).not.toContainText("Everyone here");
    await expect(row(page, "House 1").getByText(/added by/i)).toHaveCount(1);
  });

  test("someone a resident added is never said to be unknown, or added by a manager", async ({
    page,
    estate,
  }) => {
    const [tenant] = recent(1).people;
    if (!tenant) throw new Error("The mock has no people");
    const bola: HomeToCheck["people"][number] = {
      ...tenant,
      id: "bola",
      fullName: "Bola Brother",
      kind: "household",
      underId: tenant.id,
      addedByResident: true,
      standsBehind: null,
    };
    const unknown = { ...tenant, standsBehind: null };
    const check = {
      did: "checked" as const,
      name: "Mary Manager",
      at: "2027-01-05T09:00:00.000Z",
      companyThen: null,
    };
    await openMocked(page, estate.id, [
      { ...recent(1), people: [tenant, bola] },
      { ...recent(2), people: [tenant, { ...bola, reasons: [] }] },
      { ...recent(3), people: [unknown, bola] },
      {
        ...recent(4),
        people: [
          { ...tenant, standsBehind: check },
          { ...bola, standsBehind: check },
        ],
      },
    ]);
    const person = (home: string, name: string) =>
      row(page, home)
        .getByRole("list", { name: `People at ${home}` })
        .getByRole("listitem")
        .filter({ has: page.getByText(name, { exact: true }) });
    for (const home of ["House 1", "House 2", "House 3", "House 4"]) {
      const member = person(home, "Bola Brother");
      await expect(member).toContainText("Household of Person 1");
      await expect(member.getByText("Added by the owner or tenant", { exact: true })).toBeVisible();
      await expect(member).not.toContainText(/we don't know|added themselves|mary/i);
      await expect(person(home, "Person 1")).not.toContainText("owner or tenant");
    }
    // Nothing is said about everyone when it isn't true of everyone.
    for (const home of ["House 1", "House 2", "House 3"]) {
      await expect(row(page, home)).not.toContainText(/everyone here|the people here/i);
    }
    await expect(person("House 1", "Person 1")).toContainText("Added by Mary Manager");
    await expect(person("House 3", "Person 1")).toContainText("We don't know who added them");
    await expect(row(page, "House 4")).toContainText(
      "Everyone here was last checked by Mary Manager, 5 Jan 2027.",
    );
    await expectNoSidewaysScroll(page);
  });

  test("many homes in the End role dialog leave its title and buttons in view", async ({
    page,
    estate,
  }) => {
    const data = await mockReads(page);
    const homes = recents(12).map(({ homeId, label }) => ({ id: homeId, label }));
    data["/estate/people"].people = [
      {
        id: "019b0000-0000-7000-8000-0000000000f3",
        fullName: "Gabriel Guard",
        phone: "+2348030000003",
        roles: [{ id: "019b0000-0000-7000-8000-0000000000f2", role: "guard" }],
        company: null,
        homes,
      },
    ];
    await page.setViewportSize({ width: 360, height: 667 });
    await page.goto(`/e/${estate.id}/people`);
    await press(page, "End role for Gabriel Guard");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("They also have 12 homes here.");
    await expect(dialog.getByRole("link")).toHaveText([
      "Open House 1",
      "Open House 2",
      "Open House 3",
    ]);
    await expect(dialog).toContainText("and 9 more");
    await expect(dialog.getByRole("heading")).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole("button", { name: "End role" })).toBeInViewport({ ratio: 1 });
  });

  test("ticked homes you turn out to be linked to are named", async ({ page, estate }) => {
    const data = await openMocked(page, estate.id, recents(3));
    for (const home of ["House 1", "House 2", "House 3"]) await tick(page, home).check();
    await page.route(checkUrl, (route) => {
      const homes = recents(3).map((home, index) => ({ ...home, mayCheck: index === 2 }));
      data["/estate/homes-to-check"] = { total: 3, homes };
      return refuse(route, 409, "own_home", "You're linked to this home.");
    });
    await press(page, "Mark 3 homes as checked");
    await expect(page.getByRole("alert")).toContainText(
      "Nothing was saved this time. You're linked to House 1 and House 2, so you can't check them.",
    );
    await expect(row(page, "House 1")).toContainText("You're linked to this home");
    await expect(row(page, "House 3")).not.toContainText("You're linked");
    await expect(page.getByRole("checkbox")).toHaveCount(1);
    await expect(tick(page, "House 3")).toBeChecked();
    await expect(page.getByRole("button", { name: "Mark 1 home as checked" })).toBeVisible();
  });

  test("a home you are linked to says who can check it", async ({ page, estate }) => {
    const own = { ...homeToCheck, mayCheck: false };
    await openMocked(page, estate.id, [own, { ...recent(1), mayCheck: false }]);
    for (const home of ["Flat 9", "House 1"]) {
      await expect(row(page, home)).toContainText(
        "You're linked to this home, so you can't check it. The estate owner contact can. If you shouldn't be linked, a manager can end your link, or move out the main person.",
      );
      await expect(row(page, home).getByRole("button")).toHaveCount(0);
    }
    await expect(page.getByRole("checkbox")).toHaveCount(0);
  });

  test("an empty list says what belongs there", async ({ page, estate }) => {
    await openMocked(page, estate.id, []);
    await expect(page.getByRole("heading", { name: "No homes to check" })).toBeVisible();
    await page.goto(`/e/${estate.id}/review-access`);
    await expect(page.getByRole("link", { name: /^Homes to check/ })).toContainText(
      "None right now",
    );
  });

  test("the contact is told who can move someone out", async ({ page, estate }) => {
    const data = await openMocked(page, estate.id, [homeToCheck]);
    await expect(page.getByText("ask a manager to move them out")).toBeVisible();
    data["/estate/people"] = { people: [] };
    await page.reload();
    await expect(page.getByText("this estate has no manager")).toBeVisible();
    await page.getByRole("link", { name: "See people and roles" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "People and roles" })).toBeVisible();
  });

  test("ending a role says when we couldn't check for a home", async ({ page, estate }) => {
    await mockReads(page);
    await page.route("**/api/estate/people", (route) =>
      refuse(route, 500, "server_error", "Something went wrong."),
    );
    await page.goto(`/e/${estate.id}/review-access`);
    await press(page, "End role for Gabriel Guard: Guard");
    await expect(page.getByRole("dialog")).toContainText(
      "We couldn't check if they also have a home here.",
    );
  });
});

test("replacing a company lists the homes it added, until each is checked", async ({
  page,
  platform,
  estate,
}) => {
  const { contact, manager } = estate;
  const acme = await addCompany(platform, "Acme Homes");
  const bright = await addCompany(platform, "Bright Estates");
  await acme.appointedBy(estate);
  const phone = testPhone();
  const femi = await acme.addPerson("Femi Former", { phone });
  await acme.choose(femi.id, estate.id);
  // A colleague who was never chosen for this estate.
  const colleaguePhone = testPhone();
  await acme.addPerson("Cola Colleague", { phone: colleaguePhone });
  const worker = await actAs(phone, estate.id);
  await moveIn(worker, "Flat 1", "Cola Colleague", colleaguePhone);
  await moveIn(worker, "Flat 2", "Ada Resident");
  await moveIn(manager, "Flat 9", "Femi Former", phone);
  await moveIn(manager, "Flat 10", "Bisi Resident");

  await open(page, contact.phone, estate);
  const overview = page.getByRole("link", { name: /^Homes to check/ });
  await expect(overview).toContainText("None right now");
  await bright.appointedBy(estate);
  await page.goto(`/e/${estate.id}/review-access`);
  const link = page.getByRole("link", { name: /^Homes to check/ });
  await expect(link).toContainText("3 homes need checking");
  await link.click();

  await expect(row(page, "Flat 9")).toContainText("Was a manager here before");
  await expect(row(page, "Flat 10")).toHaveCount(0);
  const colleague = row(page, "Flat 1");
  await expect(colleague).toContainText("Added by Femi Former while Acme Homes managed the estate");
  // The same words as for a real resident, so nothing gives the colleague away.
  const words = async (home: string, name: string) =>
    (await row(page, home).innerText()).replaceAll(home, "").replaceAll(name, "");
  expect(await words("Flat 1", "Cola Colleague")).toBe(await words("Flat 2", "Ada Resident"));

  await checkAlone(page, "Flat 9");
  await expect(page.getByRole("status")).toContainText(["", "Flat 9 is checked. 2 homes left."]);
  await expect(row(page, "Flat 9")).toHaveCount(0);
  await expect(row(page, "Flat 1")).toBeFocused();
  await tick(page, "Flat 1").check();
  await tick(page, "Flat 2").check();
  await press(page, "Mark 2 homes as checked");
  await expect(page.getByText("2 homes are checked. No homes left to check.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No homes to check" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await page.reload();
  await expect(page.getByRole("heading", { name: "No homes to check" })).toBeVisible();

  await page.getByRole("link", { name: "History" }).click();
  const history = page.getByRole("list", { name: "Changes, newest first" });
  for (const home of ["Flat 1", "Flat 2", "Flat 9"]) {
    await expect(history.getByText(`Checked the people at ${home}`, { exact: true })).toBeVisible();
  }
});

test("what a tenant does to their household reads well, by the estate's own names", async ({
  page,
  estate,
}) => {
  const { contact, manager } = estate;
  const guardPhone = testPhone();
  await manager.giveRole("guard", "Gabriel Guard", guardPhone);
  const tenantPhone = testPhone();
  const homeId = await moveIn(manager, "Flat 2", "Tola Tenant", tenantPhone);
  const tenant = await actAs(tenantPhone, estate.id);
  const household = `/estate/my-homes/${homeId}/household`;
  const add = (fullName: string, phone: string) =>
    tenant.send<MyHomeAnswer>("POST", household, { fullName, phone });
  await add("Gabby", guardPhone);
  const { home } = await add("Bola Brother", testPhone());
  const idOf = (name: string) => home.people.find((person) => person.name === name)?.id;
  for (const answersGate of [true, false]) {
    await tenant.send("PATCH", `${household}/${idOf("Gabby")}`, { answersGate });
  }
  await tenant.send("POST", `${household}/${idOf("Bola Brother")}/remove`);
  await contact.send("DELETE", `/estate/roles/${manager.roleId}`);

  await open(page, contact.phone, estate, "/homes-to-check");
  const flat = row(page, "Flat 2");
  await expect(flat).toContainText("Added by Mary Manager");
  await expect(flat.getByText("Added by the owner or tenant", { exact: true })).toHaveCount(1);
  await expect(flat).toContainText("Gabriel Guard");
  await expect(flat).toContainText("Household of Tola Tenant");
  await expect(flat).not.toContainText(/gabby|we don't know|added themselves|everyone here/i);

  await flat.getByRole("link", { name: "Open home Flat 2" }).click();
  const now = page.getByRole("list", { name: "People now" });
  await expect(now.getByRole("listitem").filter({ hasText: "Gabriel Guard" })).toContainText(
    "Household of Tola Tenant",
  );
  await expect(
    page
      .getByRole("list", { name: "Past people" })
      .getByRole("listitem")
      .filter({ hasText: "Bola Brother" }),
  ).toContainText("Household of Tola Tenant");
  await expect(page.getByRole("main")).not.toContainText("Gabby");

  const { entries } = await contact.send<HistoryPage>("GET", "/estate/audit");
  expect(JSON.stringify(entries)).not.toContain("Gabby");
  await page.getByRole("link", { name: "History" }).click();
  const byTola = page
    .getByRole("list", { name: "Changes, newest first" })
    .getByRole("listitem")
    .filter({ hasText: "Tola Tenant, " });
  await expect(byTola).toContainText([
    /^Ended Bola Brother's access to Flat 2 Tola Tenant, /,
    /^Stopped Gabriel Guard from answering gate requests at Flat 2 Tola Tenant, /,
    /^Allowed Gabriel Guard to answer gate requests at Flat 2 Tola Tenant, /,
    /^Added Bola Brother to Flat 2 as a household member Tola Tenant, /,
    /^Added Gabriel Guard to Flat 2 as a household member Tola Tenant, /,
  ]);
  await expect(byTola).toHaveCount(5);
  await expectNoSidewaysScroll(page);
});

test("a manager a tenant adds can't check that home, and is told why", async ({ page, estate }) => {
  const { contact, manager } = estate;
  const otherPhone = testPhone();
  const { roleId } = await contact.giveRole("manager", "Olu Other", otherPhone);
  const other = await actAs(otherPhone, estate.id);
  // A former guard, so the home is checked alone and asks first.
  const tenantPhone = testPhone();
  const guard = await manager.giveRole("guard", "Tola Tenant", tenantPhone);
  const homeId = await moveIn(other, "Flat 2", "Tola Tenant", tenantPhone);
  await contact.send("DELETE", `/estate/roles/${guard.roleId}`);
  await contact.send("DELETE", `/estate/roles/${roleId}`);

  await open(page, manager.phone, estate, "/homes-to-check");
  await press(page, "Mark as checked Flat 2");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Tola Tenant, main tenant");
  // The tenant adds her while the question is open.
  const tenant = await actAs(tenantPhone, estate.id);
  await tenant.send("POST", `/estate/my-homes/${homeId}/household`, {
    fullName: "Aunty M",
    phone: manager.phone,
  });
  await dialog.getByRole("button", { name: "Mark as checked", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "You're linked to Flat 2, so you can't check it. The estate owner contact can. If you shouldn't be linked, a manager can end your link, or move out the main person.",
  );
  await expect(dialog.getByRole("alert")).toBeInViewport();
  await dialog.getByRole("button", { name: "Go back" }).click();
  const flat = row(page, "Flat 2");
  await expect(flat).toContainText("You're linked to this home, so you can't check it.");
  await expect(flat).toContainText("Mary Manager");
  await expect(flat.getByText("Added by the owner or tenant", { exact: true })).toHaveCount(1);
  await expect(flat).not.toContainText(/aunty|your home/i);
  await expect(flat.getByRole("button")).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Phone number")).toBeVisible();

  await open(page, contact.phone, estate, "/homes-to-check");
  await checkAlone(page, "Flat 2");
  await expect(page.getByText("Flat 2 is checked. No homes left to check.")).toBeVisible();
});

test("ending a role names their home, which is then listed", async ({ page, estate }) => {
  const { contact, manager } = estate;
  const phone = testPhone();
  await manager.giveRole("guard", "Gabriel Guard", phone);
  await moveIn(manager, "House 4", "Gabriel Guard", phone);
  await open(page, contact.phone, estate, "/review-access");
  const dialog = page.getByRole("dialog");
  await press(page, "End role for Gabriel Guard: Guard");
  await expect(dialog).toContainText(
    "They also have a home: House 4. They keep their access as a resident until someone ends it.",
  );
  await dialog.getByRole("link", { name: "Open House 4" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "House 4" })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.goBack();
  await press(page, "End role for Gabriel Guard: Guard");
  await press(page, "End role");
  await expect(page.getByText("Gabriel Guard's role as guard has ended.")).toBeVisible();
  await page.getByRole("link", { name: /^Homes to check/ }).click();
  await expect(row(page, "House 4")).toContainText("Had a role here before");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

test("someone added meanwhile is shown before the home can be checked", async ({
  page,
  estate,
}) => {
  const { contact, manager } = estate;
  const phone = testPhone();
  const { roleId } = await manager.giveRole("guard", "Gabriel Guard", phone);
  const homeId = await moveIn(manager, "House 4", "Gabriel Guard", phone);
  await manager.send("DELETE", `/estate/roles/${roleId}`);
  await open(page, contact.phone, estate, "/homes-to-check");
  await expect(row(page, "House 4")).toBeVisible();
  const { home } = await manager.send<HomeAnswer>("GET", `/estate/homes/${homeId}`);
  await manager.send("POST", `/estate/homes/${homeId}/occupancies`, {
    version: home.version,
    kind: "household",
    underId: home.current[0]?.id,
    person: { fullName: "New Person", phone: testPhone() },
  });
  await checkAlone(page, "House 4");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveText(
    "House 4 changed while you were looking, so it wasn't marked as checked. Look at who is there now, then try again.",
  );
  await expect(page.getByRole("alert")).toBeInViewport();
  await expect(row(page, "House 4")).toContainText("New Person");
  await expect(row(page, "House 4")).toContainText("Changed, look again");
  await expect(row(page, "House 4")).toBeFocused();

  // Saved, but the answer is lost. Trying again never says that nothing was saved.
  await page.route(checkUrl, loseAnswer);
  await checkAlone(page, "House 4");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("we can't tell if this was saved");
  await expect(dialog).toContainText("New Person, household of Gabriel Guard");
  await expect(page.getByText("No homes to check")).toBeVisible();
  await page.unroute(checkUrl);
  await dialog.getByRole("button", { name: "Mark as checked", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveText(
    "Your first try may have worked. Any home still on the list isn't checked.",
  );
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  const { total } = await contact.send<HomesToCheck>("GET", "/estate/homes-to-check?limit=0");
  expect(total).toBe(0);
});

test("ticked homes: a second try after a lost answer never says nothing was saved", async ({
  page,
  estate,
}) => {
  const phone = testPhone();
  const { roleId } = await estate.contact.giveRole("manager", "Olu Other", phone);
  const olu = await actAs(phone, estate.id);
  for (const home of ["Flat 1", "Flat 2"]) await moveIn(olu, home, `At ${home}`);
  await estate.contact.send("DELETE", `/estate/roles/${roleId}`);
  await open(page, estate.contact.phone, estate, "/homes-to-check");
  await tick(page, "Flat 1").check();
  // The list can't be loaded again either, so the home is still on screen.
  let isLost = true;
  await page.route("**/api/estate/homes-to-check?*", (route) =>
    isLost ? route.abort() : route.fallback(),
  );
  await page.route(checkUrl, loseAnswer);
  await press(page, "Mark 1 home as checked");
  await expect(page.getByRole("alert")).toContainText("we can't tell if this was saved");
  await expect(page.getByRole("alert")).toContainText("This list may be out of date.");
  isLost = false;
  await page.unroute(checkUrl);
  await press(page, "Mark 1 home as checked");
  await expect(page.getByRole("alert")).toHaveText(
    "Your first try may have worked. Any home still on the list isn't checked.",
  );
  await expect(row(page, "Flat 1")).toHaveCount(0);
  await expect(row(page, "Flat 2")).toBeFocused();
});

test("a manager checks other homes but not their own, and committee can't look", async ({
  page,
  estate,
}) => {
  const { contact, manager } = estate;
  // Someone else added Mary's home, then stopped managing.
  const otherPhone = testPhone();
  const { roleId } = await contact.giveRole("manager", "Olu Other", otherPhone);
  const other = await actAs(otherPhone, estate.id);
  await moveIn(other, "House 1", "Mary Manager", manager.phone);
  await contact.send("DELETE", `/estate/roles/${roleId}`);
  await open(page, manager.phone, estate);
  const link = page.getByRole("link", { name: /^Homes to check/ });
  await expect(link).toContainText("1 home needs checking");
  await link.click();
  await expect(row(page, "House 1")).toContainText("Added by Olu Other");
  await expect(row(page, "House 1")).toContainText("You're linked to this home");
  await expect(page.getByRole("button", { name: /^Mark/ })).toHaveCount(0);
  await expect(page.getByText("open the home and move them out")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();

  const phone = testPhone();
  await contact.giveRole("committee", "Kemi Committee", phone);
  await open(page, phone, estate);
  await expect(page.getByText("1 home", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Homes to check/ })).toHaveCount(0);
  await page.goto(`/e/${estate.id}/homes-to-check`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You can't open this");
});
