import type { Page, Route } from "@playwright/test";
import type {
  AccessReview,
  ApiError,
  CompanyAnswer,
  CompanyEstates,
  CompanyPeople,
  CompanyPerson,
  ErrorCode,
  MyEstates,
  RoleHolders,
} from "@vento-estates/contracts";

// Made-up answers, for what a screen shows while loading, empty, failing or without internet.
// The journeys in companies.spec.ts use the real servers.

const since = "2027-01-04T09:00:00.000Z";
export const companyId = "019b0000-0000-7000-8000-0000000000c1";
export const memberId = "019b0000-0000-7000-8000-0000000000b1";
const estateId = "019b0000-0000-7000-8000-0000000000e1";

export const acme = {
  id: "019b0000-0000-7000-8000-0000000000a1",
  companyId: "019b0000-0000-7000-8000-0000000000c1",
  name: "Acme Homes",
  since,
};
export const bright = { id: "019b0000-0000-7000-8000-0000000000c2", name: "Bright Estates" };

export const ada: CompanyPerson = {
  id: "019b0000-0000-7000-8000-0000000000b0",
  fullName: "Ada Admin",
  phone: "+2348030000001",
  isAdmin: true,
  isSelf: true,
  since,
  estates: [],
};
export const bola: CompanyPerson = {
  id: memberId,
  fullName: "Bola Worker",
  phone: "+2348030000002",
  isAdmin: false,
  isSelf: false,
  since,
  estates: [{ accessId: "019b0000-0000-7000-8000-0000000000d1", estateId, name: "Acacia Gardens" }],
};

/** Change any of these to change what the next request answers. */
export const answers = () => ({
  "/me/estates": {
    estates: [],
    companies: [{ id: companyId, name: acme.name }],
  } as MyEstates,
  "/estate/company": { current: acme } as CompanyAnswer,
  "/estate/people": {
    people: [
      {
        id: "019b0000-0000-7000-8000-0000000000f1",
        fullName: bola.fullName,
        phone: bola.phone,
        roles: [],
        company: { name: acme.name },
      },
    ],
  } as RoleHolders,
  "/estate/access-review": {
    roles: [
      {
        id: "019b0000-0000-7000-8000-0000000000f2",
        personId: "019b0000-0000-7000-8000-0000000000f3",
        fullName: "Gabriel Guard",
        phone: "+2348030000003",
        role: "guard",
        since,
        givenUnder: { name: acme.name },
      },
    ],
    homes: [
      {
        id: "019b0000-0000-7000-8000-0000000000f4",
        personId: "019b0000-0000-7000-8000-0000000000f5",
        fullName: "Femi Former",
        phone: "+2348030000004",
        homeId: "019b0000-0000-7000-8000-0000000000f6",
        homeLabel: "Flat 9",
        kind: "tenant",
        lastDay: null,
        company: { name: "Cedar Homes" },
      },
    ],
  } as AccessReview,
  [`/companies/${companyId}/estates`]: {
    company: { id: companyId, name: acme.name, code: "ABCD2345" },
    estates: [
      { id: estateId, name: "Acacia Gardens", since },
      { id: "019b0000-0000-7000-8000-0000000000e2", name: "Baobab Close", since },
    ],
  } as CompanyEstates,
  [`/companies/${companyId}/people`]: { people: [ada, bola] } as CompanyPeople,
});
export type Answers = ReturnType<typeof answers>;

/** Answers every GET above with what is in `data` at that moment. Changes go to the real server. */
export async function mockReads(page: Page, data = answers()): Promise<Answers> {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api", "");
    const isMocked = route.request().method() === "GET" && Object.hasOwn(data, path);
    return isMocked ? route.fulfill({ json: data[path as keyof Answers] }) : route.fallback();
  });
  return data;
}

export const refuse = (route: Route, status: number, code: ErrorCode, message: string) =>
  route.fulfill({
    status,
    json: { error: { code, message, requestId: "test" } } as ApiError,
  });
