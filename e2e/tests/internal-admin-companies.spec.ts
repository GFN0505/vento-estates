import type { Page } from "@playwright/test";
import { showCompanyCode } from "@vento-living/domain";
import {
  addCompany,
  expect,
  expectNoSidewaysScroll,
  loseAnswer,
  signIn,
  test,
  testPhone,
} from "../helpers.ts";
import { newEstatePage, signInAsStaff } from "../staff-helpers.ts";

const showLocal = (phone: string) => phone.replace(/^\+234(\d{3})(\d{3})(\d{4})$/, "0$1 $2 $3");
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).last().click();
const row = (page: Page, text: string) => page.getByRole("listitem").filter({ hasText: text });

/** Fills the form in and opens the review. */
async function reviewCompany(page: Page, name: string, phone: string) {
  await page.goto("/companies");
  await page.getByRole("link", { name: "Add company" }).click();
  await page.getByLabel("Company name").fill(name);
  await page.getByLabel("admin's full name").fill("Ada Admin");
  await page.getByLabel("admin's phone number").fill(phone);
  await press(page, "Check the details");
  await expect(page.getByRole("heading", { level: 1, name: "Check the details" })).toBeVisible();
}

async function loseAddAnswer(page: Page) {
  await page.route("**/api/companies", (route) =>
    route.request().method() === "POST" ? loseAnswer(route) : route.fallback(),
  );
  await press(page, "Add company");
  await expect(page.getByRole("alert")).toContainText("You won't get two companies.");
  await page.unroute("**/api/companies");
}

test("a company is added, appointed, staffed and replaced", async ({
  page,
  browser,
  platform,
  estate,
}) => {
  test.slow();
  const adaPhone = testPhone();
  const bolaPhone = testPhone();
  // Companies are shared by every test, so the names are only used once.
  const acme = "Acme Journey";
  const bright = await addCompany(platform, "Bright Journey");

  // We add the company.
  await signInAsStaff(page, platform, "admin", "Sade Setup");
  await page.getByRole("link", { name: "Companies", exact: true }).click();
  await page.getByRole("link", { name: "Add company" }).click();
  await press(page, "Check the details");
  await expect(page.getByRole("alert")).toHaveCount(3);
  await reviewCompany(page, acme, adaPhone);
  await expect(page.getByText(showLocal(adaPhone))).toBeVisible();
  await expectNoSidewaysScroll(page);
  await press(page, "Add company");
  await expect(page.getByText(`${acme} is added. Its code is`)).toBeVisible();
  const listed = await row(page, acme).innerText();
  const code = /Code (\w{4}-\w{4})/.exec(listed)?.[1] ?? "";
  expect(code).not.toBe("");
  await page.getByRole("link", { name: "Activity" }).click();
  await expect(row(page, `Added the company ${acme}`)).toContainText("Sade Setup");

  // Its admin has a company and no estates.
  const ada = await newEstatePage(browser);
  await signIn(ada, adaPhone);
  await expect(ada.getByText("No estate is open to you now")).toHaveCount(0);
  await ada.getByRole("link", { name: new RegExp(acme) }).click();
  await expect(ada.getByText("No estates yet")).toBeVisible();
  await expect(ada.getByText(code)).toBeVisible();

  // The contact appoints it by its code.
  const contact = await newEstatePage(browser);
  await signIn(contact, estate.contact.phone);
  await contact.getByRole("link", { name: /Palm Court/ }).click();
  await contact.getByRole("link", { name: /^Management company/ }).click();
  await contact.getByRole("link", { name: "Appoint a company" }).click();
  await contact.getByLabel("Company code").fill(` ${code.toLowerCase().replace("-", " ")} `);
  await press(contact, "Find company");
  await expect(contact.getByText(acme, { exact: true })).toBeVisible();
  await expect(contact.getByText("Loses access straight away")).toHaveCount(0);
  await press(contact, "Appoint company");
  await expect(contact.getByRole("heading", { level: 1, name: "Review access" })).toBeVisible();
  await expect(contact.getByText(`${acme} now manages this estate.`)).toBeVisible();
  await expect(row(contact, "Mary Manager")).toBeVisible();

  // The admin adds someone and picks the estate.
  await ada.reload();
  await expect(row(ada, "Palm Court")).toContainText("Nobody chosen");
  await ada.getByRole("link", { name: "People", exact: true }).click();
  await ada.getByRole("link", { name: "Add person" }).click();
  await ada.getByLabel("Full name").fill("Bola Worker");
  await ada.getByLabel("Phone number", { exact: true }).fill(bolaPhone);
  await ada.getByLabel("Manage the estates you choose").check();
  await press(ada, "Add person");
  await expect(ada.getByText("Now choose the estates they can open.")).toBeVisible();
  await press(ada, "Give access to Palm Court");
  await expect(ada.getByText("Bola Worker can now open Palm Court.")).toBeVisible();

  // Their manager works in the estate.
  const bola = await newEstatePage(browser);
  await signIn(bola, bolaPhone);
  await expect(bola.getByText("Your company")).toHaveCount(0);
  await bola.getByRole("link", { name: /Palm Court/ }).click();
  await bola.getByRole("link", { name: "Add homes" }).click();
  await bola.getByLabel("Home names").fill("Flat 7");
  await press(bola, "Add 1 home");
  await bola.getByRole("link", { name: "People", exact: true }).click();
  await expect(row(bola, "Bola Worker")).toContainText(`Manager for ${acme}`);
  await expect(row(bola, "Bola Worker").getByRole("button")).toHaveCount(0);
  await bola.getByRole("link", { name: "Add role" }).click();
  await bola.getByLabel("Guard").check();
  await bola.getByLabel("Full name").fill("Gabriel Guard");
  await bola.getByLabel("Phone number", { exact: true }).fill(testPhone());
  await press(bola, "Add role");
  await expect(bola.getByText("Gabriel Guard now has the role: Guard.")).toBeVisible();

  // The contact replaces the company.
  await contact.getByRole("link", { name: "Management company" }).click();
  await expect(contact.getByText("Bola Worker")).toBeVisible();
  await contact.getByRole("link", { name: "Replace company" }).click();
  await contact.getByLabel("Company code").fill(bright.code);
  await press(contact, "Find company");
  await expect(
    contact.getByRole("region", { name: "Loses access straight away" }).getByText("Bola Worker"),
  ).toBeVisible();
  await expect(contact.getByText("Stays until you end it")).toBeVisible();
  await press(contact, "Replace company");
  await expect(contact.getByText("Bright Journey now manages this estate.")).toBeVisible();

  // The old company is out at once.
  await bola.getByRole("link", { name: "Homes", exact: true }).click();
  await expect(bola.getByText("You can't open that estate any more.")).toBeVisible();
  await expect(bola.getByText("No estate is open to you now")).toBeVisible();
  await ada.getByRole("link", { name: "Estates", exact: true }).click();
  await ada.reload();
  await expect(ada.getByText("No estates yet")).toBeVisible();

  // The new one chooses its own manager, who sees what happened before.
  const dayo = await newEstatePage(browser);
  await signIn(dayo, bright.admin.phone);
  await dayo.getByRole("link", { name: /Bright Journey/ }).click();
  await dayo.getByRole("link", { name: "People", exact: true }).click();
  await dayo.getByRole("link", { name: "Choose estates for Ada Admin" }).click();
  await press(dayo, "Give access to Palm Court");
  await expect(dayo.getByText("You can now open Palm Court.")).toBeVisible();
  await dayo.getByRole("link", { name: "Estates", exact: true }).click();
  await dayo.getByRole("link", { name: "Open estate Palm Court" }).click();
  await dayo.getByRole("link", { name: "Homes", exact: true }).click();
  await expect(dayo.getByRole("link", { name: /Flat 7/ })).toBeVisible();
  await dayo.getByRole("link", { name: "History" }).click();
  await expect(row(dayo, "Added 1 home")).toContainText("Bola Worker");
  await expect(row(dayo, `Replaced ${acme} with Bright Journey`)).toContainText("Chidi Contact");
  await expect(row(dayo, `Chose Bola Worker as a manager for ${acme}`)).toContainText(`${acme},`);
  await expect(row(dayo, `Appointed ${acme} to manage the estate`)).toHaveCount(1);

  // The guard the old company added stays until the contact ends the role.
  const guard = row(contact, "Gabriel Guard");
  await expect(guard).toContainText(`when ${acme} managed the estate`);
  await guard.getByRole("button", { name: "End role" }).click();
  await press(contact, "End role");
  await expect(contact.getByText("Gabriel Guard's role as guard has ended.")).toBeVisible();
  await expect(guard).toHaveCount(0);
  for (const other of [ada, contact, bola, dayo]) await other.close();
});

test("adding a company survives no internet, a double tap and a lost answer", async ({
  page,
  context,
  platform,
}) => {
  await signInAsStaff(page, platform, "operations");
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(request.url());
  });
  await reviewCompany(page, "Lantana Lost", testPhone());
  await context.setOffline(true);
  await expect(page.getByText(/^No internet\. You can keep typing/)).toBeVisible();
  await press(page, "Add company");
  await expect(page.getByRole("alert")).toContainText("nothing was saved");
  const reloaded = page.waitForResponse((response) => response.url().endsWith("/api/me"));
  await context.setOffline(false);
  await reloaded;
  expect(sent).toEqual([]);
  await press(page, "Change the details");
  await expect(page.getByLabel("Company name")).toHaveValue("Lantana Lost");
  await press(page, "Check the details");

  await loseAddAnswer(page);
  await expect(page.getByRole("button", { name: "Change the details" })).toHaveCount(0);
  sent.length = 0;
  await page.getByRole("button", { name: "Add company" }).dblclick();
  await expect(page.getByText("Lantana Lost is added.")).toBeVisible();
  expect(sent).toHaveLength(1);
  await page.getByLabel("Find a company").fill("lantana lost");
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
});

test("a number changed after a lost answer is never shown as the company's saved one", async ({
  page,
  platform,
}) => {
  const saved = testPhone();
  const later = testPhone();
  await signInAsStaff(page, platform, "operations");
  await reviewCompany(page, "Hibiscus Homes", saved);
  await loseAddAnswer(page);
  await page.goBack();
  await page.getByLabel("admin's phone number").fill(later);
  await press(page, "Check the details");
  await press(page, "Add company");
  await expect(page.getByRole("heading", { name: "This company is already saved" })).toBeFocused();
  await expect(page.getByText(showLocal(saved))).toBeVisible();
  await expect(page.getByText(showLocal(later))).toHaveCount(0);
  await expect(page.getByText("Don't give out the first company's code.")).toBeVisible();
});

test("companies are found by name or code, and the empty list says so", async ({
  page,
  platform,
}) => {
  const long = "Oluwaseun-Adebayo".repeat(5);
  const { code } = await addCompany(platform, long);
  await signInAsStaff(page, platform, "support");
  await page.getByRole("link", { name: "Companies", exact: true }).click();
  await expect(page.getByRole("link", { name: "Add company" })).toHaveCount(0);
  const search = page.getByLabel("Find a company");
  await search.fill(showCompanyCode(code).toLowerCase());
  await expect(page.getByRole("main").getByRole("listitem")).toHaveText([new RegExp(long)]);
  await expectNoSidewaysScroll(page);
  await search.fill("nothing like this");
  await expect(page.getByText("No companies match")).toBeVisible();
  await page.route("**/api/companies", (route) => route.fulfill({ json: { companies: [] } }));
  await page.reload();
  await expect(page.getByText("No companies yet")).toBeVisible();
});
