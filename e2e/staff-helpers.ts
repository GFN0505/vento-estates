import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page } from "@playwright/test";
import type { connect } from "@vento-estates/db";
import type { StaffRole } from "@vento-estates/domain";
import { newStaffLink } from "../apps/api/src/staff-link.ts";
import { siteUrl, staffSiteUrl } from "./ports.ts";

/** Gives the page a device that can hold a passkey and always recognises its owner. */
export async function addPasskeyDevice(page: Page) {
  const devTools = await page.context().newCDPSession(page);
  await devTools.send("WebAuthn.enable");
  await devTools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

/**
 * Invites someone straight in the database, so a test needs no admin of its own. Inviting on the
 * site is tested in `first-admin.spec.ts`.
 */
export async function inviteDirectly(
  { db }: ReturnType<typeof connect>,
  role: StaffRole,
  fullName: string,
) {
  const { link, inviteHash } = newStaffLink(staffSiteUrl);
  await db.execute(`
    insert into platform_staff (id, full_name, role, invite_hash, invite_expires_at)
    values ('${randomUUID()}', '${fullName}', '${role}', '\\x${inviteHash.toString("hex")}',
      now() + interval '1 hour')`);
  return link;
}

/** Opens a set-up link on a new device, saves a passkey and signs in with it. */
export async function joinWithLink(page: Page, link: string) {
  await addPasskeyDevice(page);
  await page.goto(link);
  await page.getByRole("button", { name: "Set up passkey" }).click();
  await expect(page.getByText("Your passkey is saved.")).toBeVisible();
  await signInWithPasskey(page);
}

export async function signInWithPasskey(page: Page) {
  await page.getByRole("button", { name: "Sign in with passkey" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Estates" })).toBeVisible();
}

export async function signInAsStaff(
  page: Page,
  platform: ReturnType<typeof connect>,
  role: StaffRole,
  fullName = `Sam ${role}`,
) {
  await joinWithLink(page, await inviteDirectly(platform, role, fullName));
}

/** Someone else's browser, on the estate admin. */
export const newEstatePage = (browser: Browser) => browser.newPage({ baseURL: siteUrl });
