import { expect, open, signIn, test, testPhone } from "../helpers.ts";

test("the contact replaces the manager", async ({ page, browser, estate }) => {
  await estate.manager.addHome("Flat 1");
  const oldManager = await browser.newPage();
  await open(oldManager, estate.manager.phone, estate, "/homes");
  await expect(oldManager.getByRole("link", { name: /Flat 1/ })).toBeVisible();

  const phone = testPhone();
  await open(page, estate.contact.phone, estate, "/people");
  await page.getByRole("link", { name: "Add role" }).click();
  await page.getByLabel("Estate manager").check();
  await page.getByLabel("Full name").fill("Nneka New");
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("button", { name: "Add role" }).click();
  await expect(page.getByText("Nneka New now has the role: Estate manager.")).toBeVisible();

  const people = page.getByRole("list", { name: "People with a role" });
  const old = people.getByRole("listitem").filter({ hasText: "Mary Manager" });
  await old.getByRole("button", { name: "End role" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "End role" }).click();
  await expect(old).toHaveCount(0);

  // The old manager is sent away at the next request, and nothing of the estate stays on screen.
  await oldManager.getByRole("link", { name: "People" }).click();
  await expect(oldManager.getByText("You can't open that estate any more.")).toBeVisible();
  await expect(oldManager.getByText("No estate is open to you now")).toBeVisible();
  await oldManager.close();

  // The new one sees what happened before they came.
  await page.getByRole("button", { name: "Sign out" }).click();
  await open(page, phone, estate, "/history");
  const history = page.getByRole("list", { name: "Changes, newest first" });
  await expect(history.getByText("Added 1 home")).toBeVisible();
  await expect(history.getByText("Set up the estate")).toBeVisible();
});

test("the contact can also be the manager", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate, "/people/add-role");
  await page.getByLabel("Estate manager").check();
  await page.getByLabel("Full name").fill("Chidi Contact");
  await page.getByLabel("Phone number").fill(estate.contact.phone);
  await page.getByRole("button", { name: "Add role" }).click();
  await page.getByRole("link", { name: "Homes", exact: true }).click();
  await expect(page.getByRole("link", { name: "Add homes" })).toBeVisible();
});

test("a name can be corrected", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate, "/people");
  const person = page.getByRole("listitem").filter({ hasText: "Mary Manager" });
  await person.getByRole("button", { name: "Correct name" }).click();
  await page.getByLabel("Full name").fill("Mary Okafor");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Mary Okafor" })).toBeVisible();
});

test("committee can look but not change", async ({ page, estate }) => {
  const phone = testPhone();
  await estate.contact.giveRole("committee", "Kemi Committee", phone);
  const home = await estate.manager.addHome("Flat 1");
  await open(page, phone, estate, `/homes/${home.id}`);
  await expect(page.getByText("Nobody is here now")).toBeVisible();
  await expect(page.getByRole("button", { name: "Rename home" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Add person" })).toHaveCount(0);
  await page.goto(`/e/${estate.id}/homes/add`);
  await expect(page.getByText("You can't open this")).toBeVisible();
});

test("a guard finds nothing here yet", async ({ page, estate }) => {
  const phone = testPhone();
  await estate.manager.giveRole("guard", "Gabriel Guard", phone);
  await signIn(page, phone);
  await page.getByRole("link", { name: /Palm Court/ }).click();
  await expect(page.getByText("Nothing for you here yet")).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
});

test("says so when someone else ended the role first", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate, "/people");
  const person = page.getByRole("listitem").filter({ hasText: "Mary Manager" });
  await person.getByRole("button", { name: "End role" }).click();
  const dialog = page.getByRole("dialog", { name: "End Mary Manager's role as estate manager?" });
  await expect(dialog.getByRole("button", { name: "Go back" })).toBeFocused();
  await estate.contact.send("DELETE", `/estate/roles/${estate.manager.roleId}`);
  await dialog.getByRole("button", { name: "End role" }).click();
  await expect(page.getByText("Someone else already changed this.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(person).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});
