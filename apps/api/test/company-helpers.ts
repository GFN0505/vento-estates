import type {
  AccessReview,
  CompanyAnswer,
  CompanyEstates,
  CompanyPerson,
  HistoryEntry,
  MyEstates,
} from "@vento-estates/contracts";
import { createCompany, testPhone } from "@vento-estates/db/testing";
import { expect } from "vitest";
import { call, type Member, newEstate, platform, signIn } from "./helpers.ts";

export type Company = {
  id: string;
  name: string;
  code: string;
  /** The first admin. */
  phone: string;
  token: string;
  memberId: string;
};
export type Colleague = { id: string; phone: string; token: string; fullName: string };
type Signed = { token: string };
type ById = { id: string };

let companies = 0;
export async function newCompany(
  name = `Company ${process.env.VITEST_WORKER_ID}-${companies++}`,
  phone = testPhone(),
): Promise<Company> {
  const admin = { fullName: `Admin of ${name}`, phone };
  const { companyId: id, code } = await createCompany(platform.db, { name, admin });
  const token = await signIn(phone);
  const { body } = await call("GET", `/companies/${id}/people`, { token });
  return { id, name, code, phone, token, memberId: body.people[0].id };
}

export const currentOf = async (contact: Member) =>
  ((await call("GET", "/estate/company", contact)).body as CompanyAnswer).current;

/** Sends what the screen would, with whoever is there now. */
export async function tryToAppoint(contact: Member, company: Company) {
  const currentId = (await currentOf(contact))?.id ?? null;
  const body = { code: company.code, companyId: company.id, currentId };
  return call("POST", "/estate/company", { ...contact, body });
}
export async function appoint(contact: Member, company: Company): Promise<string> {
  const { status, body } = await tryToAppoint(contact, company);
  expect(status).toBe(201);
  expect(body.current).toEqual({
    id: expect.any(String),
    companyId: company.id,
    name: company.name,
    since: expect.any(String),
  });
  return body.current.id;
}

export const addToCompany = (by: Signed, company: ById, body: object) =>
  call("POST", `/companies/${company.id}/people`, { ...tokenOnly(by), body });
export const tokenOnly = ({ token }: Signed) => ({ token });

export async function newColleague(
  company: Company,
  { isAdmin = false, phone = testPhone(), fullName = "Company Colleague" } = {},
): Promise<Colleague> {
  const added = await addToCompany(company, company, { fullName, phone, isAdmin });
  expect(added.status).toBe(201);
  return { id: added.body.person.id, phone, token: await signIn(phone), fullName };
}

export const give = (by: Signed, company: ById, memberId: string, estateId: string) =>
  call("POST", `/companies/${company.id}/people/${memberId}/estates`, {
    ...tokenOnly(by),
    body: { estateId },
  });
export const remove = (by: Signed, company: ById, memberId: string) =>
  call("POST", `/companies/${company.id}/people/${memberId}/remove`, tokenOnly(by));
export const endAccess = (by: Signed, company: ById, accessId: string) =>
  call("DELETE", `/companies/${company.id}/access/${accessId}`, tokenOnly(by));

/** Chooses them for the estate, and answers with them working there. */
export async function choose(company: Company, person: Colleague, estateId: string) {
  const given = await give(company, company, person.id, estateId);
  expect(given.status).toBe(201);
  const { estates } = given.body.person as CompanyPerson;
  const accessId = estates.find((one) => one.estateId === estateId)?.accessId ?? "";
  return { ...person, estateId, accessId };
}

export const peopleOf = async (company: Company) =>
  (await call("GET", `/companies/${company.id}/people`, tokenOnly(company))).body
    .people as CompanyPerson[];
export const estatesOf = async (company: Company) =>
  (await call("GET", `/companies/${company.id}/estates`, tokenOnly(company)))
    .body as CompanyEstates;
export const mine = async (who: Signed) =>
  (await call("GET", "/me/estates", tokenOnly(who))).body as MyEstates;
export const opens = async (who: Member | (Signed & { estateId: string })) => {
  const { status, body } = await call("GET", "/estate", who);
  return status === 200 ? (body.estate.roles as string[]) : (body.error.code as string);
};
export const review = async (contact: Member) => {
  const { status, body } = await call("GET", "/estate/access-review", contact);
  expect(status).toBe(200);
  return body as AccessReview;
};
export const history = async (who: Signed & { estateId: string }, prefix = "") =>
  ((await call("GET", "/estate/audit", who)).body.entries as HistoryEntry[]).filter((entry) =>
    entry.action.startsWith(prefix),
  );
export const actions = (entries: { action: string }[]) => entries.map(({ action }) => action);
export const codes = (results: { status: number; body: { error?: { code: string } } | null }[]) =>
  results.map(({ status, body }) => body?.error?.code ?? status).sort();

/** An estate run by a company, with one colleague who can open it. */
export async function runByCompany() {
  const contact = await newEstate();
  const company = await newCompany();
  const appointmentId = await appoint(contact, company);
  const colleague = await choose(company, await newColleague(company), contact.estateId);
  return { contact, company, appointmentId, colleague };
}
