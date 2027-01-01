import type { Page } from "@playwright/test";
import { showCompanyCode } from "@vento-living/domain";
import {
  addCompany,
  addEstate,
  expect,
  expectNoSidewaysScroll,
  loseAnswer,
  open,
  signIn,
  test,
  testPhone,
} from "../helpers.ts";

// Presses every button and link on the company screens, on a phone and on a computer, with the
// real servers. Each page's list is complete, so a new button fails here until it is pressed too.

const main = (page: Page) => page.getByRole("main");
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).last().click();
const follow = (page: Page, name: string) =>
  main(page).getByRole("link", { name, exact: true }).click();
const title = (page: Page, name: string) =>
  expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
const dialog = (page: Page) => page.getByRole("dialog");
const row = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });

/** Everything to press in the page itself, by name, in order. */
async function expectControls(page: Page, names: (string | RegExp)[]) {
  await expect(main(page).locator("a, button")).toHaveText(names);
  await expectNoSidewaysScroll(page);
}

for (const width of [360, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test("every button on the contact's screens", async ({ page, platform, estate }) => {
      test.slow();
      const acme = await addCompany(platform, "Acme Homes");
      const bright = await addCompany(platform, "Bright Estates");
      await acme.appointedBy(estate);
      const bola = await acme.addPerson("Bola Worker");
      await acme.choose(bola.id, estate.id);

      await open(page, estate.contact.phone, estate);
      await main(page)
        .getByRole("link", { name: /^Review access/ })
        .click();
      await title(page, "Review access");
      await follow(page, "Management company");
      await title(page, "Management company");
      const controls = ["Overview", "Replace company", "End appointment", /^Review access/];
      await expectControls(page, controls);
      await follow(page, "Overview");
      await title(page, "Palm Court");
      await main(page)
        .getByRole("link", { name: /^Management company/ })
        .click();

      // Leaving the dialog changes nothing.
      await press(page, "End appointment");
      await expect(dialog(page).getByRole("button")).toHaveText(["End appointment", "Go back"]);
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
      await press(page, "End appointment");
      await press(page, "Go back");
      await expect(dialog(page)).toHaveCount(0);

      await follow(page, "Replace company");
      await title(page, "Replace Acme Homes");
      await expectControls(page, ["Management company", "Find company", "Cancel"]);
      await press(page, "Find company");
      await expect(page.getByRole("alert")).toContainText("Enter the 8-character code");
      await expect(page.getByLabel("Company code")).toBeFocused();
      await follow(page, "Cancel");
      await title(page, "Management company");
      await follow(page, "Replace company");
      await follow(page, "Management company");
      await follow(page, "Replace company");

      await page.getByLabel("Company code").fill(bright.code);
      await press(page, "Find company");
      await title(page, "Check the company");
      await expect(main(page)).toContainText(`Code ${showCompanyCode(bright.code)}`);
      await expectControls(page, ["Replace company", "Change the code"]);
      await press(page, "Change the code");
      await expect(page.getByLabel("Company code")).toHaveValue(bright.code);
      await page.goForward();
      await title(page, "Check the company");
      // A reload can't keep the company, so it asks for the code again.
      await page.reload();
      await title(page, "Replace Acme Homes");
      await page.getByLabel("Company code").fill(bright.code);
      await page.keyboard.press("Enter");
      await title(page, "Check the company");
      await press(page, "Replace company");

      await title(page, "Review access");
      await expectControls(page, [
        "Management company",
        /^End role for Mary Manager/,
        /^Homes to check/,
        "Done",
      ]);
      await press(page, "End role for Mary Manager: Estate manager");
      await expect(dialog(page).getByRole("button")).toHaveText(["End role", "Go back"]);
      await press(page, "Go back");
      await expect(row(page, "Mary Manager")).toBeVisible();
      await press(page, "End role for Mary Manager: Estate manager");
      await press(page, "End role");
      await expect(page.getByText("Nobody else has a role")).toBeVisible();
      await follow(page, "Done");
      await title(page, "Palm Court");
      await page.goBack();
      await title(page, "Review access");

      // Back doesn't lead to the finished form.
      await page.goBack();
      await title(page, "Replace Bright Estates");
      await page.getByLabel("Company code").fill(bright.code);
      await press(page, "Find company");
      await title(page, "Bright Estates manages this estate now");
      await expectControls(page, ["Review access", "Management company"]);
      await follow(page, "Review access");
      await title(page, "Review access");
      await page.goBack();
      await follow(page, "Management company");

      await press(page, "End appointment");
      await press(page, "End appointment");
      await title(page, "Review access");
      await expect(page.getByText("Bright Estates no longer manages this estate.")).toBeVisible();
      await follow(page, "Management company");
      await expectControls(page, ["Overview", "Appoint a company", /^Review access/]);
      await follow(page, "Appoint a company");
      await title(page, "Appoint a company");
      await page.goto(`/e/${estate.id}`);
      await expect(page.getByText("This estate has no manager")).toBeVisible();
      await expect(row(page, "Management company")).toContainText("None appointed");
    });

    test("every button on the company admin's screens", async ({ page, platform, estate }) => {
      test.slow();
      const acme = await addCompany(platform, "Acme Homes");
      await signIn(page, acme.admin.phone);
      await page.getByRole("link", { name: /^Acme Homes/ }).click();
      await title(page, "Estates");
      await expectControls(page, ["Choose another estate"]);
      await follow(page, "Choose another estate");
      await title(page, "Choose estate");
      await page.getByRole("link", { name: /^Acme Homes/ }).click();

      const sections = page.getByRole("navigation", { name: "Sections" }).getByRole("link");
      await expect(sections).toHaveText(["Estates", "People"]);
      await sections.last().click();
      await title(page, "People");
      await expectControls(page, ["Add person", "Choose estates for Ada Admin"]);
      await follow(page, "Choose estates for Ada Admin");
      await title(page, "Estates for Ada Admin");
      await expectControls(page, ["People", "See your company code"]);
      await follow(page, "See your company code");
      await title(page, "Estates");

      // With an estate. The add form first refuses an empty one.
      await acme.appointedBy(estate);
      await page.reload();
      await sections.last().click();
      await follow(page, "Add person");
      await title(page, "Add person");
      await expectControls(page, ["People", "Add person", "Cancel"]);
      await press(page, "Add person");
      await expect(page.getByRole("alert")).toHaveCount(3);
      await expect(page.getByLabel("Full name")).toBeFocused();
      await follow(page, "Cancel");
      await follow(page, "Add person");
      await follow(page, "People");
      await follow(page, "Add person");
      await page.getByLabel("Full name").fill("Bola Worker");
      await page.getByLabel("Phone number", { exact: true }).fill(testPhone());
      await page.getByLabel("Company admin").check();
      await press(page, "Add person");
      await title(page, "Estates for Bola Worker");
      await expectControls(page, ["People", "Give access to Palm Court", "Done"]);
      await press(page, "Give access to Palm Court");
      await expect(page.getByText("Bola Worker can now open Palm Court.")).toBeVisible();
      await expectControls(page, ["People", "End access to Palm Court", "Done"]);
      await press(page, "End access to Palm Court");
      await expect(dialog(page).getByRole("button")).toHaveText(["End access", "Go back"]);
      await press(page, "Go back");
      await expect(row(page, "Palm Court")).toContainText("Can open");
      await press(page, "End access to Palm Court");
      await press(page, "End access");
      await expect(page.getByRole("button", { name: "Give access to Palm Court" })).toBeVisible();
      await follow(page, "Done");

      await expectControls(page, [
        "Add person",
        "Choose estates for Ada Admin",
        "Choose estates for Bola Worker",
        "Remove Bola Worker",
      ]);
      await press(page, "Remove Bola Worker");
      await expect(dialog(page).getByRole("button")).toHaveText(["Remove", "Go back"]);
      await press(page, "Go back");
      await press(page, "Remove Bola Worker");
      await press(page, "Remove");
      await expect(page.getByText("Bola Worker was removed.")).toBeVisible();
      await expect(row(page, "Bola Worker")).toHaveCount(0);

      // An admin chooses themselves, then opens the estate.
      await sections.first().click();
      await expectControls(page, ["Choose people for these estates", "Choose another estate"]);
      await follow(page, "Choose people for these estates");
      await follow(page, "Choose estates for Ada Admin");
      await press(page, "Give access to Palm Court");
      await expect(page.getByText("You can now open Palm Court.")).toBeVisible();
      await follow(page, "People");
      await sections.first().click();
      await follow(page, "Open estate Palm Court");
      await title(page, "Palm Court");
      await expect(main(page)).toContainText("Your role: Estate manager");
      await page.goto(`/c/${acme.id}/nowhere`);
      await title(page, "We couldn't find that page");
      await follow(page, "Go to your estates");
      await title(page, "Choose estate");
    });
  });
}

test("a lost answer on each company form saves once, and trying again is harmless", async ({
  page,
  platform,
  estate,
}) => {
  const acme = await addCompany(platform, "Acme Homes");
  await acme.appointedBy(estate);
  await signIn(page, acme.admin.phone);
  /** Loses the answer to every change until `isBack`. */
  const loseNext = () =>
    page.route("**/api/companies/**", (route) =>
      route.request().method() === "GET" ? route.fallback() : loseAnswer(route),
    );
  const isBack = () => page.unroute("**/api/companies/**");
  const lost = page.getByRole("alert").filter({ hasText: "can't tell if this was saved" });

  await page.goto(`/c/${acme.id}/people/add`);
  await page.getByLabel("Full name").fill("Bola Worker");
  await page.getByLabel("Phone number", { exact: true }).fill(testPhone());
  await page.getByLabel("Manage the estates you choose").check();
  await loseNext();
  await press(page, "Add person");
  await expect(lost).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("Bola Worker");
  await isBack();
  await press(page, "Add person");
  await expect(page.getByRole("alert")).toContainText("Your first try worked");
  await follow(page, "People");
  await expect(row(page, "Bola Worker")).toHaveCount(1);

  await follow(page, "Choose estates for Bola Worker");
  await loseNext();
  await press(page, "Give access to Palm Court");
  await expect(lost).toBeVisible();
  await expect(page.getByRole("button", { name: "End access to Palm Court" })).toBeVisible();

  await press(page, "End access to Palm Court");
  await expect(lost).toHaveCount(0);
  await press(page, "End access");
  await expect(lost).toBeVisible();
  await isBack();
  await press(page, "End access");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Give access to Palm Court" })).toBeVisible();

  await follow(page, "Done");
  await press(page, "Remove Bola Worker");
  await loseNext();
  await press(page, "Remove");
  await expect(lost).toBeVisible();
  await isBack();
  await press(page, "Remove");
  await expect(dialog(page)).toHaveCount(0);
  await expect(row(page, "Bola Worker")).toHaveCount(0);

  const { entries } = await estate.contact.send<{ entries: { action: string }[] }>(
    "GET",
    "/estate/audit",
  );
  expect(entries.map(({ action }) => action).filter((a) => a.startsWith("company_access"))).toEqual(
    ["company_access.ended", "company_access.given"],
  );
});

test("a company manager replaced while typing saves nothing and goes back to Choose estate", async ({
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
  await open(page, phone, estate, "/homes/add");
  await page.getByLabel("Home names").fill("Flat 7");
  await bright.appointedBy(estate);
  await press(page, "Add 1 home");
  await expect(page.getByText("You can't open that estate any more.")).toBeVisible();
  await title(page, "Choose estate");
  const { homes } = await estate.contact.send<{ homes: unknown[] }>("GET", "/estate/homes");
  expect(homes).toEqual([]);
  // Back can't bring the estate up again.
  await page.goBack();
  await expect(page.getByRole("button", { name: "Add 1 home" })).toHaveCount(0);
});

test("addresses with the ids in capitals open the same screens", async ({
  page,
  platform,
  estate,
}) => {
  const acme = await addCompany(platform, "Acme Homes");
  await acme.appointedBy(estate);
  const bola = await acme.addPerson("Bola Worker");
  await signIn(page, acme.admin.phone);
  await page.goto(`/c/${acme.id.toUpperCase()}/people`);
  await expect(row(page, "Ada Admin")).toContainText("This is you.");
  await follow(page, "Choose estates for Bola Worker");
  await press(page, "Give access to Palm Court");
  await expect(page.getByText("Bola Worker can now open Palm Court.")).toBeVisible();
  await page.goto(`/c/${acme.id}/people/${bola.id}`);
  await expect(row(page, "Palm Court")).toContainText("Can open");
});

test("Go back closes the dialog for ending the appointment", async ({ page, platform, estate }) => {
  const acme = await addCompany(platform, "Acme Homes");
  await acme.appointedBy(estate);
  await open(page, estate.contact.phone, estate, "/company");
  await press(page, "End appointment");
  await expect(dialog(page)).toBeVisible();
  await press(page, "Go back");
  await expect(dialog(page)).toHaveCount(0);
  await title(page, "Management company");
  await expect(row(page, "Acme Homes")).toBeVisible();
});

test("choosing someone for an estate that just left says nothing was saved", async ({
  page,
  platform,
  estate,
}) => {
  const acme = await addCompany(platform, "Acme Homes");
  const bright = await addCompany(platform, "Bright Estates");
  const other = await addEstate(platform, "Orchid Park");
  await acme.appointedBy(estate);
  await acme.appointedBy(other);
  const bola = await acme.addPerson("Bola Worker");
  await signIn(page, acme.admin.phone);
  await page.goto(`/c/${acme.id}/people/${bola.id}`);
  await expect(page.getByRole("button", { name: "Give access to Orchid Park" })).toBeVisible();
  await bright.appointedBy(other);
  await press(page, "Give access to Orchid Park");
  await expect(page.getByText("Nothing was saved.")).toBeVisible();
  await expect(row(page, "Orchid Park")).toHaveCount(0);
  await expect(row(page, "Palm Court")).toBeVisible();
});

test("the same is said when it was the only estate", async ({ page, platform, estate }) => {
  const acme = await addCompany(platform, "Acme Homes");
  const bright = await addCompany(platform, "Bright Estates");
  await acme.appointedBy(estate);
  const bola = await acme.addPerson("Bola Worker");
  await signIn(page, acme.admin.phone);
  await page.goto(`/c/${acme.id}/people/${bola.id}`);
  await expect(page.getByRole("button", { name: "Give access to Palm Court" })).toBeVisible();
  await bright.appointedBy(estate);
  await press(page, "Give access to Palm Court");
  await expect(page.getByText("Once an estate appoints Acme Homes")).toBeVisible();
  await expect(page.getByText("Nothing was saved.")).toBeVisible();
});
