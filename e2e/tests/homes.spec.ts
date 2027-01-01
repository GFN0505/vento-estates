import type { HomeAnswer, HomeList } from "@vento-living/contracts";
import { lagosDate } from "@vento-living/domain";
import { expect, open, type TestEstate, test, testPhone } from "../helpers.ts";

/** A home with a tenant, Tola Tenant, and one household member, Hauwa Household. */
async function homeWithTenant({ manager }: TestEstate) {
  const { id, version } = await manager.addHome("Block A, Flat 2");
  const path = `/estate/homes/${id}/occupancies`;
  const { home } = await manager.send<HomeAnswer>("POST", path, {
    version,
    kind: "tenant",
    person: { fullName: "Tola Tenant", phone: testPhone() },
  });
  const added = await manager.send<HomeAnswer>("POST", path, {
    version: home.version,
    kind: "household",
    underId: home.current[0]?.id,
    person: { fullName: "Hauwa Household", phone: testPhone() },
  });
  return added.home;
}

test("names repeated homes, saves none, then saves the fixed list", async ({ page, estate }) => {
  await estate.manager.addHome("Flat 50");
  await open(page, estate.manager.phone, estate, "/homes/add");
  const names = Array.from({ length: 48 }, (_, i) => `Flat ${i + 1}`);
  const list = page.getByLabel("Home names");
  await list.fill([...names, "flat  7", "FLAT 50"].join("\n"));
  await page.getByRole("button", { name: "Add 50 homes" }).click();

  const problem = page.getByRole("alert");
  await expect(problem).toContainText("Nothing was saved");
  await expect(problem.getByText(/^flat 7$/i)).toBeVisible();
  await expect(problem.getByText(/^flat 50$/i)).toBeVisible();
  const before = await estate.manager.send<HomeList>("GET", "/estate/homes");
  expect(before.homes).toHaveLength(1);

  await list.fill(names.join("\n"));
  await page.getByRole("button", { name: "Add 48 homes" }).click();
  await expect(page.getByText("48 homes added.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Homes" }).getByRole("listitem")).toHaveCount(49);

  await page.getByLabel("Find a home").fill("flat 48");
  await expect(page.getByRole("list", { name: "Homes" }).getByRole("listitem")).toHaveCount(1);
});

test("adds an owner, and asks when the number is saved under another name", async ({
  page,
  estate,
}) => {
  const home = await estate.manager.addHome("Block A, Flat 2");
  await open(page, estate.manager.phone, estate, `/homes/${home.id}`);
  await page.getByRole("link", { name: "Add person" }).click();
  await page.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByText("Choose how this person is linked to the home.")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Owner/ })).toBeFocused();

  await page.getByRole("radio", { name: /^Owner/ }).check();
  await page.getByLabel("No, lives elsewhere").check();
  await page.getByLabel("Full name").fill("Mary Manger");
  await page.getByLabel("Phone number").fill(estate.manager.phone);
  await page.getByRole("button", { name: "Add person" }).click();

  const question = page.getByRole("dialog", { name: "This number belongs to Mary Manager." });
  await question.getByRole("button", { name: "Change the details" }).click();
  await expect(page.getByLabel("Full name")).toHaveValue("Mary Manger");

  await page.getByRole("button", { name: "Add person" }).click();
  await question.getByRole("button", { name: "Add Mary Manager" }).click();
  await expect(page.getByText("Mary Manager was added.")).toBeVisible();
  const people = page.getByRole("list", { name: "People now" });
  await expect(people.getByRole("listitem")).toContainText("Owner, lives elsewhere");
  await page.reload();
  await expect(people).toBeVisible();
  await expect(page.getByText("Mary Manager was added.")).toHaveCount(0);
});

test("changes where the owner lives, renames the home, and ends ownership", async ({
  page,
  estate,
}) => {
  const { id, version } = await estate.manager.addHome("Flat 1");
  await estate.manager.send("POST", `/estate/homes/${id}/occupancies`, {
    version,
    kind: "owner",
    livesHere: false,
    person: { fullName: "Ola Owner", phone: testPhone() },
  });
  await open(page, estate.manager.phone, estate, `/homes/${id}`);
  const owner = page.getByRole("list", { name: "People now" }).getByRole("listitem");

  await owner.getByRole("button", { name: "Change to lives here" }).click();
  await page.getByRole("button", { name: "Save: lives here" }).click();
  await expect(owner).toContainText("Owner, lives here");
  // The button that opened the dialog has gone, so the heading has focus.
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await owner.getByRole("link", { name: "Move out" }).click();
  await expect(page.getByText("This also ends their ownership record here")).toBeVisible();
  await page.getByRole("link", { name: "Go back" }).click();

  await owner.getByRole("button", { name: "Change to lives elsewhere" }).click();
  await page.getByRole("button", { name: "Save: lives elsewhere" }).click();
  await expect(owner).toContainText("Owner, lives elsewhere");

  const rename = page.getByRole("button", { name: "Rename home" });
  await rename.click();
  await page.getByLabel("Home name").fill("Flat One");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Flat One" })).toBeVisible();
  await expect(page.getByText("This home is now called Flat One.")).toBeVisible();
  await expect(rename).toBeFocused();

  await owner.getByRole("link", { name: "End ownership" }).click();
  await page.getByRole("radio", { name: /^Now/ }).check();
  await page.getByRole("button", { name: "End ownership now" }).click();
  const confirm = page.getByRole("dialog", { name: "End Ola Owner's ownership of Flat One?" });
  await expect(confirm.getByRole("button", { name: "Go back" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole("button", { name: "End ownership now" })).toBeFocused();
  await page.getByRole("button", { name: "End ownership now" }).click();
  await confirm.getByRole("button", { name: "End ownership now" }).click();
  await expect(page.getByText("Ola Owner's ownership has ended.")).toBeVisible();
});

test("sets and cancels a last day, then ends access for the whole household", async ({
  page,
  estate,
}) => {
  const home = await homeWithTenant(estate);
  await open(page, estate.manager.phone, estate, `/homes/${home.id}`);
  const now = page.getByRole("list", { name: "People now" });
  const tenant = now.getByRole("listitem").filter({ hasText: "Main tenant" });

  await tenant.getByRole("link", { name: "Move out" }).click();
  await page.getByLabel("At the end of a day you choose").check();
  await page.getByLabel("Last day").fill(lagosDate(new Date(Date.now() + 5 * 86_400_000)));
  await page.getByRole("button", { name: "Save last day" }).click();
  await expect(now.getByText(/^Last day/)).toHaveCount(2);

  // A later day for a household member can't outlast the tenant, and the screen must say so.
  const tenantLeaves = await tenant.getByText(/^Last day/).innerText();
  const member = now.getByRole("listitem").filter({ hasText: "Household of" });
  await member.getByRole("link", { name: "Move out" }).click();
  await page.getByLabel("At the end of a day you choose").check();
  await page.getByLabel("Last day").fill(lagosDate(new Date(Date.now() + 9 * 86_400_000)));
  await page.getByRole("button", { name: "Save last day" }).click();
  await expect(
    page.getByText(
      `Hauwa Household's ${tenantLeaves.replace("Last day", "last day is")}, because Tola Tenant leaves then.`,
    ),
  ).toBeVisible();

  await tenant.getByRole("button", { name: "Cancel move-out" }).click();
  await expect(page.getByText("Tola Tenant is no longer moving out.")).toBeVisible();
  await expect(tenant.getByText(/^Last day/)).toHaveCount(0);
  // The household member keeps the day chosen for them.
  await expect(member.getByText(/^Last day/)).toHaveCount(1);

  await tenant.getByRole("link", { name: "Move out" }).click();
  await page.getByRole("radio", { name: /^Now/ }).check();
  await page.getByRole("button", { name: "End access now" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText("also for Hauwa Household");
  await confirm.getByRole("button", { name: "End access now" }).click();
  await expect(page.getByText("Nobody is here now")).toBeVisible();
  const past = page.getByRole("list", { name: "Past people" });
  await expect(past.getByRole("listitem")).toHaveCount(2);

  await page.getByRole("button", { name: "Archive home" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive home" }).click();
  await expect(page.getByText(/This home was archived on/)).toBeVisible();
  await expect(past.getByRole("listitem")).toHaveCount(2);

  await page.getByRole("link", { name: "History" }).click();
  const history = page.getByRole("list", { name: "Changes, newest first" });
  await expect(
    history.getByText(`Ended Tola Tenant's access to ${home.label}, with 1 household member`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(history.getByText(/^Set Tola Tenant's last day at /)).toHaveCount(1);
});

test("says so when someone else changed the home first, and keeps what was typed", async ({
  page,
  estate,
}) => {
  const home = await estate.manager.addHome("Flat 1");
  await open(page, estate.manager.phone, estate, `/homes/${home.id}/add-person`);
  await page.getByRole("radio", { name: /^Main tenant/ }).check();
  await page.getByLabel("Full name").fill("Tola Tenant");
  await page.getByLabel("Phone number").fill(testPhone());
  await estate.manager.send("PATCH", `/estate/homes/${home.id}`, {
    version: home.version,
    label: "Flat One",
  });

  await page.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByRole("alert")).toContainText("Someone changed this first");
  await expect(page.getByRole("link", { name: "Flat One" })).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("Tola Tenant");
  await page.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByText("Tola Tenant was added.")).toBeVisible();
});

test("a double tap adds one person", async ({ page, estate }) => {
  const home = await estate.manager.addHome("Flat 1");
  await open(page, estate.manager.phone, estate, `/homes/${home.id}/add-person`);
  let sent = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/occupancies")) sent++;
  });
  await page.getByRole("radio", { name: /^Main tenant/ }).check();
  await page.getByLabel("Full name").fill("Tola Tenant");
  await page.getByLabel("Phone number").fill(testPhone());
  await page.getByRole("button", { name: "Add person" }).dblclick();
  await expect(page.getByText("Tola Tenant was added.")).toBeVisible();
  expect(sent).toBe(1);
});
