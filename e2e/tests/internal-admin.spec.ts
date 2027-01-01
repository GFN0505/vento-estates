import { lagosDate } from "@vento-estates/domain";
import {
  codeFor,
  expect,
  expectNoSidewaysScroll,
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

const daysAhead = (days: number) => lagosDate(new Date(Date.now() + days * 86_400_000));

test("a trial change and a corrected name show in the estate as Platform staff", async ({
  page,
  browser,
  platform,
  estate,
}) => {
  await signInAsStaff(page, platform, "operations", "Hidden Helper");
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
  await contact.close();
});

test("electricity is on only when both switches are", async ({ page, platform, estate }) => {
  await signInAsStaff(page, platform, "admin");
  const electricity = page.getByRole("heading", { name: /^Electricity/ });
  await page.goto(`/estates/${estate.id}`);
  await expect(electricity).toHaveText(/Off$/);
  await page.getByRole("button", { name: "Turn on for this estate" }).click();
  await expect(page.getByText("the master switch in Settings is off")).toBeVisible();
  await expect(electricity).toHaveText(/Off$/);

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Turn on master switch" }).click();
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
  await page.getByRole("dialog").getByRole("button", { name: "Block number" }).click();
  await expect(page.getByText(/ is blocked\.$/)).toBeVisible();

  await manager.getByRole("link", { name: "Homes", exact: true }).click();
  await expect(manager.getByText("You've been signed out.")).toBeVisible();
  await manager.getByLabel("Phone number").fill(phone);
  await manager.getByRole("button", { name: "Send code" }).click();
  await expect(manager.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  expect(await codeFor(phone)).toBe(lastCode);

  await page.getByLabel("Phone number to unblock").fill(phone);
  await page.getByRole("button", { name: "Unblock number" }).click();
  await expect(page.getByText(/ is not blocked\.$/)).toBeVisible();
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
  await expect(sections).toHaveText(["Estates", "Settings"]);
  await expect(page.getByRole("link", { name: "Set up estate" })).toHaveCount(0);
  for (const [path, heading] of [
    [`/estates/${estate.id}`, "Trial"],
    ["/settings", "Trial length"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  }
  for (const path of ["/estates/add", "/blocked-numbers", "/staff", "/activity"]) {
    await page.goto(path);
    await expect(page.getByText("You can't open this")).toBeVisible();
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
  await page.getByRole("radio", { name: /^Operations/ }).check();
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByText(`${name} now has the role: operations.`)).toBeVisible();
  await member.reload();
  await expect(member.getByRole("link", { name: "Set up estate" })).toBeVisible();

  await row.getByRole("button", { name: "Remove" }).click();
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
  await page.route("**/api/auth/setup/finish", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await page.getByRole("button", { name: "Set up passkey" }).click();
  await expect(page.getByRole("alert")).toContainText("we can't tell if your passkey was saved");
  await page.getByRole("button", { name: "Set up passkey" }).click();
  await expect(page.getByText("This link doesn't work any more")).toBeVisible();
  await page.getByRole("link", { name: "Go to sign in" }).click();
  await signInWithPasskey(page);
});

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
  await page.getByRole("link", { name: "Set up estate" }).click();
  await page.getByLabel("Estate name").fill("Lantana Close");
  await page.getByLabel("State", { exact: true }).selectOption("Oyo");
  await page.getByLabel("A manager").check();
  await page.getByLabel("contact's full name").fill("Ngozi Contact");
  await page.getByLabel("contact's phone number").fill(testPhone());
  await page.getByRole("button", { name: "Check the details" }).click();
  const save = page.getByRole("button", { name: "Set up estate" });

  await context.setOffline(true);
  await expect(page.getByText(/^No internet\. You can keep typing/)).toBeVisible();
  await save.click();
  await expect(page.getByRole("alert")).toContainText("nothing was saved");
  const reloaded = page.waitForResponse((response) => response.url().endsWith("/api/me"));
  await context.setOffline(false);
  await reloaded;
  expect(sent).toBe(0);

  await page.route("**/api/estates", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await save.click();
  await expect(page.getByRole("alert")).toContainText("You won't get two estates.");
  await page.unroute("**/api/estates");

  // Changing a detail now would hide which one was saved, so the server refuses it.
  await page.getByRole("button", { name: "Change the details" }).click();
  await expect(page.getByLabel("Estate name")).toHaveValue("Lantana Close");
  await page.getByLabel("Estate name").fill("Lantana Road");
  await page.getByRole("button", { name: "Check the details" }).click();
  await save.click();
  await expect(page.getByText("This estate was saved the first time")).toBeVisible();

  await page.goBack();
  await page.getByLabel("Estate name").fill("Lantana Close");
  await page.getByRole("button", { name: "Check the details" }).click();
  await save.click();
  await expect(page.getByText("Lantana Close is set up.")).toBeVisible();
  await page.goto("/estates");
  await expect(page.getByRole("link", { name: /Lantana/ })).toHaveCount(1);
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
