import type { Home, MyHome, MyHomes } from "@vento-living/contracts";
import { testPhone, testUrls } from "@vento-living/db/testing";
import pg from "pg";
import { afterAll, beforeAll, expect } from "vitest";
import { keyedHasher } from "../src/secrets.ts";
import { addPerson, call, newEstate, signIn } from "./helpers.ts";

/** Sees every row, for looking behind the scenes and holding locks. */
export const database = new pg.Client({ connectionString: testUrls("api").superuser });
beforeAll(() => database.connect());
afterAll(() => database.end());

export type Signed = { token: string; estateId: string };
export type Person = { fullName: string; phone: string };
export type Resident = Signed & { homeId: string; linkId: string; person: Person };
export const someone = (fullName = "A Resident"): Person => ({ fullName, phone: testPhone() });

export const homeOf = async (who: Signed, homeId: string) =>
  (await call("GET", `/estate/homes/${homeId}`, who)).body.home as Home;

let labels = 0;
export async function newHome(by: Signed, label = `House ${labels++}`): Promise<string> {
  const added = await call("POST", "/estate/homes", { ...by, body: { labels: [label] } });
  expect(added.status).toBe(201);
  return added.body.homes[0].id;
}

/** As a manager does, then signs them in. */
export async function moveIn(
  by: Signed,
  homeId: string,
  link: object,
  person = someone(),
): Promise<Resident> {
  const { version } = await homeOf(by, homeId);
  const moved = await call("POST", `/estate/homes/${homeId}/occupancies`, {
    ...by,
    body: { version, person, ...link },
  });
  expect(moved.status).toBe(201);
  const linkId = (moved.body.home as Home).current.find(({ phone }) => phone === person.phone)?.id;
  const { estateId } = by;
  return { estateId, homeId, person, linkId: linkId ?? "", token: await signIn(person.phone) };
}
export async function moveOut(by: Signed, homeId: string, linkId: string) {
  const { version } = await homeOf(by, homeId);
  return call("POST", `/estate/homes/${homeId}/occupancies/${linkId}/end`, {
    ...by,
    body: { version, lastDay: null },
  });
}

/** An estate with a manager, and a home with a tenant. */
export async function withTenant() {
  const contact = await newEstate();
  const manager = await addPerson(contact, "manager");
  const homeId = await newHome(manager);
  const tenant = await moveIn(manager, homeId, { kind: "tenant" }, someone("The Tenant"));
  return { contact, manager, homeId, tenant };
}

const path = (homeId: string) => `/estate/my-homes/${homeId}`;
export const see = (who: Signed, homeId: string) => call("GET", path(homeId), who);
export const seen = async (who: Resident) => {
  const { status, body } = await see(who, who.homeId);
  expect(status).toBe(200);
  return body.home as MyHome;
};
export const add = (who: Signed, homeId: string, body: object = someone("Typed Name")) =>
  call("POST", `${path(homeId)}/household`, { ...who, body });
export const removeMember = (who: Signed, homeId: string, id: string) =>
  call("POST", `${path(homeId)}/household/${id}/remove`, who);
export const letAnswer = (who: Signed, homeId: string, id: string, answersGate: unknown = true) =>
  call("PATCH", `${path(homeId)}/household/${id}`, { ...who, body: { answersGate } });
export const myHomes = async ({ token }: { token: string }) =>
  ((await call("GET", "/me/homes", { token })).body as MyHomes).homes;

/** Adds someone, signs them in, and answers with their link. */
export async function addMember(who: Resident, person = someone("Typed Name")): Promise<Resident> {
  const { status, body } = await add(who, who.homeId, person);
  expect(status).toBe(201);
  const member = (body.home as MyHome).people.find(({ mine }) => mine?.phone === person.phone);
  const { estateId, homeId } = who;
  return { estateId, homeId, person, linkId: member?.id ?? "", token: await signIn(person.phone) };
}

/** As if they had changed who answers gate requests this often just now. */
export async function useSwitches({ person }: Resident, times: number) {
  const { rows } = await database.query("select id from users where phone = $1", [person.phone]);
  const key = keyedHasher("test-secret-that-is-long-enough-to-use").householdSwitches(rows[0].id);
  await database.query(
    "insert into sign_in_tries (ip_hash) select $1 from generate_series(1, $2)",
    [key, times],
  );
}

export const errorOf = (answer: { status: number; body: { error?: { code: string } } | null }) =>
  [answer.status, answer.body?.error?.code] as const;

/** Busy means nothing was saved, so try again as a person would. A slow computer can cause it. */
export async function untilNotBusy<T extends { status: number }>(
  send: () => Promise<T>,
): Promise<T> {
  const answer = await send();
  return answer.status === 503 ? untilNotBusy(send) : answer;
}
