import type { HomesToCheck } from "@vento-living/contracts";
import { expect, test } from "vitest";
import {
  appoint,
  choose,
  history,
  newColleague,
  newCompany,
  runByCompany,
} from "./company-helpers.ts";
import { addPerson, call, signIn } from "./helpers.ts";
import {
  add,
  addMember,
  database,
  errorOf,
  homeOf,
  letAnswer,
  moveIn,
  moveOut,
  myHomes,
  newHome,
  removeMember,
  type Signed,
  see,
  seen,
  someone,
} from "./resident-helpers.ts";

const noHome = [404, "no_home_access"];
const noEstate = [404, "no_estate_access"];
const listed = async (who: Signed) =>
  (await call("GET", "/estate/homes-to-check", who)).body as HomesToCheck;
const checkAll = async (by: Signed) => {
  for (const { homeId, seen } of (await listed(by)).homes) {
    const body = { homes: [{ homeId, seen }] };
    expect((await call("POST", "/estate/homes-to-check/check", { ...by, body })).status).toBe(204);
  }
};

test("a home from its first tenant to an owner, through two changes of company", async () => {
  const { contact, colleague } = await runByCompany();
  const homeId = await newHome(colleague, "Home Of Many");
  const otherHome = await newHome(colleague, "Neighbour's");
  const tenant = await moveIn(colleague, homeId, { kind: "tenant" }, someone("Tola Tenant"));
  const known = await moveIn(
    colleague,
    otherHome,
    { kind: "tenant" },
    someone("Secret Estate Name"),
  );
  const guard = await addPerson(colleague, "guard");

  // The tenant adds everyone they can think of.
  const fresh = await addMember(tenant, someone("Bola Typed"));
  const alias = await addMember(tenant, { ...known.person, fullName: "Nickname" });
  const blocked = someone("Blocked Typed");
  expect((await add(tenant, homeId, blocked)).status).toBe(201);
  await database.query("update users set status = 'blocked' where phone = $1", [blocked.phone]);
  expect((await add(tenant, homeId, blocked)).status).toBe(201);
  await expect(signIn(blocked.phone)).rejects.toThrow();
  await addMember(tenant, { fullName: "Uncle G", phone: guard.phone });
  expect(errorOf(await add(tenant, homeId, tenant.person))).toEqual([409, "own_number"]);
  expect(errorOf(await add(tenant, homeId, { ...fresh.person, fullName: "Bola Again" }))).toEqual([
    409,
    "already_in_home",
  ]);
  await letAnswer(tenant, homeId, alias.linkId);
  expect((await seen(alias)).me).toMatchObject({ kind: "household", answersGate: true });
  expect((await myHomes(alias)).map(({ kind }) => kind).sort()).toEqual(["household", "tenant"]);
  // Nobody has lost anything yet, so there is nothing to check.
  expect((await listed(contact)).total).toBe(0);

  const removed = await removeMember(tenant, homeId, alias.linkId);
  expect(removed.body.home.people).toHaveLength(3);
  expect(errorOf(await see(alias, homeId))).toEqual(noHome);
  expect((await seen(known)).canManage).toBe(true);

  // The tenant moves out, and everyone they added goes too.
  expect((await moveOut(colleague, homeId, tenant.linkId)).status).toBe(200);
  for (const who of [tenant, fresh]) expect(errorOf(await see(who, homeId))).toEqual(noEstate);
  expect(errorOf(await see({ ...guard }, homeId))).toEqual(noHome);
  expect((await homeOf(colleague, homeId)).current).toEqual([]);

  // The owner moves in and adds the same number, by another name.
  const owner = await moveIn(
    colleague,
    homeId,
    { kind: "owner", livesHere: true },
    someone("Ola Owner"),
  );
  expect(await seen(owner)).toMatchObject({ people: [], placesLeft: 10 });
  const again = await addMember(owner, { ...fresh.person, fullName: "My Cousin" });
  expect(again.linkId).not.toBe(fresh.linkId);
  expect((await seen(again)).me.answersGate).toBe(false);
  // The session from before opens it again, and the old link can't be touched by anyone.
  expect((await see(fresh, homeId)).body.home.me.id).toBe(again.linkId);
  for (const change of [removeMember, letAnswer]) {
    expect(errorOf(await change(owner, homeId, fresh.linkId))).toEqual([404, "not_found"]);
  }
  await letAnswer(owner, homeId, again.linkId);
  const { current, past } = await homeOf(colleague, homeId);
  expect(current.map(({ fullName }) => fullName)).toEqual(["Ola Owner", "Bola Typed"]);
  expect(past.map(({ fullName }) => fullName).sort()).toEqual([
    "A guard",
    "Blocked Typed",
    "Bola Typed",
    "Secret Estate Name",
    "Tola Tenant",
  ]);

  // The company is replaced. Only people who still live there are listed.
  const second = await newCompany("Second Company");
  await appoint(contact, second);
  const next = await choose(second, await newColleague(second), contact.estateId);
  const lines = await listed(next);
  expect(lines.homes.map(({ label }) => label)).toEqual(["Home Of Many", "Neighbour's"]);
  expect(lines.homes[0]).toMatchObject({
    group: "recent",
    people: [
      { fullName: "Ola Owner", addedByResident: false, standsBehind: { did: "added" } },
      {
        fullName: "Bola Typed",
        addedByResident: true,
        standsBehind: null,
        reasons: ["nobody_stands_behind"],
      },
    ],
  });
  // The household carries on meanwhile, and a check changes none of it.
  expect((await seen(again)).me.answersGate).toBe(true);
  await checkAll(next);
  expect((await listed(contact)).total).toBe(0);
  expect((await seen(owner)).people).toMatchObject([
    { name: "My Cousin", addedByEstate: false, mine: { answersGate: true } },
  ]);

  // Added after the check, so covered by whoever made it. The first company's person isn't.
  await addMember(owner, someone("After The Check"));
  expect((await listed(contact)).total).toBe(0);
  await addMember(owner, { fullName: "A Friend", phone: colleague.phone });
  const friend = (await listed(contact)).homes[0];
  expect(friend).toMatchObject({ label: "Home Of Many", group: "one_by_one" });
  expect(friend?.people.map(({ fullName, reasons }) => [fullName, reasons])).toEqual([
    ["Ola Owner", []],
    ["Bola Typed", []],
    ["After The Check", []],
    ["Company Colleague", ["was_manager"]],
  ]);
  expect(friend?.people.at(-1)).toMatchObject({ addedByResident: true, standsBehind: null });
  expect(JSON.stringify(friend?.people.at(-1))).not.toMatch(/company \d/i);

  // The second company goes. Each line says what is true of that person.
  await appoint(contact, await newCompany("Third Company"));
  expect((await listed(contact)).homes[0]?.people).toMatchObject([
    { standsBehind: { did: "checked", companyThen: { name: "Second Company" } } },
    { addedByResident: true, standsBehind: { did: "checked" } },
    { addedByResident: true, standsBehind: null, reasons: ["nobody_stands_behind"] },
    { addedByResident: true, standsBehind: null, reasons: ["was_manager", "nobody_stands_behind"] },
  ]);

  const byResidents = (await history(contact, "occupancy."))
    .filter(({ actorName }) => ["Ola Owner", "Tola Tenant"].includes(actorName ?? ""))
    .map(({ action, actorName, personName }) => `${actorName}: ${action} ${personName}`)
    .reverse();
  expect(byResidents).toEqual([
    "Tola Tenant: occupancy.added Bola Typed",
    "Tola Tenant: occupancy.added Secret Estate Name",
    "Tola Tenant: occupancy.added Blocked Typed",
    "Tola Tenant: occupancy.added A guard",
    "Tola Tenant: occupancy.gate_answers_changed Secret Estate Name",
    "Tola Tenant: occupancy.ended Secret Estate Name",
    "Ola Owner: occupancy.added Bola Typed",
    "Ola Owner: occupancy.gate_answers_changed Bola Typed",
    "Ola Owner: occupancy.added After The Check",
    "Ola Owner: occupancy.added Company Colleague",
  ]);
});

test("a move-out that is set and then cancelled leaves the household and the switch as they were", async () => {
  const { colleague } = await runByCompany();
  const homeId = await newHome(colleague);
  const tenant = await moveIn(colleague, homeId, { kind: "tenant" });
  const member = await addMember(tenant);
  await letAnswer(tenant, homeId, member.linkId);
  const before = await seen(tenant);
  const change = async (what: string, body: object) => {
    const { version } = await homeOf(colleague, homeId);
    const path = `/estate/homes/${homeId}/occupancies/${tenant.linkId}/${what}`;
    expect((await call("POST", path, { ...colleague, body: { version, ...body } })).status).toBe(
      200,
    );
  };
  await change("end", { lastDay: "2099-12-31" });
  // Someone added now stops on the same day.
  const late = await addMember(tenant);
  expect((await seen(late)).me.lastDay).toBe("2099-12-31");
  expect((await seen(member)).me).toMatchObject({ lastDay: "2099-12-31", answersGate: true });
  await change("cancel-end", {});
  expect((await seen(late)).me.lastDay).toBeNull();
  await removeMember(tenant, homeId, late.linkId);
  expect(await seen(tenant)).toEqual(before);
});
