import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { lagosDate } from "@vento-estates/domain";
import { addCompany, expect, expectNoSidewaysScroll, test, testPhone } from "../helpers.ts";
import { inviteDirectly, signInAsStaff } from "../staff-helpers.ts";

const noInternet = (page: Page) => page.getByText(/^No internet\. You can keep typing/);
const staffRow = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name });

/** Sends a request from the page itself, as the person signed in there. */
const sendFrom = (page: Page, method: string, path: string, body: unknown) =>
  page.evaluate(
    async ([method, path, body]) => {
      const answer = await fetch(`/api${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body,
      });
      return answer.status;
    },
    [method, path, JSON.stringify(body)] as const,
  );

test("every screen that loads shows loading, an error with Try again, and no internet", async ({
  page,
  context,
  platform,
  estate,
}) => {
  await signInAsStaff(page, platform, "admin", "Ada States");
  await addCompany(platform, "Loading Homes");
  const link = await inviteDirectly(platform, "support", "Lola Link");
  const screens: [path: string, api: string, loaded: string | RegExp][] = [
    ["/estates", "/me", "Find an estate"],
    ["/estates", "/estates", "Find an estate"],
    [`/estates/${estate.id}`, `/estates/${estate.id}`, /^Trial ends on/],
    ["/companies", "/companies", "Find a company"],
    ["/settings", "/settings", "Electricity master switch"],
    ["/staff", "/staff", "This is you."],
    ["/activity", "/activity", "Set up their passkey"],
    [link, "/auth/setup/start", "This link is for Lola Link"],
  ];
  for (const [path, api, loaded] of screens) {
    await test.step(`${api} on ${path.split("#")[0]}`, async () => {
      const answer = Promise.withResolvers<void>();
      let fails = true;
      const isApi = (url: URL) => url.pathname === `/api${api}`;
      await page.route(isApi, async (route) => {
        if (!fails) return route.fallback();
        await answer.promise;
        const error = { code: "server_error", message: "Something went wrong.", requestId: "" };
        return route.fulfill({ status: 500, json: { error } });
      });
      await page.goto(path);
      // With its heading there, it is the screen that is loading and not the whole site.
      if (api !== "/me") await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText("Loading…")).toBeVisible();
      answer.resolve();
      await expect(page.getByRole("heading", { name: "We couldn't load this" })).toBeVisible();
      fails = false;
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(page.getByText(loaded).first()).toBeVisible();

      await context.setOffline(true);
      await expect(noInternet(page)).toBeVisible();
      await expect(page.getByText(loaded).first()).toBeVisible();
      await context.setOffline(false);
      await expect(noInternet(page)).toHaveCount(0);
      await page.unroute(isApi);
    });
  }
});

test("without internet every form keeps what was typed and sends nothing later", async ({
  page,
  context,
  platform,
  estate,
}) => {
  const active = "Ike Active";
  const waiting = "Wale Waiting";
  await signInAsStaff(await context.newPage(), platform, "support", active);
  await inviteDirectly(platform, "support", waiting);
  await signInAsStaff(page, platform, "admin", "Ada Offline");

  const day = lagosDate(new Date(Date.now() + 100 * 86_400_000));
  const phone = testPhone();
  const dialog = page.getByRole("dialog");
  const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const account = `/estates/${estate.id}`;
  type Form = {
    name: string;
    path: string;
    /** Everything up to the last button. */
    fill: () => Promise<unknown>;
    /** The last button, which is the one that sends. */
    save: string;
    kept: () => Promise<unknown>;
  };
  const forms: Form[] = [
    {
      name: "trial end",
      path: account,
      fill: async () => {
        await press("Change trial end");
        await page.getByLabel("New last day").fill(day);
        await page.getByLabel("We made a mistake").check();
      },
      save: "Save trial end",
      kept: async () => {
        await expect(page.getByLabel("New last day")).toHaveValue(day);
        await expect(page.getByLabel("We made a mistake")).toBeChecked();
      },
    },
    {
      name: "contact's name",
      path: account,
      fill: async () => {
        await press("Correct contact's name");
        await page.getByLabel("Name as the estate sees it now").fill("Chidi Contact");
        await page.getByLabel("Correct full name").fill("Chidi Offline");
      },
      save: "Save name",
      kept: async () => {
        await expect(page.getByLabel("Name as the estate sees it")).toHaveValue("Chidi Contact");
        await expect(page.getByLabel("Correct full name")).toHaveValue("Chidi Offline");
      },
    },
    {
      name: "estate switch",
      path: account,
      fill: () => expect(page.getByRole("heading", { name: /^Electricity/ })).toBeVisible(),
      save: "Turn on for this estate",
      kept: () =>
        expect(page.getByRole("button", { name: "Turn on for this estate" })).toBeVisible(),
    },
    {
      name: "trial length",
      path: "/settings",
      fill: async () => {
        await press("Change trial length");
        await page.getByLabel("Number of days").fill("77");
        await page.getByLabel("For trials that start from").fill(day);
      },
      save: "Save trial length",
      kept: async () => {
        await expect(page.getByLabel("Number of days")).toHaveValue("77");
        await expect(page.getByLabel("For trials that start from")).toHaveValue(day);
      },
    },
    {
      name: "block",
      path: "/blocked-numbers",
      fill: async () => {
        await page.getByLabel("Phone number to block").fill(phone);
        await page.getByLabel("The phone was lost or stolen").check();
        await press("Block number");
        await expect(dialog).toBeVisible();
      },
      save: "Block number",
      kept: async () => {
        await dialog.getByRole("button", { name: "Go back" }).click();
        await expect(page.getByLabel("Phone number to block")).toHaveValue(phone);
        await expect(page.getByLabel("The phone was lost or stolen")).toBeChecked();
      },
    },
    {
      name: "unblock",
      path: "/blocked-numbers",
      fill: () => page.getByLabel("Phone number to unblock").fill(phone),
      save: "Unblock number",
      kept: () => expect(page.getByLabel("Phone number to unblock")).toHaveValue(phone),
    },
    {
      name: "invite",
      path: "/staff",
      fill: async () => {
        await press("Invite staff");
        await page.getByLabel("Full name").fill("Nobody Yet");
        await page.getByRole("radio", { name: /^Finance/ }).check();
      },
      save: "Make the link",
      kept: async () => {
        await expect(page.getByLabel("Full name")).toHaveValue("Nobody Yet");
        await expect(page.getByRole("radio", { name: /^Finance/ })).toBeChecked();
      },
    },
    {
      name: "role",
      path: "/staff",
      fill: async () => {
        await press(`Change role for ${active}`);
        await page.getByRole("radio", { name: /^Finance/ }).check();
      },
      save: "Save role",
      kept: () => expect(page.getByRole("radio", { name: /^Finance/ })).toBeChecked(),
    },
    {
      name: "replace passkey",
      path: "/staff",
      fill: () => press(`Replace passkey for ${active}`),
      save: "Replace passkey",
      kept: () => expect(dialog).toContainText(active),
    },
    {
      name: "new link",
      path: "/staff",
      fill: () => press(`New link for ${waiting}`),
      save: "Make new link",
      kept: () => expect(dialog).toContainText(waiting),
    },
    {
      name: "remove",
      path: "/staff",
      fill: () => press(`Remove ${active}`),
      save: "Remove",
      kept: () => expect(dialog).toContainText(active),
    },
    {
      name: "master switch",
      path: "/settings",
      fill: () => press("Turn on master switch"),
      save: "Turn on master switch",
      kept: () => expect(dialog).toContainText("every estate whose own switch is on"),
    },
  ];
  // Another test turns the master switch on for a moment. Here it always reads as off.
  await page.route("**/api/settings", async (route) => {
    const response = await route.fetch();
    const { settings } = await response.json();
    await route.fulfill({
      response,
      json: { settings: { ...settings, electricity: { on: false } } },
    });
  });

  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(`${request.method()} ${request.url()}`);
  });
  for (const { name, path, fill, save, kept } of forms) {
    await test.step(name, async () => {
      await page.goto(path);
      await fill();
      await context.setOffline(true);
      await expect(noInternet(page)).toHaveCount(1);
      // A dialog comes after the page, which can have a button with the same name.
      await page.getByRole("button", { name: save, exact: true }).last().click();
      await expect(page.getByRole("alert")).toContainText("nothing was saved");
      const reloaded = page.waitForResponse((response) => response.url().endsWith("/api/me"));
      await context.setOffline(false);
      await reloaded;
      await kept();
      expect(sent).toEqual([]);
    });
  }
  // Settings may still be loading again after the last reconnect.
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a session that ends while a form is open leads to Sign in", async ({
  page,
  context,
  platform,
  estate,
}) => {
  await signInAsStaff(page, platform, "operations");
  await page.goto(`/estates/${estate.id}`);
  await page.getByRole("button", { name: "Correct contact's name" }).click();
  await page.getByLabel("Name as the estate sees it now").fill("Chidi Contact");
  await page.getByLabel("Correct full name").fill("Chidi Late");

  const otherTab = await context.newPage();
  await otherTab.goto("/estates");
  await otherTab.getByRole("button", { name: "Sign out" }).click();
  await expect(otherTab.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("You've been signed out.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("two admins change the same role, and a demoted admin's links stop", async ({
  page,
  browser,
  platform,
}) => {
  const target = "Tayo Target";
  await inviteDirectly(platform, "support", target);
  await signInAsStaff(page, platform, "admin", "Ada Stays");
  const other = await browser.newPage();
  await signInAsStaff(other, platform, "admin", "Dele Demoted");

  const guest = "Gift Guest";
  const invite = { id: randomUUID(), fullName: guest, role: "support" };
  expect(await sendFrom(other, "POST", "/staff", invite)).toBe(201);

  await page.goto("/staff");
  await page.getByRole("button", { name: `Change role for ${target}` }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /^Operations/ }).check();

  await other.goto("/staff");
  await other.getByRole("button", { name: `Change role for ${target}` }).click();
  await other.getByRole("radio", { name: /^Finance/ }).check();
  await other.getByRole("button", { name: "Save role" }).click();
  await expect(other.getByText(`${target} now has the role: finance.`)).toBeVisible();

  await dialog.getByRole("button", { name: "Save role" }).click();
  await expect(dialog.getByText("Their role now: Finance")).toBeVisible();
  await expect(dialog.getByRole("radio", { name: /^Operations/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByText(`${target} now has the role: operations.`)).toBeVisible();

  await expect(staffRow(page, guest)).toContainText("Invited");
  await page.getByRole("button", { name: "Change role for Dele Demoted" }).click();
  await dialog.getByRole("radio", { name: /^Support/ }).check();
  await dialog.getByRole("button", { name: "Save role" }).click();
  await expect(staffRow(page, guest)).toContainText("Needs a new link");
  await other.close();
});

test("an estate's switch turns off again, and wrong names run out", async ({
  page,
  platform,
  estate,
}) => {
  await signInAsStaff(page, platform, "operations");
  await page.goto(`/estates/${estate.id}`);
  await page.getByRole("button", { name: "Turn on for this estate" }).click();
  await expect(page.getByText("This estate's electricity switch is on.")).toBeVisible();
  await page.getByRole("button", { name: "Turn off for this estate" }).click();
  await expect(page.getByText("This estate's electricity switch is off.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn on for this estate" })).toBeVisible();

  for (let guess = 1; guess <= 10; guess++) {
    const names = { previousName: `Guess ${guess}`, fullName: "Chidi Okoro" };
    expect(await sendFrom(page, "PATCH", `/estates/${estate.id}/contact-name`, names)).toBe(409);
  }
  await page.getByRole("button", { name: "Correct contact's name" }).click();
  await page.getByLabel("Name as the estate sees it now").fill("Chidi Contact");
  await page.getByLabel("Correct full name").fill("Chidi Okoro");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("alert")).toContainText("Too many wrong names");
  await expect(page.getByLabel("Correct full name")).toHaveValue("Chidi Okoro");
});

test("finds an estate by name and state", async ({ page, platform, estate }) => {
  await signInAsStaff(page, platform, "support");
  const links = page.getByRole("main").getByRole("link");
  const jacaranda = links.filter({ hasText: "Jacaranda Court" });
  await expect(jacaranda).toHaveCount(1);
  const search = page.getByLabel("Find an estate");
  await search.fill(`lagos ${estate.name.toUpperCase()}`);
  await expect(jacaranda).toHaveCount(0);
  await expect(links.filter({ hasText: estate.name }).first()).toBeVisible();
  await search.fill("nowhere at all");
  await expect(page.getByText("No estates match")).toBeVisible();
  await expect(links).toHaveCount(0);
});

test("at 1280px the menu is at the side and nothing scrolls sideways", async ({
  page,
  platform,
  estate,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await signInAsStaff(page, platform, "admin");
  const screens: [path: string, heading: string][] = [
    ["/estates", "Estates"],
    ["/estates/add", "Set up estate"],
    [`/estates/${estate.id}`, estate.name],
    ["/companies", "Companies"],
    ["/companies/add", "Add company"],
    ["/blocked-numbers", "Blocked numbers"],
    ["/settings", "Settings"],
    ["/staff", "Platform staff"],
    ["/activity", "Activity"],
  ];
  for (const [path, heading] of screens) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText("Loading…")).toHaveCount(0);
    await expectNoSidewaysScroll(page);
    const menu = await page.getByRole("navigation", { name: "Sections" }).boundingBox();
    const main = await page.getByRole("main").boundingBox();
    expect((menu?.x ?? 0) + (menu?.width ?? 0)).toBeLessThanOrEqual(main?.x ?? 0);
  }
});
