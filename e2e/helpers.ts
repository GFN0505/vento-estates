import { test as base, expect, type Page, type Route } from "@playwright/test";
import type {
  CodeSent,
  CompanyAnswer,
  CompanyPeople,
  CompanyPersonAnswer,
  HomeAnswer,
  HomesAdded,
  RoleGiven,
  SignedIn,
} from "@vento-estates/contracts";
import { connect } from "@vento-estates/db";
import { createCompany, createEstate, testPhone, testUrls } from "@vento-estates/db/testing";
import type { EstateRole } from "@vento-estates/domain";
import { apiUrl } from "./ports.ts";

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const response = await fetch(`${apiUrl}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

export const codeFor = async (phone: string) =>
  (await request<{ code: string | null }>("GET", `/test-codes/${phone}`)).code ?? "";

/** Signs in straight to the API, for setting a test up or acting as somebody else. */
export async function actAs(phone: string, estateId?: string) {
  const { requestId } = await request<CodeSent>("POST", "/auth/code", { phone });
  const code = await codeFor(phone);
  const { token } = await request<SignedIn>("POST", "/auth/verify", {
    requestId,
    phone,
    code,
    client: "mobile",
  });
  const headers = {
    authorization: `Bearer ${token}`,
    ...(estateId ? { "x-estate-id": estateId } : {}),
  };
  const send = <T>(method: string, path: string, body?: unknown) =>
    request<T>(method, path, body, headers);
  return {
    send,
    giveRole: (role: EstateRole, fullName: string, phone: string) =>
      send<RoleGiven>("POST", "/estate/roles", { role, person: { fullName, phone } }),
    addHome: async (label: string) => {
      const { homes } = await send<HomesAdded>("POST", "/estate/homes", { labels: [label] });
      const id = homes[0]?.id ?? "";
      return (await send<HomeAnswer>("GET", `/estate/homes/${id}`)).home;
    },
  };
}
export type Actor = Awaited<ReturnType<typeof actAs>>;

export type TestEstate = {
  id: string;
  name: string;
  contact: Actor & { phone: string };
  manager: Actor & { phone: string; roleId: string };
};

type Platform = ReturnType<typeof connect>;

/** An estate with a contact, Chidi Contact, and a manager, Mary Manager. */
export async function addEstate({ db }: Platform, name: string): Promise<TestEstate> {
  const contactPhone = testPhone();
  const managerPhone = testPhone();
  const { estateId } = await createEstate(db, {
    name,
    state: "Lagos",
    managementType: "association",
    principal: { fullName: "Chidi Contact", phone: contactPhone },
  });
  const contact = await actAs(contactPhone, estateId);
  const { roleId } = await contact.giveRole("manager", "Mary Manager", managerPhone);
  const manager = await actAs(managerPhone, estateId);
  return {
    id: estateId,
    name,
    contact: { ...contact, phone: contactPhone },
    manager: { ...manager, phone: managerPhone, roleId },
  };
}

/** A management company with one admin, Ada Admin, who can't open any estate yet. */
export async function addCompany({ db }: Platform, name: string) {
  const phone = testPhone();
  const { companyId, code } = await createCompany(db, {
    name,
    admin: { fullName: "Ada Admin", phone },
  });
  const admin = { ...(await actAs(phone)), phone };
  const path = `/companies/${companyId}`;
  return {
    id: companyId,
    name,
    code,
    admin,
    addPerson: async (fullName: string, { isAdmin = false, phone = testPhone() } = {}) => {
      const body = { fullName, phone, isAdmin };
      const { person } = await admin.send<CompanyPersonAnswer>("POST", `${path}/people`, body);
      return person;
    },
    choose: (memberId: string, estateId: string) =>
      admin.send<CompanyPersonAnswer>("POST", `${path}/people/${memberId}/estates`, { estateId }),
    self: async () => {
      const { people } = await admin.send<CompanyPeople>("GET", `${path}/people`);
      return people.find(({ isSelf }) => isSelf)?.id ?? "";
    },
    /** Appoints it straight on the API, in place of any other. */
    appointedBy: async ({ contact }: TestEstate) => {
      const { current } = await contact.send<CompanyAnswer>("GET", "/estate/company");
      await contact.send("POST", "/estate/company", {
        code,
        companyId,
        currentId: current?.id ?? null,
      });
    },
  };
}

/** The server does the work, but its answer never arrives. */
export const loseAnswer = async (route: Route) => {
  await route.fetch();
  await route.abort();
};

/** Every test gets its own estate, Palm Court. */
export const test = base.extend<{ estate: TestEstate }, { platform: Platform }>({
  platform: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the names from this pattern
    async ({}, use) => {
      const platform = connect(testUrls("e2e").platform);
      await use(platform);
      await platform.close();
    },
    { scope: "worker" },
  ],
  estate: async ({ platform }, use) => use(await addEstate(platform, "Palm Court")),
});

export async function signIn(page: Page, phone: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("6-digit code").fill("");
  await page.getByLabel("6-digit code").fill(await codeFor(phone));
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Choose estate" })).toBeVisible();
}

/** Signs in and opens a page of this estate. */
export async function open(page: Page, phone: string, estate: TestEstate, path = "") {
  await signIn(page, phone);
  await page.goto(`/e/${estate.id}${path}`);
}

export async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(extra, `${page.url()} scrolls sideways`).toBe(0);
}

export { expect, testPhone };
