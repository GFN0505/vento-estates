import { randomUUID } from "node:crypto";
import { inviteAdminByCommand } from "@vento-estates/db";
import { newStaffLink } from "../../apps/api/src/staff-link.ts";
import { expect, signIn, test, testPhone } from "../helpers.ts";
import { staffSiteUrl } from "../ports.ts";
import { joinWithLink, newEstatePage } from "../staff-helpers.ts";

test("from the first admin to an estate with its own manager", async ({
  page: admin,
  browser,
  platform,
}) => {
  const { link, inviteHash } = newStaffLink(staffSiteUrl);
  const invited = await inviteAdminByCommand(platform.db, {
    id: randomUUID(),
    fullName: "Ada First",
    inviteHash,
    lostPasskeys: false,
  });
  expect(invited).toBe(true);
  await joinWithLink(admin, link);

  // The link works once, and its secret doesn't stay in the address bar.
  const other = await browser.newPage({ baseURL: staffSiteUrl });
  await other.goto(link);
  await expect(other.getByText("This link doesn't work any more")).toBeVisible();
  await expect(other).toHaveURL(`${staffSiteUrl}/set-up-passkey`);
  await other.close();

  // The admin invites operations. The link is shown once.
  await admin.getByRole("link", { name: "Staff", exact: true }).click();
  await admin.getByRole("button", { name: "Invite staff" }).click();
  await admin.getByLabel("Full name").fill("Olu Operations");
  await admin.getByRole("radio", { name: /^Operations/ }).check();
  await admin.getByRole("button", { name: "Make the link" }).click();
  await expect(admin.getByText("We only show this link once")).toBeVisible();
  const operationsLink = await admin.getByLabel("Set-up link").inputValue();
  await admin.getByRole("button", { name: "Done" }).click();
  await admin.getByRole("button", { name: "Leave without copying" }).click();
  await expect(admin.getByRole("listitem").filter({ hasText: "Olu Operations" })).toContainText(
    "Invited",
  );
  await expect(admin.getByLabel("Set-up link")).toHaveCount(0);

  // Operations sets up an estate and checks the phone number first. Two taps make one.
  const phone = testPhone();
  const operations = await browser.newPage({ baseURL: staffSiteUrl });
  await joinWithLink(operations, operationsLink);
  await expect(operations.getByRole("link", { name: "Staff", exact: true })).toHaveCount(0);
  await operations.getByRole("link", { name: "Set up estate" }).click();
  await operations.getByLabel("Estate name").fill("Jacaranda Court");
  await operations.getByLabel("State", { exact: true }).selectOption("Lagos");
  await operations.getByLabel("Its own association").check();
  await operations.getByLabel("contact's full name").fill("Tola Contact");
  await operations.getByLabel("contact's phone number").fill(phone);
  await operations.getByRole("button", { name: "Check the details" }).click();
  const local = phone.replace(/^\+234(\d{3})(\d{3})(\d{4})$/, "0$1 $2 $3");
  await expect(operations.getByText(local)).toBeVisible();
  await operations.getByRole("button", { name: "Set up estate" }).dblclick();
  await expect(operations.getByText("Jacaranda Court is set up.")).toBeVisible();
  await expect(operations.getByText(/^Trial ends on/)).toBeVisible();
  await operations.getByRole("link", { name: "Estates" }).first().click();
  await expect(operations.getByRole("link", { name: /Jacaranda Court/ })).toHaveCount(1);

  // The contact signs in on the other site and adds a manager.
  const contact = await newEstatePage(browser);
  await signIn(contact, phone);
  await contact.getByRole("link", { name: /Jacaranda Court/ }).click();
  await contact.getByRole("link", { name: "Add a manager" }).click();
  await contact.getByLabel("Estate manager").check();
  await contact.getByLabel("Full name").fill("Musa Manager");
  await contact.getByLabel("Phone number").fill(testPhone());
  await contact.getByRole("button", { name: "Add role" }).click();
  await expect(contact.getByText("Musa Manager now has the role: Estate manager.")).toBeVisible();

  // Our own record names who did it.
  await admin.getByRole("link", { name: "Activity" }).click();
  const entry = admin.getByRole("listitem").filter({ hasText: "Set up Jacaranda Court" });
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("Olu Operations");

  await operations.close();
  await contact.close();
});
