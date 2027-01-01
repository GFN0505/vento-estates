import type { Page, Request } from "@playwright/test";
import {
  acme,
  ada,
  answers,
  bola,
  bright,
  companyId,
  memberId,
  mockReads,
  refuse,
} from "../company-mocks.ts";
import { expect, expectNoSidewaysScroll, open, signIn, test } from "../helpers.ts";

const noInternet = (page: Page) => page.getByText(/^No internet\. You can keep typing/);
const press = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true }).last().click();

/** Every new screen. `api` is the request it waits for, and `loaded` is only there afterwards. */
const screens = (
  estateId: string,
): { path: string; api: string; loaded: string | RegExp; heading: string | RegExp }[] => [
  {
    path: `/e/${estateId}/company`,
    api: "/estate/company",
    loaded: "Acme Homes",
    heading: "Management company",
  },
  {
    path: `/e/${estateId}/company/change`,
    api: "/estate/company",
    loaded: "Company code",
    heading: "Replace Acme Homes",
  },
  {
    path: `/e/${estateId}/review-access`,
    api: "/estate/access-review",
    loaded: "Gabriel Guard",
    heading: "Review access",
  },
  {
    path: `/c/${companyId}`,
    api: `/companies/${companyId}/estates`,
    loaded: "ABCD-2345",
    heading: "Estates",
  },
  {
    path: `/c/${companyId}/people`,
    api: `/companies/${companyId}/people`,
    loaded: "Bola Worker",
    heading: "People",
  },
  {
    path: `/c/${companyId}/people/add`,
    api: `/companies/${companyId}/estates`,
    loaded: "What can they do?",
    heading: "Add person",
  },
  {
    path: `/c/${companyId}/people/${memberId}`,
    api: `/companies/${companyId}/people`,
    loaded: "Baobab Close",
    heading: "Estates for Bola Worker",
  },
  { path: "/estates", api: "/me/estates", loaded: "Company admin", heading: "Choose estate" },
];

test("every new screen shows loading, an error with Try again, and no internet", async ({
  page,
  context,
  estate,
}) => {
  await signIn(page, estate.contact.phone);
  await mockReads(page);
  for (const { path, api, loaded, heading } of screens(estate.id)) {
    await test.step(path, async () => {
      const answer = Promise.withResolvers<void>();
      let fails = true;
      const isApi = (url: URL) => url.pathname === `/api${api}`;
      await page.route(isApi, async (route) => {
        if (!fails) return route.fallback();
        await answer.promise;
        return refuse(route, 500, "server_error", "Something went wrong.");
      });
      await page.goto(path);
      await expect(page.getByText("Loading…").first()).toBeVisible();
      answer.resolve();
      await expect(page.getByRole("heading", { name: "We couldn't load this" })).toBeVisible();
      fails = false;
      await press(page, "Try again");
      await expect(page.getByText(loaded).first()).toBeVisible();
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expectNoSidewaysScroll(page);

      await context.setOffline(true);
      await expect(noInternet(page)).toBeVisible();
      await expect(page.getByText(loaded).first()).toBeVisible();
      await context.setOffline(false);
      await expect(noInternet(page)).toHaveCount(0);
      await page.unroute(isApi);
    });
  }
});

test("the empty screens say what belongs there", async ({ page, estate }) => {
  const data = await mockReads(page);
  data["/estate/company"] = { current: null };
  data["/estate/access-review"] = { roles: [], homes: [] };
  const company = { id: companyId, name: acme.name, code: "ABCD2345" };
  data[`/companies/${companyId}/estates`] = { company, estates: [] };
  data[`/companies/${companyId}/people`] = { people: [ada] };
  await signIn(page, estate.contact.phone);

  await page.goto(`/e/${estate.id}/company`);
  await expect(page.getByText("No company is appointed")).toBeVisible();
  await page.getByRole("link", { name: "Appoint a company" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Appoint a company" })).toBeVisible();
  await page.goto(`/e/${estate.id}/review-access`);
  await expect(page.getByText("Nobody else has a role")).toBeVisible();
  await expect(page.getByText("Former managers with a home")).toHaveCount(0);

  await page.goto(`/c/${companyId}`);
  await expect(page.getByText("No estates yet")).toBeVisible();
  await expect(page.getByText("ABCD-2345")).toBeVisible();
  await page.goto(`/c/${companyId}/people`);
  await expect(page.getByText("Add a second admin")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Choose estates for Ada Admin" }).click();
  await expect(page.getByText("No estates yet")).toBeVisible();
  await page.goto(`/c/${companyId}/people/${memberId}`);
  await expect(page.getByText("This person isn't in your company now")).toBeVisible();
});

test("nothing scrolls sideways at 360px with long names", async ({ page, estate }) => {
  const long = "Oluwaseun-Adebayo".repeat(5);
  const text = JSON.stringify(answers()).replaceAll(
    /"(?:Acme Homes|Cedar Homes|Ada Admin|Bola Worker|Gabriel Guard|Femi Former|Flat 9|Acacia Gardens|Baobab Close)"/g,
    JSON.stringify(long),
  );
  await signIn(page, estate.contact.phone);
  await mockReads(page, JSON.parse(text));
  const paths = [
    "/estates",
    `/e/${estate.id}`,
    `/e/${estate.id}/people`,
    ...screens(estate.id).map(({ path }) => path),
  ];
  for (const path of paths) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Loading…")).toHaveCount(0);
    await expectNoSidewaysScroll(page);
  }
  await page.route("**/api/estate/company/check", (route) =>
    route.fulfill({ json: { company: { id: bright.id, name: long } } }),
  );
  await page.goto(`/e/${estate.id}/company/change`);
  await page.getByLabel("Company code").fill("ABCD2345");
  await press(page, "Find company");
  await expect(page.getByRole("heading", { level: 1, name: "Check the company" })).toBeVisible();
  await expectNoSidewaysScroll(page);
});

type Form = {
  name: string;
  path: string;
  /** Everything up to the last button. */
  fill: () => Promise<unknown>;
  /** The last button, which is the one that sends. */
  save: string | RegExp;
  kept: () => Promise<unknown>;
  /** What it sends, for the double tap. */
  sends: string;
};

function forms(page: Page, estateId: string): Form[] {
  const dialog = page.getByRole("dialog");
  const code = page.getByLabel("Company code");
  const typeCode = () => code.fill("abcd 2345");
  return [
    {
      name: "find a company",
      path: `/e/${estateId}/company/change`,
      fill: typeCode,
      save: "Find company",
      kept: () => expect(code).toHaveValue("abcd 2345"),
      sends: "POST /api/estate/company/check",
    },
    {
      name: "replace the company",
      path: `/e/${estateId}/company/change`,
      fill: async () => {
        await typeCode();
        await press(page, "Find company");
        await expect(page.getByText("Loses access straight away")).toBeVisible();
      },
      save: "Replace company",
      kept: async () => {
        await press(page, "Change the code");
        await expect(code).toHaveValue("abcd 2345");
      },
      sends: "POST /api/estate/company",
    },
    {
      name: "end the appointment",
      path: `/e/${estateId}/company`,
      fill: () => press(page, "End appointment"),
      save: "End appointment",
      kept: () => expect(dialog).toContainText("Acme Homes"),
      sends: "POST /api/estate/company/end",
    },
    {
      name: "end a role in the review",
      path: `/e/${estateId}/review-access`,
      fill: () => press(page, "End role for Gabriel Guard: Guard"),
      save: "End role",
      kept: () => expect(dialog).toContainText("Gabriel Guard"),
      sends: "DELETE /api/estate/roles/",
    },
    {
      name: "add a company person",
      path: `/c/${companyId}/people/add`,
      fill: async () => {
        await page.getByLabel("Full name").fill("Nneka New");
        await page.getByLabel("Phone number", { exact: true }).fill("0803 000 0009");
        await page.getByLabel("Company admin").check();
      },
      save: "Add person",
      kept: async () => {
        await expect(page.getByLabel("Full name")).toHaveValue("Nneka New");
        await expect(page.getByLabel("Phone number", { exact: true })).toHaveValue("0803 000 0009");
        await expect(page.getByLabel("Company admin")).toBeChecked();
      },
      sends: `POST /api/companies/${companyId}/people`,
    },
    {
      name: "remove a company person",
      path: `/c/${companyId}/people`,
      fill: () => press(page, "Remove Bola Worker"),
      save: "Remove",
      kept: () =>
        expect(dialog).toContainText("They lose every estate straight away: Acacia Gardens."),
      sends: `POST /api/companies/${companyId}/people/${memberId}/remove`,
    },
    {
      name: "give access",
      path: `/c/${companyId}/people/${memberId}`,
      fill: () => expect(page.getByRole("button", { name: /Baobab/ })).toBeVisible(),
      save: "Give access to Baobab Close",
      kept: () => expect(page.getByRole("button", { name: /Baobab/ })).toBeVisible(),
      sends: `POST /api/companies/${companyId}/people/${memberId}/estates`,
    },
    {
      name: "end access",
      path: `/c/${companyId}/people/${memberId}`,
      fill: () => press(page, "End access to Acacia Gardens"),
      save: "End access",
      kept: () => expect(dialog).toContainText("Acacia Gardens"),
      sends: `DELETE /api/companies/${companyId}/access/`,
    },
  ];
}

const isChange = (request: Request) =>
  request.method() !== "GET" && !request.url().endsWith("/check");

test("without internet every form keeps what was typed and sends nothing later", async ({
  page,
  context,
  estate,
}) => {
  await signIn(page, estate.contact.phone);
  await mockReads(page);
  await page.route("**/api/estate/company/check", (route) =>
    route.fulfill({ json: { company: bright } }),
  );
  const sent: string[] = [];
  page.on("request", (request) => {
    if (isChange(request)) sent.push(`${request.method()} ${request.url()}`);
  });
  for (const { name, path, fill, save, kept } of forms(page, estate.id)) {
    await test.step(name, async () => {
      await page.goto(path);
      await fill();
      await context.setOffline(true);
      await expect(noInternet(page)).toBeVisible();
      await press(page, save);
      await expect(page.getByRole("alert")).toContainText("You have no internet");
      const top = path.startsWith("/c/") ? `/api/companies/${companyId}/estates` : "/api/estate";
      const reloaded = page.waitForResponse((response) => response.url().endsWith(top));
      await context.setOffline(false);
      await reloaded;
      await kept();
      expect(sent).toEqual([]);
    });
  }
});

test("a double tap sends each change once", async ({ page, estate }) => {
  await signIn(page, estate.contact.phone);
  await mockReads(page);
  let hold: Promise<void> | undefined;
  const sent: string[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fallback();
    const isCheck = request.url().endsWith("/check");
    sent.push(`${request.method()} ${new URL(request.url()).pathname}`);
    await hold;
    if (isCheck) return route.fulfill({ json: { company: bright } });
    return refuse(route, 500, "server_error", "Something went wrong.");
  });
  for (const { name, path, fill, save, sends } of forms(page, estate.id)) {
    await test.step(name, async () => {
      hold = undefined;
      await page.goto(path);
      await fill();
      sent.length = 0;
      const answer = Promise.withResolvers<void>();
      hold = answer.promise;
      const button = page.getByRole("button", { name: save, exact: true }).last();
      await button.dblclick();
      await expect(page.getByRole("button", { name: /^(Saving|Checking)…/ })).toBeVisible();
      answer.resolve();
      await expect(page.getByRole("button", { name: /^(Saving|Checking)…/ })).toHaveCount(0);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toContain(sends);
    });
  }
});

test("a wrong code is explained beside the field and stays typed", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate);
  const data = await mockReads(page);
  data["/estate/company"] = { current: null };
  await page.goto(`/e/${estate.id}/company/change`);
  const code = page.getByLabel("Company code");
  let sent = 0;
  let isLimited = false;
  await page.route("**/api/estate/company/check", (route) => {
    sent++;
    expect(route.request().postDataJSON()).toEqual({ code: "WXYZ2345" });
    return isLimited
      ? refuse(route, 429, "too_many_tries", "Too many wrong codes. Please wait an hour.")
      : refuse(route, 404, "company_not_found", "No company has that code.");
  });
  await code.fill("ABCD-234O");
  await press(page, "Find company");
  await expect(page.getByRole("alert")).toContainText("It never has I, O, 0 or 1.");
  expect(sent).toBe(0);
  await code.fill(" wxyz-2345 ");
  await press(page, "Find company");
  await expect(page.getByRole("alert")).toContainText("No company has that code.");
  await expect(code).toHaveValue(" wxyz-2345 ");
  isLimited = true;
  await press(page, "Find company");
  await expect(page.getByRole("alert")).toContainText("Too many wrong codes.");
});

test("after a lost answer, it looks before offering to replace again", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate);
  const data = await mockReads(page);
  await page.route("**/api/estate/company/check", (route) =>
    route.fulfill({ json: { company: bright } }),
  );
  let sent = 0;
  let isSaved = false;
  let canLook = true;
  await page.route("**/api/estate/company", (route) => {
    if (route.request().method() === "GET") return canLook ? route.fallback() : route.abort();
    sent++;
    if (isSaved)
      data["/estate/company"] = { current: { ...acme, ...bright, companyId: bright.id } };
    return route.abort();
  });
  await page.goto(`/e/${estate.id}/company/change`);
  await page.getByLabel("Company code").fill("ABCD2345");
  await press(page, "Find company");
  await expect(page.getByText("Loses access straight away")).toBeVisible();

  // It was not saved, so it may be sent again.
  await press(page, "Replace company");
  await expect(page.getByRole("alert")).toContainText("nothing was changed");

  // Saved, but there is no way to know yet. Only looking is offered, and Back changes nothing.
  isSaved = true;
  canLook = false;
  await press(page, "Replace company");
  await expect(page.getByRole("alert")).toContainText("we can't tell if this was saved");
  await expect(page.getByRole("button", { name: "Replace company" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change the code" })).toHaveCount(0);
  await expect(page.getByText("Nothing has changed yet.")).toHaveCount(0);
  await press(page, "Check what was saved");
  await expect(page.getByRole("alert")).toContainText("we can't tell if this was saved");
  canLook = true;
  await press(page, "Check what was saved");
  await expect(page.getByRole("heading", { level: 1, name: "Review access" })).toBeVisible();
  await expect(page.getByText("Bright Estates now manages this estate.")).toBeVisible();
  expect(sent).toBe(2);
});

test("says so when another company was appointed first", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate);
  const data = await mockReads(page);
  await page.route("**/api/estate/company/check", (route) =>
    route.fulfill({ json: { company: bright } }),
  );
  const sentIds: string[] = [];
  await page.route("**/api/estate/company", (route) => {
    if (route.request().method() === "GET") return route.fallback();
    sentIds.push(route.request().postDataJSON().currentId);
    data["/estate/company"] = {
      current: {
        ...acme,
        id: "019b0000-0000-7000-8000-0000000000a9",
        companyId: "019b0000-0000-7000-8000-0000000000c9",
        name: "Cedar Homes",
      },
    };
    return refuse(route, 409, "changed", "This has changed.");
  });
  await page.goto(`/e/${estate.id}/company/change`);
  await page.getByLabel("Company code").fill("ABCD2345");
  await press(page, "Find company");
  await press(page, "Replace company");
  await expect(page.getByRole("alert")).toContainText("Someone changed this first");
  await expect(page.getByText("even if Cedar Homes added them")).toBeVisible();
  await press(page, "Replace company");
  await expect.poll(() => sentIds).toEqual([acme.id, "019b0000-0000-7000-8000-0000000000a9"]);
});

test("typing the code of the company already here changes nothing", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate);
  await mockReads(page);
  await page.route("**/api/estate/company/check", (route) =>
    route.fulfill({ json: { company: { id: acme.companyId, name: acme.name } } }),
  );
  await page.goto(`/e/${estate.id}/company/change`);
  await page.getByLabel("Company code").fill("ABCD2345");
  await press(page, "Find company");
  await expect(
    page.getByRole("heading", { name: "Acme Homes manages this estate now" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Replace company" })).toHaveCount(0);
});

test("a company nobody can open any more leads back to Choose estate", async ({ page, estate }) => {
  await signIn(page, estate.contact.phone);
  const data = await mockReads(page);
  await page.goto(`/c/${companyId}/people/add`);
  await page.getByLabel("Full name").fill("Nneka New");
  await page.getByLabel("Phone number", { exact: true }).fill("0803 000 0009");
  await page.getByLabel("Manage the estates you choose").check();
  await page.route(`**/api/companies/${companyId}/**`, (route) =>
    refuse(route, 404, "no_company_access", "You don't have access to this company."),
  );
  data["/me/estates"] = { estates: [], companies: [] };
  await press(page, "Add person");
  await expect(page.getByText("You can't open that company any more.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Choose estate" })).toBeVisible();
  await expect(page.getByText("No estate is open to you now")).toBeVisible();
});

test("Choose estate shows a company to someone with no estates, or only one", async ({
  page,
  estate,
}) => {
  await signIn(page, estate.contact.phone);
  const data = await mockReads(page);
  await page.goto("/estates");
  await expect(page.getByRole("list", { name: "Your companies" })).toContainText("Acme Homes");
  await expect(page.getByText("No estate is open to you now")).toHaveCount(0);

  data["/me/estates"].estates = [{ id: estate.id, name: estate.name, roles: ["manager"] }];
  await page.goto("/");
  await expect(page.getByRole("list", { name: "Your estates" })).toContainText("Palm Court");
  await page.getByRole("link", { name: /^Acme Homes/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Estates" })).toBeVisible();
});

test("removing an admin says to check who they added", async ({ page, estate }) => {
  await signIn(page, estate.contact.phone);
  const data = await mockReads(page);
  data[`/companies/${companyId}/people`] = { people: [ada, { ...bola, isAdmin: true }] };
  await page.goto(`/c/${companyId}/people`);
  await expect(page.getByText("Add a second admin")).toHaveCount(0);
  await press(page, "Remove Bola Worker");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("check who they added");
  await expect(dialog.getByRole("button", { name: "Go back" })).toBeFocused();
});

test("the old company never shows after it is replaced", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate);
  const data = await mockReads(page);
  await page.route("**/api/estate/company/check", (route) =>
    route.fulfill({ json: { company: bright } }),
  );
  const isHere = { ...acme, ...bright, id: "019b0000-0000-7000-8000-0000000000a9" };
  let isReplaced = false;
  const answer = Promise.withResolvers<void>();
  await page.route(/\/api\/estate\/(company|people)$/, async (route) => {
    if (route.request().method() === "POST") {
      isReplaced = true;
      data["/estate/company"] = { current: { ...isHere, companyId: bright.id } };
      data["/estate/people"] = { people: [] };
      return route.fulfill({ status: 201, json: data["/estate/company"] });
    }
    // What the next screen shows has to come from the answer to the replacement.
    if (isReplaced) await answer.promise;
    return route.fallback();
  });
  await page.goto(`/e/${estate.id}/company/change`);
  await page.getByLabel("Company code").fill("ABCD2345");
  await press(page, "Find company");
  await press(page, "Replace company");
  await expect(page.getByText("Ask Bright Estates to choose someone.")).toBeVisible();
  await page.getByRole("link", { name: "Management company" }).click();
  await expect(page.getByRole("list", { name: "Company now" })).toContainText("Bright Estates");
  await expect(page.getByText("Bola Worker")).toHaveCount(0);
  await expect(page.getByText("Acme Homes")).toHaveCount(0);
  answer.resolve();
});

test("the review explains homes, with and without a manager", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate);
  const data = await mockReads(page);
  const [former] = data["/estate/access-review"].homes;
  if (!former) throw new Error("The mock has no home");
  const alone = { ...former, id: "019b0000-0000-7000-8000-0000000000f8", fullName: "Ify Alone" };
  data["/estate/access-review"].homes = [former, { ...alone, company: null }];
  await page.goto(`/e/${estate.id}/review-access`);
  const homes = page.getByRole("list", { name: "Former managers with a home" });
  await expect(homes.getByRole("listitem")).toContainText([
    "Was a manager for Cedar Homes",
    "Was a manager here",
  ]);
  await expect(page.getByText("Ask your manager to check")).toBeVisible();
  const open9 = homes.getByRole("link", { name: "Open home Flat 9" }).first();
  expect((await open9.boundingBox())?.height).toBeGreaterThanOrEqual(44);

  data["/estate/people"] = { people: [] };
  await page.reload();
  await expect(page.getByText("Once this estate has a manager, ask them to check")).toBeVisible();
  await expect(page.getByText("Ask Acme Homes to choose someone.")).toBeVisible();
});

test("the menu marks Overview on the company pages of an estate", async ({ page, estate }) => {
  await open(page, estate.contact.phone, estate);
  await mockReads(page);
  const sections = page.getByRole("navigation", { name: "Sections" });
  for (const path of ["/company", "/company/change", "/review-access"]) {
    await page.goto(`/e/${estate.id}${path}`);
    await expect(sections.locator("[aria-current]")).toHaveText(["Overview"]);
  }
});

test("many estates are counted, and a few are named", async ({ page, estate }) => {
  await signIn(page, estate.contact.phone);
  const data = await mockReads(page);
  const estates = Array.from({ length: 40 }, (_, number) => ({
    accessId: `access-${number}`,
    estateId: `estate-${number}`,
    name: `Estate ${number}`,
  }));
  const people = [ada, { ...bola, estates }];
  data[`/companies/${companyId}/people`] = { people };
  await page.goto(`/c/${companyId}/people`);
  await expect(page.getByText("Can open 40 estates")).toBeVisible();
  await press(page, "Remove Bola Worker");
  await expect(page.getByRole("dialog")).toContainText("straight away: 40 estates.");
  people[1] = { ...bola, estates: estates.slice(0, 3) };
  await page.reload();
  await expect(page.getByText("Can open Estate 0, Estate 1 and Estate 2")).toBeVisible();
});

test("a number already in the company is explained at the phone field", async ({
  page,
  estate,
}) => {
  await signIn(page, estate.contact.phone);
  await mockReads(page);
  await page.route(`**/api/companies/${companyId}/people`, (route) =>
    route.request().method() === "POST"
      ? refuse(route, 409, "already_in_company", "Someone here already uses this phone number.")
      : route.fallback(),
  );
  await page.goto(`/c/${companyId}/people/add`);
  await page.getByLabel("Full name").fill("Nneka New");
  const phone = page.getByLabel("Phone number", { exact: true });
  await phone.fill("0803 000 0002");
  await page.getByLabel("Company admin").check();
  await press(page, "Add person");
  await expect(phone).toHaveAccessibleDescription(/already uses this phone number/);
  await expect(page.getByRole("alert")).toHaveCount(1);
  await expect(phone).toHaveValue("0803 000 0002");
  await phone.fill("0803 000 0009");
  await expect(page.getByRole("alert")).toHaveCount(0);
});
