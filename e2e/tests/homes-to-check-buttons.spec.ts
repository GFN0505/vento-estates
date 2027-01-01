import type { Page } from "@playwright/test";
import type { HomeAnswer, HomesAdded, HomesToCheck } from "@vento-living/contracts";
import { connect } from "@vento-living/db";
import { testUrls } from "@vento-living/db/testing";
import {
  type Actor,
  actAs,
  addCompany,
  expect,
  expectNoSidewaysScroll,
  open,
  type TestEstate,
  test,
  testPhone,
} from "../helpers.ts";

// Presses every button, link and tick box on the screens about homes to check, as each role, on a
// phone and on a computer, with the real server. Then each of the server's own refusals.

const listUrl = "**/api/estate/homes-to-check?*";
const main = (page: Page) => page.getByRole("main");
const dialog = (page: Page) => page.getByRole("dialog");
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).last().click();
const title = (page: Page, name: string) =>
  expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
const row = (page: Page, home: string) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: `Open home ${home}`, exact: true }) });
const tick = (page: Page, home: string) => page.getByRole("checkbox", { name: home, exact: true });
const overviewLink = (page: Page) => main(page).getByRole("link", { name: /^Homes to check/ });

/** A home that is checked alone asks first. */
async function checkAlone(page: Page, home: string) {
  await press(page, `Mark as checked ${home}`);
  const question = page.getByRole("dialog", { name: `Mark ${home} as checked?`, exact: true });
  await question.getByRole("button", { name: "Mark as checked", exact: true }).click();
}

/** Everything to press in the page itself, by name, in order. */
async function expectControls(page: Page, names: (string | RegExp)[]) {
  await expect(main(page).locator("a, button, label")).toHaveText(names);
  await expectNoSidewaysScroll(page);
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

/** Olu, a manager who adds homes and can then leave. */
async function addOlu({ id, contact }: TestEstate) {
  const phone = testPhone();
  const { roleId } = await contact.giveRole("manager", "Olu Other", phone);
  const olu = await actAs(phone, id);
  return { ...olu, leave: () => contact.send("DELETE", `/estate/roles/${roleId}`) };
}

const stillListed = async ({ contact }: TestEstate) =>
  (await contact.send<HomesToCheck>("GET", "/estate/homes-to-check?limit=0")).total;

for (const width of [360, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test("every control for the contact", async ({ page, estate }) => {
      test.slow();
      const { contact, manager } = estate;
      const guardPhone = testPhone();
      await manager.giveRole("guard", "Gabriel Guard", guardPhone);
      await moveIn(manager, "House 4", "Gabriel Guard", guardPhone);
      await moveIn(manager, "House 5", "Gabriel Guard", guardPhone);
      const olu = await addOlu(estate);
      for (const home of ["Flat 1", "Flat 2", "Flat 3"]) await moveIn(olu, home, `At ${home}`);
      await olu.leave();

      await open(page, contact.phone, estate);
      await expect(overviewLink(page)).toContainText("3 homes need checking");
      await overviewLink(page).click();
      await title(page, "Homes to check");
      const flats = ["Flat 1", "Flat 2", "Flat 3"];
      await expectControls(page, [
        "Overview",
        ...flats.flatMap((home) => [home, `Open home ${home}`]),
      ]);
      await main(page).getByRole("link", { name: "Overview" }).click();
      await title(page, "Palm Court");
      await overviewLink(page).click();

      // Ticking shows the button, and taking the tick away removes it.
      await tick(page, "Flat 1").check();
      await expect(page.getByRole("button", { name: "Mark 1 home as checked" })).toBeInViewport();
      await tick(page, "Flat 1").uncheck();
      await expect(page.getByRole("button", { name: /^Mark/ })).toHaveCount(0);
      // By its name, and by keyboard.
      await main(page).locator("label").filter({ hasText: "Flat 1" }).click();
      await expect(tick(page, "Flat 1")).toBeChecked();
      await tick(page, "Flat 2").focus();
      await page.keyboard.press("Space");
      await expect(tick(page, "Flat 2")).toBeChecked();
      await row(page, "Flat 3").getByRole("link").click();
      await title(page, "Flat 3");
      await page.goBack();
      await press(page, "Mark 2 homes as checked");
      await expect(page.getByText("2 homes are checked. 1 left.")).toBeVisible();
      await expectControls(page, ["Overview", "Flat 3", "Open home Flat 3"]);

      // The link in Review access, and both ways out of the dialog for ending a role.
      await page.goto(`/e/${estate.id}/review-access`);
      await expect(overviewLink(page)).toContainText("1 home needs checking");
      const ending = "End role for Gabriel Guard: Guard";
      await press(page, ending);
      await expect(dialog(page)).toContainText("They also have homes: House 4 and House 5.");
      await expect(dialog(page).locator("a, button")).toHaveText([
        "Open House 4",
        "Open House 5",
        "End role",
        "Go back",
      ]);
      await press(page, "Go back");
      await expect(dialog(page)).toHaveCount(0);
      await press(page, ending);
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
      await press(page, ending);
      await dialog(page).getByRole("link", { name: "Open House 5" }).click();
      await title(page, "House 5");
      await page.goBack();
      await press(page, ending);
      await press(page, "End role");
      await expect(page.getByText("Gabriel Guard's role as guard has ended.")).toBeVisible();
      await expect(overviewLink(page)).toContainText("3 homes need checking");
      await overviewLink(page).click();
      await expectControls(page, [
        "Overview",
        "Mark as checked House 4",
        "Open home House 4",
        "Mark as checked House 5",
        "Open home House 5",
        "Flat 3",
        "Open home Flat 3",
      ]);
      await checkAlone(page, "House 5");
      await expect(page.getByText("House 5 is checked.")).toBeVisible();
      await expect(row(page, "House 5")).toHaveCount(0);
      await expect(row(page, "House 4")).toBeVisible();
    });

    test("every control for a manager, by role and from a company", async ({
      page,
      platform,
      estate,
    }) => {
      test.slow();
      const { manager } = estate;
      const acme = await addCompany(platform, "Acme Homes");
      await acme.appointedBy(estate);
      const phone = testPhone();
      const bola = await acme.addPerson("Bola Worker", { phone });
      await acme.choose(bola.id, estate.id);
      const olu = await addOlu(estate);
      await moveIn(olu, "Flat 1", "First Resident");
      await moveIn(olu, "Flat 2", "Second Resident");
      await olu.leave();
      const guardPhone = testPhone();
      await manager.giveRole("guard", "Gabriel Guard", guardPhone);
      await moveIn(manager, "House 4", "Gabriel Guard", guardPhone);

      for (const [who, flat] of [
        [manager.phone, "Flat 1"],
        [phone, "Flat 2"],
      ] as const) {
        await open(page, who, estate);
        await overviewLink(page).click();
        await title(page, "Homes to check");
        await expect(page.getByText("open the home and move them out")).toBeVisible();
        await tick(page, flat).check();
        await press(page, "Mark 1 home as checked");
        await expect(page.getByText(`${flat} is checked.`)).toBeVisible();
        // The review is for the contact.
        await page.goto(`/e/${estate.id}/review-access`);
        await title(page, "You can't open this");
        // On People, the same warning before ending a role.
        await page.goto(`/e/${estate.id}/people`);
        await main(page)
          .getByRole("listitem")
          .filter({ hasText: "Gabriel Guard" })
          .getByRole("button", { name: "End role" })
          .click();
        await expect(dialog(page)).toContainText("They also have a home: House 4.");
        await expect(dialog(page).locator("a, button")).toHaveText([
          "Open House 4",
          "End role",
          "Go back",
        ]);
        await expectNoSidewaysScroll(page);
        await press(page, "Go back");
        await page.getByRole("button", { name: "Sign out" }).click();
        await expect(page.getByLabel("Phone number")).toBeVisible();
      }
      expect(await stillListed(estate)).toBe(0);
    });

    test("nothing for committee, staff, a guard or a resident", async ({ page, estate }) => {
      test.slow();
      const { contact, manager } = estate;
      const phones = Array.from({ length: 4 }, () => testPhone()) as [
        string,
        string,
        string,
        string,
      ];
      const [committee, staff, guard, resident] = phones;
      await contact.giveRole("committee", "Kemi Committee", committee);
      await manager.giveRole("staff", "Sade Staff", staff);
      await manager.giveRole("guard", "Gabriel Guard", guard);
      const olu = await addOlu(estate);
      await moveIn(olu, "Flat 1", "Real Resident", resident);
      await olu.leave();
      for (const phone of phones) {
        const asked: string[] = [];
        const note = (request: { url: () => string }) => {
          if (request.url().includes("homes-to-check")) asked.push(request.url());
        };
        page.on("request", note);
        await open(page, phone, estate);
        await title(page, "Palm Court");
        await expect(main(page).getByRole("link", { name: /Choose another estate/ })).toBeVisible();
        await expect(overviewLink(page)).toHaveCount(0);
        for (const path of ["/homes-to-check", "/review-access"]) {
          await page.goto(`/e/${estate.id}${path}`);
          await title(page, "You can't open this");
          await expect(main(page)).not.toContainText("Flat 1");
        }
        await main(page).getByRole("link", { name: "Go to Palm Court" }).click();
        await title(page, "Palm Court");
        // The page itself is a request too, so count only those to the server.
        expect(asked.filter((url) => url.includes("/api/"))).toEqual([]);
        page.off("request", note);
        await page.getByRole("button", { name: "Sign out" }).click();
        await expect(page.getByLabel("Phone number")).toBeVisible();
      }
    });
  });
}

test("a home that became your own is refused by the server, and then says so", async ({
  page,
  estate,
}) => {
  const { contact, manager } = estate;
  const olu = await addOlu(estate);
  const homeId = await moveIn(olu, "Flat 1", "Main Resident");
  await olu.leave();
  await open(page, manager.phone, estate, "/homes-to-check");
  await tick(page, "Flat 1").check();
  // Someone adds Mary to that home while she looks at it.
  const other = await addOlu(estate);
  const { home } = await other.send<HomeAnswer>("GET", `/estate/homes/${homeId}`);
  await other.send("POST", `/estate/homes/${homeId}/occupancies`, {
    version: home.version,
    kind: "household",
    underId: home.current[0]?.id,
    person: { fullName: "Mary Manager", phone: manager.phone },
  });
  const answer = page.waitForResponse("**/homes-to-check/check");
  await press(page, "Mark 1 home as checked");
  const refused = await answer;
  expect([refused.status(), (await refused.json()).error.code]).toEqual([409, "own_home"]);
  await expect(page.getByRole("alert")).toContainText(
    "You're linked to Flat 1, so you can't check it.",
  );
  await expect(row(page, "Flat 1")).toContainText(
    "You're linked to this home, so you can't check it.",
  );
  await expect(row(page, "Flat 1")).toContainText("Mary Manager");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Mark/ })).toHaveCount(0);
  expect(await contact.send<HomesToCheck>("GET", "/estate/homes-to-check")).toMatchObject({
    total: 1,
    homes: [{ mayCheck: true }],
  });
});

test("homes that must be checked alone are refused together by the server", async ({
  page,
  estate,
}) => {
  const { contact, manager } = estate;
  for (const number of [1, 2]) {
    const phone = testPhone();
    const { roleId } = await manager.giveRole("guard", `Guard ${number}`, phone);
    await moveIn(manager, `Flat ${number}`, `Guard ${number}`, phone);
    await manager.send("DELETE", `/estate/roles/${roleId}`);
  }
  // The screen has no tick boxes for these, so it is told they are another kind.
  let isDisguised = true;
  await page.route(listUrl, async (route) => {
    if (!isDisguised) return route.continue();
    const response = await route.fetch();
    const list = (await response.json()) as HomesToCheck;
    const homes = list.homes.map((home) => ({ ...home, group: "recent" as const }));
    await route.fulfill({ response, json: { ...list, homes } });
  });
  await open(page, contact.phone, estate, "/homes-to-check");
  await tick(page, "Flat 1").check();
  await tick(page, "Flat 2").check();
  const answer = page.waitForResponse("**/homes-to-check/check");
  await press(page, "Mark 2 homes as checked");
  const refused = await answer;
  expect([refused.status(), (await refused.json()).error.code]).toEqual([409, "check_one_by_one"]);
  await expect(page.getByRole("alert")).toContainText("Check this home by itself.");
  expect(await stillListed(estate)).toBe(2);
  // The real list again: no tick boxes, and each is checked alone.
  isDisguised = false;
  await page.reload();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await checkAlone(page, "Flat 1");
  await expect(page.getByText("Flat 1 is checked.")).toBeVisible();
  expect(await stillListed(estate)).toBe(1);
});

test("busy is said as it is, keeps the tick, and trying again works", async ({ page, estate }) => {
  const olu = await addOlu(estate);
  const homeId = await moveIn(olu, "Flat 1", "First Resident");
  await olu.leave();
  await open(page, estate.contact.phone, estate, "/homes-to-check");
  await tick(page, "Flat 1").check();
  const holder = connect(testUrls("e2e").superuser, { max: 1 });
  try {
    // A slow change to the same home, somewhere else.
    await holder.db.transaction(async (tx) => {
      await tx.execute(`select id from homes where id = '${homeId}' for update`);
      const answer = page.waitForResponse("**/homes-to-check/check");
      await press(page, "Mark 1 home as checked");
      const refused = await answer;
      expect([refused.status(), (await refused.json()).error.code]).toEqual([503, "busy"]);
      await expect(page.getByRole("alert")).toHaveText(
        "This is busy with other changes. Nothing was changed. Try again.",
      );
    });
  } finally {
    await holder.close();
  }
  await expect(tick(page, "Flat 1")).toBeChecked();
  expect(await stillListed(estate)).toBe(1);
  await press(page, "Mark 1 home as checked");
  await expect(page.getByText("Flat 1 is checked.")).toBeVisible();
  expect(await stillListed(estate)).toBe(0);
});

test("105 real homes: Show more, 50 at a time, and the rest stay", async ({ page, estate }) => {
  test.slow();
  const olu = await addOlu(estate);
  const labels = Array.from({ length: 105 }, (_, index) => `House ${index + 1}`);
  const { homes } = await olu.send<HomesAdded>("POST", "/estate/homes", { labels });
  // A few at a time, so the server has connections left for the other tests.
  for (let start = 0; start < homes.length; start += 5) {
    await Promise.all(
      homes.slice(start, start + 5).map(({ id, label }) =>
        olu.send("POST", `/estate/homes/${id}/occupancies`, {
          version: 1,
          kind: "tenant",
          person: { fullName: `At ${label}`, phone: testPhone() },
        }),
      ),
    );
  }
  await olu.leave();
  await open(page, estate.contact.phone, estate);
  await expect(overviewLink(page)).toContainText("105 homes need checking");
  await overviewLink(page).click();
  await expect(page.getByText("105 homes to check")).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(100);
  // In the order of their numbers, so 101 to 105 are the ones left out.
  await expect(tick(page, "House 100")).toHaveCount(1);
  await expect(tick(page, "House 101")).toHaveCount(0);
  await press(page, "Show more");
  await expect(page.getByRole("checkbox")).toHaveCount(105);
  await expect(row(page, "House 101")).toBeFocused();
  await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);

  for (let number = 56; number <= 105; number++) await tick(page, `House ${number}`).check();
  await expect(page.getByText("50 is the most at a time.")).toBeVisible();
  await expect(tick(page, "House 55")).toBeDisabled();
  await press(page, "Mark 50 homes as checked");
  await expect(page.getByText("50 homes are checked. 55 left.")).toBeVisible();
  await expect(page.getByText("55 homes to check")).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(55);
  await expect(tick(page, "House 55")).toBeEnabled();
  await expect(tick(page, "House 56")).toHaveCount(0);
  expect(await stillListed(estate)).toBe(55);
  await page.reload();
  await expect(page.getByText("55 homes to check")).toBeVisible();
});

test("a company manager replaced while looking at the list checks nothing", async ({
  page,
  platform,
  estate,
}) => {
  const acme = await addCompany(platform, "Acme Homes");
  const bright = await addCompany(platform, "Bright Estates");
  await acme.appointedBy(estate);
  const phone = testPhone();
  const bola = await acme.addPerson("Bola Worker", { phone });
  await acme.choose(bola.id, estate.id);
  const olu = await addOlu(estate);
  await moveIn(olu, "Flat 1", "First Resident");
  await olu.leave();
  await open(page, phone, estate, "/homes-to-check");
  await tick(page, "Flat 1").check();
  await bright.appointedBy(estate);
  await press(page, "Mark 1 home as checked");
  await expect(page.getByText("You can't open that estate any more.")).toBeVisible();
  await title(page, "Choose estate");
  expect(await stillListed(estate)).toBe(1);
});

test("a ticked home that must now be checked alone says it changed", async ({ page, estate }) => {
  const { contact, manager } = estate;
  const phone = testPhone();
  const { roleId } = await manager.giveRole("guard", "Gabriel Guard", phone);
  const olu = await addOlu(estate);
  await moveIn(olu, "Flat 1", "Gabriel Guard", phone);
  await olu.leave();
  await open(page, contact.phone, estate, "/homes-to-check");
  await tick(page, "Flat 1").check();
  await manager.send("DELETE", `/estate/roles/${roleId}`);
  await press(page, "Mark 1 home as checked");
  await expect(page.getByRole("alert")).toContainText("Homes that changed");
  await expect(row(page, "Flat 1")).toContainText("Changed, look again");
});
