import type { Page } from "@playwright/test";
import { lagosDate } from "@vento-estates/domain";
import {
  codeFor,
  expect,
  expectNoSidewaysScroll,
  loseAnswer,
  open,
  signIn,
  test,
  testPhone,
} from "../helpers.ts";
import {
  addPasskeyDevice,
  inviteDirectly,
  newEstatePage,
  signInAsStaff,
  signInWithPasskey,
} from "../staff-helpers.ts";

const showLocal = (phone: string) => phone.replace(/^\+234(\d{3})(\d{3})(\d{4})$/, "0$1 $2 $3");

const daysAhead = (days: number) => lagosDate(new Date(Date.now() + days * 86_400_000));

test("a trial change and a corrected name show in the estate as Platform staff", async ({
  page,
  browser,
  platform,
  estate,
}) => {
  await signInAsStaff(page, platform, "admin", "Hidden Helper");
  await page.goto(`/estates/${estate.id}`);

  await page.getByRole("button", { name: "Change trial end" }).click();
  await page.getByLabel("New last day").fill(daysAhead(60));
  await page.getByRole("button", { name: "Save trial end" }).click();
  await expect(page.getByText("Choose a reason.")).toBeVisible();
  await page.getByLabel("The estate asked").check();
  await page.getByRole("button", { name: "Save trial end" }).click();
  await expect(page.getByText(/^The trial's last day is now/)).toBeVisible();

  await page.getByRole("button", { name: "Correct contact's name" }).click();
  await page.getByLabel("Name as the estate sees it now").fill("Chidi Wrong");
  await page.getByLabel("Correct full name").fill("Chidi  Wrong ");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("alert")).toContainText("the same as the name now");
  await page.getByLabel("Correct full name").fill("Chidi Okoro");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("alert")).toContainText("Nothing was changed");
  await expect(page.getByLabel("Correct full name")).toHaveValue("Chidi Okoro");
  await page.getByLabel("Name as the estate sees it now").fill("Chidi Contact");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("The contact's name is now Chidi Okoro.")).toBeVisible();

  const contact = await newEstatePage(browser);
  await open(contact, estate.contact.phone, estate);
  await expect(contact.getByText(/^Trial ends on/)).toBeVisible();
  await contact.getByRole("link", { name: "History" }).click();
  const entries = contact.getByRole("listitem");
  const trial = entries.filter({ hasText: "Changed the trial's last day" });
  await expect(trial).toHaveCount(1);
  await expect(trial).toContainText("Reason: the estate asked");
  await expect(trial).toContainText("Platform staff");
  await expect(entries.filter({ hasText: "Corrected the name of Chidi Okoro" })).toContainText(
    "Platform staff",
  );
  await expect(contact.getByText("Hidden Helper")).toHaveCount(0);
  await expect(contact.getByText(/wrong name/)).toHaveCount(0);

  // Only our own record has the wrong guess.
  await page.getByRole("link", { name: "Activity" }).click();
  const guess = page.getByRole("listitem").filter({ hasText: "Gave a wrong name for the contact" });
  await expect(guess.filter({ hasText: "Hidden Helper" })).toHaveCount(1);
  await contact.close();
});

test("electricity is on only when both switches are", async ({ page, platform, estate }) => {
  await signInAsStaff(page, platform, "admin");
  const electricity = page.getByRole("heading", { name: /^Electricity/ });
  await page.goto(`/estates/${estate.id}`);
  await expect(electricity).toHaveText(/Off$/);
  await page.getByRole("button", { name: "Turn on for this estate" }).click();
  await expect(page.getByText("Electricity stays off until an admin turns on")).toBeVisible();
  await expect(electricity).toHaveText(/Off$/);

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Turn on master switch" }).click();
  const ask = page.getByRole("dialog");
  await expect(ask).toContainText("every estate whose own switch is on");
  await ask.getByRole("button", { name: "Turn on master switch" }).click();
  await expect(page.getByText("The electricity master switch is on.")).toBeVisible();
  await page.goto(`/estates/${estate.id}`);
  await expect(electricity).toHaveText(/On$/);

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Turn off for every estate" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn off for every estate" }).click();
  await expect(page.getByText("The electricity master switch is off.")).toBeVisible();
  await page.goto(`/estates/${estate.id}`);
  await expect(electricity).toHaveText(/Off$/);
});

test("a new trial length is saved for later and today's stays", async ({ page, platform }) => {
  await signInAsStaff(page, platform, "admin");
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Change trial length" }).click();
  await page.getByLabel("Number of days").fill("45");
  await page.getByLabel("For trials that start from").fill(daysAhead(90));
  await page.getByRole("button", { name: "Save trial length" }).click();
  await expect(page.getByText(/will last 45 days\.$/)).toBeVisible();
  const lengths = page.getByRole("list", { name: "Trial length" }).getByRole("listitem");
  await expect(lengths.filter({ hasText: "Now" })).toContainText("30 days");
  await expect(lengths.filter({ hasText: "Later" })).toContainText("45 days");
});

test("blocking a number signs it out and unblocking needs a new sign-in", async ({
  page,
  browser,
  platform,
  estate,
}) => {
  const { phone } = estate.manager;
  const manager = await newEstatePage(browser);
  await open(manager, phone, estate);
  await expect(manager.getByText("Start with your homes")).toBeVisible();
  const lastCode = await codeFor(phone);

  await signInAsStaff(page, platform, "operations");
  await page.getByRole("link", { name: "Blocked numbers" }).click();
  await page.getByLabel("Phone number to block").fill(phone);
  await page.getByLabel("The phone was lost or stolen").check();
  await page.getByRole("button", { name: "Block number", exact: true }).click();
  const ask = page.getByRole("dialog");
  await page.route("**/api/phones/block", loseAnswer);
  await ask.getByRole("button", { name: "Block number" }).click();
  await expect(ask.getByRole("alert")).toContainText("Block it again. Doing it twice is safe.");
  await page.unroute("**/api/phones/block");
  await ask.getByRole("button", { name: "Block number" }).click();
  await expect(page.getByText(/ is blocked\.$/)).toBeVisible();

  await manager.getByRole("link", { name: "Homes", exact: true }).click();
  await expect(manager.getByText("You've been signed out.")).toBeVisible();
  await manager.getByLabel("Phone number").fill(phone);
  await manager.getByRole("button", { name: "Send code" }).click();
  await expect(manager.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  expect(await codeFor(phone)).toBe(lastCode);

  await page.getByLabel("Phone number to unblock").fill(phone);
  await page.getByRole("button", { name: "Unblock number" }).click();
  await expect(page.getByText(/ is not blocked\.$/)).toBeInViewport();
  await expect(page.getByText(/ is blocked\.$/)).toHaveCount(0);
  await manager.goto("/estates");
  await expect(manager.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await signIn(manager, phone);
  await manager.close();
});

test("support can look but not change, on the site and on the server", async ({
  page,
  platform,
  estate,
}) => {
  await signInAsStaff(page, platform, "support");
  const sections = page.getByRole("navigation", { name: "Sections" }).getByRole("link");
  await expect(sections).toHaveText(["Estates", "Companies", "Settings"]);
  await expect(page.getByRole("link", { name: "Set up estate" })).toHaveCount(0);
  for (const [path, heading] of [
    [`/estates/${estate.id}`, "Trial"],
    ["/companies", "Companies"],
    ["/settings", "Trial length"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  }
  for (const path of [
    "/estates/add",
    "/companies/add",
    "/blocked-numbers",
    "/staff",
    "/activity",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("You can't open this");
    await expect(page.getByRole("link", { name: "Go to estates" })).toBeVisible();
  }
  const refused = await page.evaluate(async (phone) => {
    const answer = await fetch("/api/phones/block", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone, reason: "lost_phone" }),
    });
    return answer.status;
  }, estate.manager.phone);
  expect(refused).toBe(403);
});

test("an admin changes a role, then removes the person", async ({ page, browser, platform }) => {
  const name = "Remi Removed";
  const member = await browser.newPage();
  await signInAsStaff(member, platform, "support", name);
  await signInAsStaff(page, platform, "admin", "Ada Self");
  await page.getByRole("link", { name: "Staff", exact: true }).click();
  const people = page.getByRole("listitem");
  const me = people.filter({ hasText: "This is you." });
  await expect(me).toContainText("Ada Self");
  await expect(me.getByRole("button")).toHaveCount(0);

  const row = people.filter({ hasText: name });
  await row.getByRole("button", { name: "Change role" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: /^Support/ })).toBeFocused();
  const warning = dialog.getByText("Admins can do everything here, including adding");
  await expect(warning).toHaveCount(0);
  await dialog.getByRole("radio", { name: /^Admin/ }).check();
  await expect(warning).toBeVisible();
  await dialog.getByRole("radio", { name: /^Operations/ }).check();
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByText(`${name} now has the role: operations.`)).toBeVisible();
  await member.reload();
  await expect(member.getByRole("link", { name: "Set up estate" })).toBeVisible();

  await row.getByRole("button", { name: `Remove ${name}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText(`${name} was removed.`)).toBeVisible();
  await member.getByRole("link", { name: "Settings" }).click();
  await expect(member.getByText("You've been signed out.")).toBeVisible();
  await member.getByRole("button", { name: "Sign in with passkey" }).click();
  await expect(member.getByRole("alert")).toBeVisible();
  await expect(member.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await member.close();
});

test("a lost answer at the end of passkey set-up still lets them sign in", async ({
  page,
  platform,
}) => {
  const link = await inviteDirectly(platform, "support", "Lara Lost");
  await addPasskeyDevice(page);
  await page.goto(link);
  await expect(page.getByText("This link is for Lara Lost")).toBeVisible();
  await page.route("**/api/auth/setup/finish", loseAnswer);
  await page.getByRole("button", { name: "Set up passkey" }).click();
  await expect(page.getByRole("alert")).toContainText("we can't tell if your passkey was saved");
  await page.getByRole("button", { name: "Set up passkey" }).click();
  await expect(page.getByText("This link doesn't work any more")).toBeVisible();
  await page.getByRole("link", { name: "Go to sign in" }).click();
  await signInWithPasskey(page);
});

/** Fills the form in and opens the review. */
async function reviewEstate(page: Page, name: string, phone: string) {
  await page.getByRole("link", { name: "Set up estate" }).click();
  await page.getByLabel("Estate name").fill(name);
  await page.getByLabel("State", { exact: true }).selectOption("Oyo");
  await page.getByLabel("A manager").check();
  await page.getByLabel("contact's full name").fill("Ngozi Contact");
  await page.getByLabel("contact's phone number").fill(phone);
  await page.getByRole("button", { name: "Check the details" }).click();
  await expect(page.getByText(showLocal(phone))).toBeVisible();
}

async function loseSetUpAnswer(page: Page) {
  await page.route("**/api/estates", (route) =>
    route.request().method() === "POST" ? loseAnswer(route) : route.fallback(),
  );
  await page.getByRole("button", { name: "Set up estate" }).click();
  await expect(page.getByRole("alert")).toContainText("You won't get two estates.");
  await page.unroute("**/api/estates");
}

test("setting up an estate survives no internet and a lost answer", async ({
  page,
  context,
  platform,
}) => {
  await signInAsStaff(page, platform, "operations");
  let sent = 0;
  page.on("request", (request) => {
    if (request.method() !== "GET") sent++;
  });
  await reviewEstate(page, "Lantana Close", testPhone());
  const save = page.getByRole("button", { name: "Set up estate" });

  await context.setOffline(true);
  await expect(page.getByText(/^No internet\. You can keep typing/)).toBeVisible();
  await save.click();
  await expect(page.getByRole("alert")).toContainText("nothing was saved");
  const reloaded = page.waitForResponse((response) => response.url().endsWith("/api/me"));
  await context.setOffline(false);
  await reloaded;
  expect(sent).toBe(0);

  // Nothing was sent, so the details can still change.
  await page.getByRole("button", { name: "Change the details" }).click();
  await expect(page.getByLabel("Estate name")).toHaveValue("Lantana Close");
  await page.getByRole("button", { name: "Check the details" }).click();

  await loseSetUpAnswer(page);
  await expect(page.getByRole("button", { name: "Change the details" })).toHaveCount(0);
  await save.click();
  await expect(page.getByText("Lantana Close is set up.")).toBeVisible();
  await page.goto("/estates");
  await expect(page.getByRole("link", { name: /Lantana Close/ })).toHaveCount(1);
});

test("a number changed after a lost answer is never shown as the saved one", async ({
  page,
  platform,
}) => {
  const saved = testPhone();
  const later = testPhone();
  await signInAsStaff(page, platform, "operations");
  await reviewEstate(page, "Hibiscus Road", saved);
  await loseSetUpAnswer(page);

  await page.goBack();
  await page.getByLabel("contact's phone number").fill(later);
  await page.getByRole("button", { name: "Check the details" }).click();
  await page.getByRole("button", { name: "Set up estate" }).click();
  await expect(page.getByRole("heading", { name: "This estate is already saved" })).toBeFocused();
  await expect(page.getByText(showLocal(saved))).toBeVisible();
  await expect(page.getByText(showLocal(later))).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Set up estate" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Go to Blocked numbers" })).toBeVisible();
  await page.getByRole("link", { name: "Open the estate" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Hibiscus Road" })).toBeVisible();
});

test("a lost answer to a corrected name is never called unchanged", async ({
  page,
  platform,
  estate,
}) => {
  await signInAsStaff(page, platform, "operations");
  await page.goto(`/estates/${estate.id}`);
  await page.getByRole("button", { name: "Correct contact's name" }).click();
  await page.getByLabel("Name as the estate sees it now").fill("Chidi Contact");
  await page.getByLabel("Correct full name").fill("Chidi Okoro");
  await page.route("**/contact-name", loseAnswer);
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("alert")).toContainText("we can't tell if this was saved");
  await page.unroute("**/contact-name");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("alert")).toContainText("Your first try may have worked");
  await expect(page.getByRole("alert")).not.toContainText("Nothing was changed");
});

test("a new link replaces a passkey, and isn't lost by accident", async ({
  page,
  context,
  browser,
  platform,
}) => {
  const name = "Pat Passkey";
  const member = await browser.newPage();
  await signInAsStaff(member, platform, "support", name);
  await signInAsStaff(page, platform, "admin");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const staff = page.getByRole("link", { name: "Staff", exact: true });
  await staff.click();
  const ask = page.getByRole("dialog");
  await page.getByRole("button", { name: `Replace passkey for ${name}` }).click();
  await ask.getByRole("button", { name: "Replace passkey" }).click();
  const link = page.getByLabel("Set-up link");
  const first = await link.inputValue();

  // The passkey stopped at once.
  await member.getByRole("link", { name: "Settings" }).click();
  await expect(member.getByText("You've been signed out.")).toBeVisible();

  // Both ways out ask first, until the link is copied.
  await staff.click();
  await expect(ask).toContainText("We can't show it again.");
  await ask.getByRole("button", { name: "Go back" }).click();
  await expect(link).toHaveValue(first);
  await page.getByRole("button", { name: "Done" }).click();
  await ask.getByRole("button", { name: "Leave without copying" }).click();

  await page.getByRole("button", { name: `New link for ${name}` }).click();
  await ask.getByRole("button", { name: "Make new link" }).click();
  await expect(link).not.toHaveValue(first);
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Link copied.")).toBeVisible();
  const second = await page.evaluate(() => navigator.clipboard.readText());
  await staff.click();
  await expect(page.getByRole("button", { name: `New link for ${name}` })).toBeVisible();
  await expect(link).toHaveCount(0);

  await member.goto(first);
  await expect(member.getByText("This link doesn't work any more")).toBeVisible();
  await member.goto(second);
  await member.getByRole("button", { name: "Set up passkey" }).click();
  await expect(member.getByText("Your passkey is saved.")).toBeVisible();
  await signInWithPasskey(member);
  await member.close();
});

test("shows loading, an error with Try again, and the empty state", async ({ page, platform }) => {
  await signInAsStaff(page, platform, "operations");
  let answer: "wait" | "fail" | "empty" = "wait";
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/estates", async (route) => {
    if (answer === "wait") await released;
    // Other tests add estates to the same list, so the empty answer is made here.
    return answer === "empty"
      ? route.fulfill({ json: { estates: [] } })
      : route.fulfill({ status: 502, body: "" });
  });
  await page.reload();
  await expect(page.getByText("Loading…")).toBeVisible();
  answer = "fail";
  release();
  await expect(page.getByText("We couldn't load this")).toBeVisible();
  answer = "empty";
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No estates yet")).toBeVisible();
});

test("no screen scrolls sideways at 360px, even with long names", async ({
  page,
  platform,
  estate,
}) => {
  const long = "Oluwaseun-Adebayo".repeat(5);
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: "Sign in with passkey" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.goto(await inviteDirectly(platform, "admin", long));
  await expect(page.getByText(long)).toBeVisible();
  await expectNoSidewaysScroll(page);

  await signInAsStaff(page, platform, "admin", long);
  const screens: [path: string, heading: string][] = [
    ["/estates", "Estates"],
    ["/estates/add", "Set up estate"],
    [`/estates/${estate.id}`, "Palm Court"],
    ["/companies", "Companies"],
    ["/companies/add", "Add company"],
    ["/blocked-numbers", "Blocked numbers"],
    ["/settings", "Settings"],
    ["/staff", "Platform staff"],
    ["/activity", "Activity"],
    ["/nowhere", "We couldn't find that page"],
  ];
  for (const [path, heading] of screens) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText("Loading…")).toHaveCount(0);
    await expectNoSidewaysScroll(page);
  }

  await page.goto("/estates/add");
  await page.getByLabel("Estate name").fill(long);
  await page.getByLabel("State", { exact: true }).selectOption("Lagos");
  await page.getByLabel("A manager").check();
  await page.getByLabel("contact's full name").fill(long);
  await page.getByLabel("contact's phone number").fill(testPhone());
  await page.getByRole("button", { name: "Check the details" }).click();
  await expect(page.getByRole("heading", { name: "Check the details" })).toBeVisible();
  await expectNoSidewaysScroll(page);

  await page.goto("/staff");
  await page.getByRole("button", { name: "Invite staff" }).click();
  await page.getByLabel("Full name").fill(long);
  await page.getByRole("radio", { name: /^Finance/ }).check();
  await page.getByRole("button", { name: "Make the link" }).click();
  await expect(page.getByLabel("Set-up link")).toBeVisible();
  await expectNoSidewaysScroll(page);
});
