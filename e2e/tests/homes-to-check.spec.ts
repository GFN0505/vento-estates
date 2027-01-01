import type { Page } from "@playwright/test";
import type { HomeAnswer, HomeToCheck } from "@vento-living/contracts";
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
          standsBehind: null,
        },
      ],
    };
    await openMocked(page, estate.id, [homeToCheck, themselves, recent(3)]);
    await expect(page.getByText("3 homes to check")).toBeVisible();
    const femi = row(page, "Flat 9");
    await expect(femi).toContainText("Used to be a manager here");
    await expect(femi).toContainText(
      "Added by Mary Manager while Cedar Homes managed the estate, 4 Jan 2027",
    );
    await expect(femi).not.toContainText("manager for");
    await expect(row(page, "House 2")).toContainText("Used to have a role here");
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
    await press(page, "Mark as checked Flat 9");
    await expect(page.getByRole("alert")).toContainText("You have no internet");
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
    for (const name of ["Mark 2 homes as checked", "Mark as checked Flat 9"]) {
      const answer = Promise.withResolvers<void>();
      let sent = 0;
      await page.route(checkUrl, async (route) => {
        sent++;
        await answer.promise;
        return refuse(route, 500, "server_error", "Something went wrong.");
      });
      await page.getByRole("button", { name, exact: true }).dblclick();
      await expect(page.getByRole("button", { name: /^Saving…/ })).toBeVisible();
      answer.resolve();
      await expect(page.getByRole("alert")).toContainText("Something went wrong.");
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
    const all = recents(150);
    let fails = false;
    await page.route("**/api/estate/homes-to-check?*", (route) => {
      const limit = Number(new URL(route.request().url()).searchParams.get("limit"));
      if (fails && limit > 100) return refuse(route, 500, "server_error", "Something went wrong.");
      return route.fulfill({ json: { total: 150, homes: all.slice(0, limit) } });
    });
    await page.goto(`/e/${estate.id}/homes-to-check`);
    await expect(page.getByText("150 homes to check")).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(100);
    await tick(page, "House 100").check();
    fails = true;
    await press(page, "Show more");
    await expect(page.getByRole("alert")).toContainText("Something went wrong.");
    await expect(page.getByRole("checkbox")).toHaveCount(100);
    fails = false;
    await press(page, "Show more");
    await expect(page.getByRole("checkbox")).toHaveCount(150);
    await expect(row(page, "House 101")).toBeFocused();
    await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
    await expect(tick(page, "House 100")).toBeChecked();
  });

  test("your own home says who to ask", async ({ page, estate }) => {
    const own = { ...homeToCheck, mayCheck: false };
    await openMocked(page, estate.id, [own, { ...recent(1), mayCheck: false }]);
    for (const home of ["Flat 9", "House 1"]) {
      await expect(row(page, home)).toContainText(
        "Ask the estate owner contact or another manager to check it.",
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
  await expect(link).toContainText("3 homes need someone to check who is there");
  await link.click();

  await expect(row(page, "Flat 9")).toContainText("Used to be a manager here");
  await expect(row(page, "Flat 10")).toHaveCount(0);
  const colleague = row(page, "Flat 1");
  await expect(colleague).toContainText("Added by Femi Former while Acme Homes managed the estate");
  // The same words as for a real resident, so nothing gives the colleague away.
  const words = async (home: string, name: string) =>
    (await row(page, home).innerText()).replaceAll(home, "").replaceAll(name, "");
  expect(await words("Flat 1", "Cola Colleague")).toBe(await words("Flat 2", "Ada Resident"));

  await press(page, "Mark as checked Flat 9");
  await expect(page.getByText("Flat 9 is checked.")).toBeVisible();
  await expect(row(page, "Flat 9")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await tick(page, "Flat 1").check();
  await tick(page, "Flat 2").check();
  await press(page, "Mark 2 homes as checked");
  await expect(page.getByText("2 homes checked.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No homes to check" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "No homes to check" })).toBeVisible();

  await page.getByRole("link", { name: "History" }).click();
  const history = page.getByRole("list", { name: "Changes, newest first" });
  for (const home of ["Flat 1", "Flat 2", "Flat 9"]) {
    await expect(history.getByText(`Checked the people at ${home}`, { exact: true })).toBeVisible();
  }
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
    "They also have a home: House 4. It still opens the estate for them.",
  );
  await dialog.getByRole("link", { name: "Open House 4" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "House 4" })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.goBack();
  await press(page, "End role for Gabriel Guard: Guard");
  await press(page, "End role");
  await expect(page.getByText("Gabriel Guard's role as guard has ended.")).toBeVisible();
  await page.getByRole("link", { name: /^Homes to check/ }).click();
  await expect(row(page, "House 4")).toContainText("Used to have a role here");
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
  await press(page, "Mark as checked House 4");
  await expect(page.getByRole("alert")).toContainText("nothing was saved");
  await expect(row(page, "House 4")).toContainText("New Person");

  // Saved, but the answer is lost. The home leaves the list, and the words fit that.
  await page.route(checkUrl, loseAnswer);
  await press(page, "Mark as checked House 4");
  await expect(page.getByRole("alert")).toContainText("we can't tell if this was saved");
  await expect(row(page, "House 4")).toHaveCount(0);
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
  await expect(link).toContainText("1 home needs someone to check who is there");
  await link.click();
  await expect(row(page, "House 1")).toContainText("Added by Olu Other");
  await expect(row(page, "House 1")).toContainText("This is your home.");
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
