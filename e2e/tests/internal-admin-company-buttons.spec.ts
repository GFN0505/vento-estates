import type { Page } from "@playwright/test";
import { expect, expectNoSidewaysScroll, loseAnswer, test, testPhone } from "../helpers.ts";
import { signInAsStaff } from "../staff-helpers.ts";

// Presses every button on Companies and Add company, on a phone and on a computer. The journey in
// internal-admin-companies.spec.ts covers what happens next.

const main = (page: Page) => page.getByRole("main");
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const follow = (page: Page, name: string) =>
  main(page).getByRole("link", { name, exact: true }).click();
const title = (page: Page, name: string) =>
  expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
async function expectControls(page: Page, names: string[]) {
  await expect(main(page).locator("a, button")).toHaveText(names);
  await expectNoSidewaysScroll(page);
}

for (const width of [360, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test("every button on Companies and Add company", async ({ page, platform }) => {
      const name = `Jasmine ${width}`;
      const phone = testPhone();
      await signInAsStaff(page, platform, "admin");
      await page.goto("/companies");
      await expect(
        page.getByLabel("Find a company").or(page.getByText("No companies yet")),
      ).toBeVisible();
      await expectControls(page, ["Add company"]);
      await follow(page, "Add company");
      await title(page, "Add company");
      await expectControls(page, ["Companies", "Check the details", "Cancel"]);
      await press(page, "Check the details");
      await expect(page.getByRole("alert")).toHaveCount(3);
      await expect(page.getByLabel("Company name")).toBeFocused();
      await follow(page, "Cancel");
      await title(page, "Companies");
      await follow(page, "Add company");
      await follow(page, "Companies");
      await follow(page, "Add company");

      await page.getByLabel("Company name").fill(name);
      await page.getByLabel("admin's full name").fill("Ada Admin");
      await page.getByLabel("admin's phone number").fill("0803");
      await press(page, "Check the details");
      await expect(page.getByRole("alert")).toContainText("Enter a full phone number");
      await page.getByLabel("admin's phone number").fill(phone);
      await page.keyboard.press("Enter");
      await title(page, "Check the details");
      await expectControls(page, ["Add company", "Change the details"]);
      await press(page, "Change the details");
      await expect(page.getByLabel("Company name")).toHaveValue(name);
      await page.goForward();
      await title(page, "Check the details");

      // Saved, but the answer is lost, and then the name is changed with Back.
      await page.route("**/api/companies", (route) =>
        route.request().method() === "POST" ? loseAnswer(route) : route.fallback(),
      );
      await press(page, "Add company");
      await expect(page.getByRole("alert")).toContainText("You won't get two companies.");
      await expectControls(page, ["Add company"]);
      await page.unroute("**/api/companies");
      await page.goBack();
      await page.getByLabel("Company name").fill(`${name} Changed`);
      await press(page, "Check the details");
      await press(page, "Add company");
      await title(page, "This company is already saved");
      await expectControls(page, ["See companies", "Go to Blocked numbers"]);
      await follow(page, "Go to Blocked numbers");
      await title(page, "Blocked numbers");
      await page.goBack();
      // The form starts again, so nothing can be sent twice from here.
      await title(page, "Add company");
      await expect(page.getByLabel("Company name")).toHaveValue("");
      await page.goto("/companies");
      await page.getByLabel("Find a company").fill(name);
      await expect(main(page).getByRole("listitem")).toHaveText([new RegExp(`^${name}\\s*Code`)]);
    });
  });
}

test("someone signed out while adding a company saves nothing", async ({ page, platform }) => {
  await signInAsStaff(page, platform, "operations", "Olu Outgoing");
  await page.goto("/companies/add");
  await page.getByLabel("Company name").fill("Never Saved Homes");
  await page.getByLabel("admin's full name").fill("Ada Admin");
  await page.getByLabel("admin's phone number").fill(testPhone());
  await press(page, "Check the details");
  await title(page, "Check the details");
  await page.context().clearCookies();
  await press(page, "Add company");
  await expect(page.getByText("You've been signed out.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with passkey" })).toBeVisible();
  const { rows } = await platform.db.execute(
    "select 1 from management_companies where name = 'Never Saved Homes'",
  );
  expect(rows).toEqual([]);
});

test("a form dialog that scrolls starts in its first field", async ({ page, platform }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signInAsStaff(page, platform, "admin", "Ada Types First");
  await page.goto("/staff");
  await press(page, "Invite staff");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.type("Nneka New");
  await expect(dialog.getByLabel("Full name")).toHaveValue("Nneka New");
  // Only the middle scrolls.
  await expect(dialog.getByRole("heading")).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole("button", { name: "Make the link" })).toBeInViewport({ ratio: 1 });
});

test("with text twice the size, dialogs never scroll sideways or squeeze what they say", async ({
  page,
  platform,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signInAsStaff(page, platform, "admin", "Oluwaseun-Adebayo ".repeat(3).trim());
  for (const [path, button] of [
    ["/settings", "Change trial length"],
    ["/staff", "Invite staff"],
  ] as const) {
    await page.goto(path);
    await page.addStyleTag({ content: "html { font-size: 200% }" });
    await press(page, button);
    const sideways = await page
      .getByRole("dialog")
      .evaluate(
        (dialog) =>
          [dialog, ...dialog.querySelectorAll("*")]
            .filter((part) => part.matches(".dialog, .dialog-body, form, fieldset"))
            .filter((part) => part.scrollWidth > part.clientWidth).length,
      );
    expect(sideways, button).toBe(0);
    // Everything scrolls together, with nothing left behind in a smaller box.
    const hidden = await page
      .locator(".dialog-body")
      .evaluate((body) => body.scrollHeight - body.clientHeight);
    expect(hidden, button).toBe(0);
  }
});

// Not a company screen, but the same mistake as in "End appointment" on the estate admin.
test("Go back closes the dialog for inviting staff", async ({ page, platform }) => {
  await signInAsStaff(page, platform, "admin", "Ada Goes Back");
  await page.goto("/staff");
  await press(page, "Invite staff");
  await expect(page.getByRole("dialog")).toBeVisible();
  await press(page, "Go back");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await title(page, "Platform staff");
});
