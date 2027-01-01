import type { Locator, Page } from "@playwright/test";
import {
  addCompany,
  addEstate,
  expect,
  loseAnswer,
  open,
  signIn,
  test,
  testPhone,
} from "../helpers.ts";

const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).last().click();
const row = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });
const lostEstate = (page: Page) => page.getByText("You can't open that estate any more.");

/** The status of a request from the page itself, as the person signed in there. */
const statusOf = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([method, path, body]) => {
      const answer = await fetch(`/api${path}`, {
        method,
        ...(body ? { headers: { "content-type": "application/json" }, body } : {}),
      });
      return answer.status;
    },
    [method, path, body === undefined ? undefined : JSON.stringify(body)] as const,
  );

test("a company person opens only the estates chosen for them", async ({
  page,
  browser,
  platform,
  estate,
}) => {
  const other = await addEstate(platform, "Orchid Park");
  const stranger = await addEstate(platform, "Sunbird Close");
  const company = await addCompany(platform, "Acme Homes");
  await company.appointedBy(estate);
  await company.appointedBy(other);
  const phone = testPhone();
  const bola = await company.addPerson("Bola Worker", { phone });

  const worker = await browser.newPage();
  await signIn(worker, phone);
  await expect(worker.getByText("ask its admin to choose an estate for you")).toBeVisible();
  await company.choose(bola.id, estate.id);
  await worker.reload();
  await expect(worker.getByRole("main").getByRole("listitem")).toHaveText([/^Palm Court/]);
  await worker.goto(`/e/${other.id}/homes`);
  await expect(lostEstate(worker)).toBeVisible();
  // Not an admin, so the company's own pages are closed too.
  await worker.goto(`/c/${company.id}/people`);
  await expect(worker.getByText("You can't open that company any more.")).toBeVisible();

  // An admin is offered only estates that appointed them, can't name another, and can't open even
  // those until chosen.
  await signIn(page, company.admin.phone);
  await page.goto(`/e/${estate.id}`);
  await expect(lostEstate(page)).toBeVisible();
  await page.goto(`/c/${company.id}/people/${bola.id}`);
  const estates = page.getByRole("list", { name: "Estates for Bola Worker" });
  await expect(estates.getByRole("listitem")).toHaveText([/Orchid Park/, /Palm Court/]);
  const give = `/companies/${company.id}/people/${bola.id}/estates`;
  expect(await statusOf(page, "POST", give, { estateId: stranger.id })).toBe(404);

  // Ending the access closes the estate, and removing them closes the rest.
  await worker.goto(`/e/${estate.id}/homes`);
  await expect(worker.getByText("No homes yet")).toBeVisible();
  await press(page, "End access to Palm Court");
  await press(page, "End access");
  await expect(page.getByText("can't open Palm Court as a manager any more.")).toBeVisible();
  await worker.getByRole("link", { name: "People" }).click();
  await expect(lostEstate(worker)).toBeVisible();

  await press(page, "Give access to Orchid Park");
  await expect(page.getByText("Bola Worker can now open Orchid Park.")).toBeVisible();
  await worker.goto(`/e/${other.id}/homes`);
  await expect(worker.getByText("No homes yet")).toBeVisible();
  await page.getByRole("link", { name: "Done" }).click();
  await press(page, "Remove Bola Worker");
  await expect(page.getByRole("dialog")).toContainText(
    "They lose every estate straight away: Orchid",
  );
  await press(page, "Remove");
  await expect(page.getByText("Bola Worker was removed.")).toBeVisible();
  await expect(row(page, "0")).toHaveCount(1);
  await worker.getByRole("link", { name: "People" }).click();
  await expect(lostEstate(worker)).toBeVisible();
  await worker.close();
});

test("an admin removed while adding someone goes back to Choose estate", async ({
  page,
  platform,
}) => {
  const company = await addCompany(platform, "Cedar Homes");
  const phone = testPhone();
  const second = await company.addPerson("Sola Second", { isAdmin: true, phone });
  await signIn(page, phone);
  await page.goto(`/c/${company.id}/people/add`);
  await page.getByLabel("Full name").fill("Nneka New");
  await page.getByLabel("Phone number", { exact: true }).fill(testPhone());
  await page.getByLabel("Company admin").check();
  await company.admin.send("POST", `/companies/${company.id}/people/${second.id}/remove`);
  await press(page, "Add person");
  await expect(page.getByText("You can't open that company any more.")).toBeVisible();
  await expect(page.getByText("No estate is open to you now")).toBeVisible();
});

test("a lost answer is checked before anything is offered again", async ({
  page,
  platform,
  estate,
}) => {
  const acme = await addCompany(platform, "Acme Homes");
  const bright = await addCompany(platform, "Bright Estates");
  await acme.appointedBy(estate);
  await open(page, estate.contact.phone, estate, "/company/change");
  await page.getByLabel("Company code").fill(bright.code);
  await press(page, "Find company");
  const isPost = (url: URL) => /\/estate\/company(\/end)?$/.test(url.pathname);
  await page.route(isPost, (route) =>
    route.request().method() === "POST" ? loseAnswer(route) : route.fallback(),
  );
  await press(page, "Replace company");
  await expect(page.getByText("Bright Estates now manages this estate.")).toBeVisible();

  await page.getByRole("link", { name: "Management company" }).click();
  await press(page, "End appointment");
  await press(page, "End appointment");
  await expect(page.getByText("Bright Estates no longer manages this estate.")).toBeVisible();

  await page.getByRole("link", { name: "History" }).click();
  await expect(row(page, "Replaced Acme Homes with Bright Estates")).toHaveCount(1);
  await expect(row(page, "Ended the appointment of Bright Estates")).toHaveCount(1);
});

test("a replacement made on another phone isn't repeated", async ({ page, platform, estate }) => {
  const acme = await addCompany(platform, "Acme Homes");
  await open(page, estate.contact.phone, estate, "/company/change");
  await page.getByLabel("Company code").fill(acme.code);
  await press(page, "Find company");
  await expect(page.getByText("Company to appoint")).toBeVisible();
  await acme.appointedBy(estate);
  await press(page, "Appoint company");
  await expect(
    page.getByRole("heading", { level: 1, name: "Acme Homes manages this estate now" }),
  ).toBeVisible();

  // Typing the code of the company already here says so at once.
  await page.goto(`/e/${estate.id}/company/change`);
  await page.getByLabel("Company code").fill(acme.code);
  await press(page, "Find company");
  await expect(page.getByText("so there is nothing to change")).toBeVisible();
});

test("ten wrong codes stop the contact for an hour", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate, "/company/change");
  const code = page.getByLabel("Company code");
  await code.fill("ZZZZ-ZZZZ");
  await press(page, "Find company");
  await expect(page.getByRole("alert")).toContainText("No company has that code.");
  for (let tries = 1; tries < 10; tries++) {
    await estate.contact
      .send("POST", "/estate/company/check", { code: "ZZZZZZZZ" })
      .catch(() => undefined);
  }
  await press(page, "Find company");
  await expect(page.getByRole("alert")).toContainText("Too many wrong codes.");
  await expect(code).toHaveValue("ZZZZ-ZZZZ");
});

test("the overview and people say who manages through a company", async ({
  page,
  platform,
  estate,
}) => {
  const { contact, manager } = estate;
  await contact.send("DELETE", `/estate/roles/${manager.roleId}`);
  await open(page, contact.phone, estate);
  await expect(page.getByText("This estate has no manager")).toBeVisible();
  const acme = await addCompany(platform, "Acme Homes");
  await acme.appointedBy(estate);
  await page.reload();
  await expect(page.getByText("Acme Homes hasn't chosen anyone yet")).toBeVisible();
  await expect(page.getByText("This estate has no manager")).toHaveCount(0);

  await expect(page.getByText("Until then, it has no manager.")).toBeVisible();

  // Another manager doesn't hide that the company has chosen nobody.
  await contact.giveRole("manager", "Mary Manager", manager.phone);
  await page.reload();
  await expect(page.getByText("Acme Homes hasn't chosen anyone yet")).toBeVisible();
  await expect(page.getByText("Until then, it has no manager.")).toHaveCount(0);

  const phone = testPhone();
  const bola = await acme.addPerson("Bola Worker", { phone });
  await acme.choose(bola.id, estate.id);
  await page.reload();
  await expect(page.getByText("Helping to run this estate")).toBeVisible();
  await expect(page.getByText("hasn't chosen anyone yet")).toHaveCount(0);

  // Two roles of their own and the company's access: only the roles can end here.
  await contact.giveRole("committee", "Bola Worker", phone);
  await contact.giveRole("manager", "Bola Worker", phone);
  await page.goto(`/e/${estate.id}/people`);
  const person = row(page, "Bola Worker");
  await expect(person).toContainText("Manager for Acme Homes");
  await person.getByRole("button", { name: "End all roles" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("still open this estate as a manager for Acme Homes");
  await press(page, "End all roles");
  await expect(page.getByText("Bola Worker's roles have ended.")).toBeVisible();
  await expect(person).toContainText("Manager for Acme Homes");
  await expect(person.getByRole("button")).toHaveText(["Correct name"]);
});

test("the review lists a home kept by someone from a former company", async ({
  page,
  platform,
  estate,
}) => {
  const acme = await addCompany(platform, "Acme Homes");
  const bright = await addCompany(platform, "Bright Estates");
  await acme.appointedBy(estate);
  const phone = testPhone();
  const femi = await acme.addPerson("Femi Former", { phone });
  await acme.choose(femi.id, estate.id);
  const home = await estate.manager.addHome("Flat 9");
  await estate.manager.send("POST", `/estate/homes/${home.id}/occupancies`, {
    version: home.version,
    kind: "tenant",
    person: { fullName: "Femi Former", phone },
  });
  await bright.appointedBy(estate);
  await open(page, estate.contact.phone, estate, "/review-access");
  const kept = row(page, "Femi Former");
  await expect(kept).toContainText("Was a manager for Acme Homes");
  await expect(kept.getByRole("button")).toHaveCount(0);
  await kept.getByRole("link", { name: "Open home Flat 9" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Flat 9" })).toBeVisible();
});

test("only the contact reaches the company pages of an estate", async ({ page, estate }) => {
  await open(page, estate.manager.phone, estate);
  await expect(page.getByText("Start with your homes")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Management company/ })).toHaveCount(0);
  for (const path of ["/company", "/company/change", "/review-access"]) {
    await page.goto(`/e/${estate.id}${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("You can't open this");
  }
});

test("replacing and ending say who really loses access", async ({ page, platform, estate }) => {
  const { contact, manager } = estate;
  const acme = await addCompany(platform, "Acme Homes");
  const bright = await addCompany(platform, "Bright Estates");
  await acme.appointedBy(estate);
  const phone = testPhone();
  const bola = await acme.addPerson("Bola Worker", { phone });
  const femi = await acme.addPerson("Femi Former");
  await acme.choose(bola.id, estate.id);
  await acme.choose(femi.id, estate.id);
  await contact.giveRole("committee", "Bola Worker", phone);
  await open(page, contact.phone, estate, "/company");

  const expectBoth = async (loses: Locator, stays: Locator) => {
    await expect(loses).toContainText("Femi Former");
    await expect(loses).not.toContainText("Bola Worker");
    await expect(stays).toContainText(
      "Bola Worker stops being a manager for Acme Homes, but stays as a committee member.",
    );
    await expect(stays).toContainText("Anyone with a home here can still open it as a resident.");
  };
  const loses = page.getByRole("region", { name: "Loses access straight away" });
  const stays = page.getByRole("region", { name: "Stays until you end it" });
  await press(page, "End appointment");
  await expectBoth(loses, stays);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("The estate still has a manager: Mary Manager.");
  await press(page, "Go back");

  await contact.send("DELETE", `/estate/roles/${manager.roleId}`);
  await page.reload();
  await press(page, "End appointment");
  await expect(dialog).toContainText("The estate will have no manager until you add one");
  await press(page, "Go back");

  await page.getByRole("link", { name: "Replace company" }).click();
  await page.getByLabel("Company code").fill(bright.code);
  await press(page, "Find company");
  await expectBoth(loses, stays);
  await press(page, "Replace company");
  await expect(page.getByText("Ask Bright Estates to choose someone.")).toBeVisible();
  await expect(row(page, "Bola Worker")).toContainText("Committee member");
  await expect(row(page, "Femi Former")).toHaveCount(0);
});
