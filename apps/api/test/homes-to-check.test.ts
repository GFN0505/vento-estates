import type { Home, HomesToCheck, HomeToCheck, RoleHolder } from "@vento-living/contracts";
import { endRole, withEstate } from "@vento-living/db";
import { testPhone, testUrls } from "@vento-living/db/testing";
import type { EstateRole } from "@vento-living/domain";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import {
  appoint,
  choose,
  codes,
  endAccess,
  history,
  newColleague,
  newCompany,
  opens,
  remove,
  runByCompany,
  tokenOnly,
  tryToAppoint,
} from "./company-helpers.ts";
import { addPerson, call, type Member, main, newEstate, signIn } from "./helpers.ts";

/** Sees every row, for looking behind the scenes and holding locks. */
const database = new pg.Client({ connectionString: testUrls("api").superuser });
beforeAll(() => database.connect());
afterAll(() => database.end());

type Signed = { token: string; estateId: string };
type Person = { fullName: string; phone: string };
const resident = (fullName = "A Resident"): Person => ({ fullName, phone: testPhone() });
const rounds = 6;
const errorOf = ({ status, body }: { status: number; body: { error?: { code: string } } | null }) =>
  [status, body?.error?.code] as const;

const read = async (who: Signed, limit = "") => {
  const { status, body } = await call("GET", `/estate/homes-to-check${limit}`, who);
  expect(status).toBe(200);
  return body as HomesToCheck;
};
const check = (who: Signed, ...homes: Pick<HomeToCheck, "homeId" | "seen">[]) =>
  call("POST", "/estate/homes-to-check/check", {
    ...who,
    body: { homes: homes.map(({ homeId, seen }) => ({ homeId, seen })) },
  });
const line = async (who: Signed, homeId: string) => {
  const found = (await read(who)).homes.find((home) => home.homeId === homeId);
  if (!found) throw new Error("That home isn't listed");
  return found;
};
const homeOf = async (who: Signed, homeId: string) =>
  (await call("GET", `/estate/homes/${homeId}`, who)).body.home as Home;

async function addPersonTo(by: Signed, homeId: string, body: object) {
  const { version } = await homeOf(by, homeId);
  return call("POST", `/estate/homes/${homeId}/occupancies`, { ...by, body: { version, ...body } });
}
let labels = 0;
/** A new home with this person as its owner. */
async function moveIn(by: Signed, person: Person, label = `House ${labels++}`) {
  const added = await call("POST", "/estate/homes", { ...by, body: { labels: [label] } });
  const homeId = added.body.homes[0].id as string;
  const moved = await addPersonTo(by, homeId, { kind: "owner", livesHere: true, person });
  expect(moved.status).toBe(201);
  return homeId;
}
const endRoleOf = (contact: Signed, { roleId }: { roleId: string }) =>
  call("DELETE", `/estate/roles/${roleId}`, contact);
const giveBack = (contact: Signed, personId: string, role: EstateRole) =>
  call("POST", "/estate/roles", { ...contact, body: { role, person: { personId } } });
const userIdOf = async (phone: string): Promise<string> =>
  (await database.query("select id from users where phone = $1", [phone])).rows[0].id;

/** Two managers, and a home that one of them added before they left. */
async function oneListed() {
  const contact = await newEstate();
  const gone = await addPerson(contact, "manager");
  const manager = await addPerson(contact, "manager");
  const homeId = await moveIn(gone, resident());
  expect((await read(contact)).total).toBe(0);
  expect((await endRoleOf(contact, gone)).status).toBe(204);
  return { contact, gone, manager, homeId };
}

describe("which homes are listed", () => {
  test.each(["manager", "committee", "staff", "guard"] as const)(
    "the home of a former %s, until someone checks it",
    async (role) => {
      const contact = await newEstate();
      const manager = await addPerson(contact, "manager");
      const by = role === "manager" || role === "committee" ? contact : manager;
      const former = await addPerson(by, role);
      const homeId = await moveIn(manager, { fullName: `A ${role}`, phone: former.phone }, "Home");
      expect(await read(contact)).toEqual({ total: 0, homes: [] });
      expect((await endRoleOf(contact, former)).status).toBe(204);
      const { total, homes } = await read(manager);
      expect(total).toBe(1);
      expect(homes).toEqual([
        {
          homeId,
          label: "Home",
          seen: expect.any(String),
          group: "one_by_one",
          mayCheck: true,
          people: [
            {
              id: expect.any(String),
              fullName: `A ${role}`,
              kind: "owner",
              livesHere: true,
              underId: null,
              lastDay: null,
              reasons: [role === "manager" ? "was_manager" : "had_role"],
              addedByResident: false,
              standsBehind: {
                did: "added",
                name: "A manager",
                at: expect.any(String),
                companyThen: null,
              },
            },
          ],
        },
      ]);
      // It still opens the estate.
      expect(await opens(former)).toEqual([]);
      // Having the role again changes nothing.
      expect((await giveBack(by, former.personId, role)).status).toBe(201);
      expect((await read(contact)).total).toBe(1);
      expect((await check(manager, homes[0] as HomeToCheck)).status).toBe(204);
      expect(await read(contact)).toEqual({ total: 0, homes: [] });
    },
  );

  test("someone who lost a role before they had a home", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const guard = await addPerson(manager, "guard");
    await endRoleOf(contact, guard);
    const homeId = await moveIn(manager, { fullName: "A guard", phone: guard.phone });
    expect(await line(contact, homeId)).toMatchObject({ people: [{ reasons: ["had_role"] }] });
  });

  test("a household member or an owner living elsewhere who lost a role", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const guard = await addPerson(manager, "guard");
    const staff = await addPerson(manager, "staff");
    const family = await moveIn(manager, resident("Main Person"));
    const underId = (await homeOf(manager, family)).current[0]?.id;
    const member = {
      kind: "household",
      underId,
      person: { fullName: "A guard", phone: guard.phone },
    };
    expect((await addPersonTo(manager, family, member)).status).toBe(201);
    const away = await moveIn(manager, { fullName: "A staff", phone: staff.phone });
    const { version, current } = await homeOf(manager, away);
    const path = `/estate/homes/${away}/occupancies/${current[0]?.id}/lives-here`;
    const body = { version, livesHere: false };
    expect((await call("POST", path, { ...manager, body })).status).toBe(200);
    expect((await read(contact)).total).toBe(0);
    await endRoleOf(contact, guard);
    await endRoleOf(contact, staff);
    expect(await line(contact, family)).toMatchObject({
      group: "one_by_one",
      people: [
        { fullName: "Main Person", reasons: [] },
        { fullName: "A guard", kind: "household", reasons: ["had_role"] },
      ],
    });
    expect(await line(contact, away)).toMatchObject({
      group: "one_by_one",
      people: [{ kind: "owner", livesHere: false, reasons: ["had_role"] }],
    });
  });

  test.each([
    ["without a gap", false],
    ["with a gap", true],
  ])("a company's manager made a manager by the contact, %s", async (_name, hasGap) => {
    const { contact, colleague } = await runByCompany();
    const homeId = await moveIn(colleague, resident());
    const { rows } = await database.query(
      "select id from estate_people where estate_id = $1 and phone = $2",
      [contact.estateId, colleague.phone],
    );
    const give = async () =>
      expect((await giveBack(contact, rows[0].id, "manager")).status).toBe(201);
    if (!hasGap) await give();
    await appoint(contact, await newCompany());
    if (hasGap) await give();
    expect(await opens(colleague)).toEqual(["manager"]);
    const { homes } = await read(contact);
    expect(homes.map((home) => [home.homeId, home.group])).toEqual(
      hasGap ? [[homeId, "recent"]] : [],
    );
  });

  test("a colleague never chosen, when the company is replaced, without saying who they work for", async () => {
    const { contact, company, colleague } = await runByCompany();
    const hidden = await newColleague(company, { fullName: "Quiet Colleague" });
    const hiddenHome = await moveIn(colleague, { fullName: hidden.fullName, phone: hidden.phone });
    const plainHome = await moveIn(colleague, resident());
    const next = await newCompany();
    const person = await newColleague(next, { fullName: "New Manager" });
    expect((await read(contact)).total).toBe(0);
    await appoint(contact, next);
    const manager = await choose(next, person, contact.estateId);
    for (const who of [contact, manager]) {
      const [one, two] = [await line(who, hiddenHome), await line(who, plainHome)];
      // The two lines differ in nothing but the names, ids and times.
      const plain = (home: HomeToCheck) => ({
        ...home,
        ...{ homeId: "", label: "", seen: "" },
        people: home.people.map((p) => ({
          ...p,
          ...{ id: "", fullName: "", standsBehind: { ...p.standsBehind, at: "" } },
        })),
      });
      expect(plain(one)).toEqual(plain(two));
      expect(one).toMatchObject({
        group: "recent",
        people: [
          {
            fullName: "Quiet Colleague",
            reasons: ["nobody_stands_behind"],
            standsBehind: {
              did: "added",
              name: colleague.fullName,
              companyThen: { name: company.name },
            },
          },
        ],
      });
    }
  });

  test("a company's manager who has a home is called a former manager, with no company", async () => {
    const { contact, company, colleague } = await runByCompany();
    const homeId = await moveIn(colleague, {
      fullName: colleague.fullName,
      phone: colleague.phone,
    });
    await endAccess(company, company, colleague.accessId);
    const listed = await line(contact, homeId);
    expect(listed).toMatchObject({
      group: "one_by_one",
      people: [
        {
          reasons: ["was_manager", "added_themselves", "nobody_stands_behind"],
          standsBehind: { did: "added", companyThen: null },
        },
      ],
    });
    expect(JSON.stringify(listed)).not.toContain(company.name);
  });

  test("a check lasts only while whoever made it manages, even if they come back", async () => {
    const { contact, manager, homeId } = await oneListed();
    expect((await check(manager, await line(manager, homeId))).status).toBe(204);
    expect((await read(contact)).total).toBe(0);
    await endRoleOf(contact, manager);
    const again = await line(contact, homeId);
    expect(again.people[0]?.standsBehind).toMatchObject({ did: "checked", name: "A manager" });
    await giveBack(contact, manager.personId, "manager");
    expect((await read(contact)).total).toBe(1);
    // The contact's check lasts while they are the contact.
    expect((await check(contact, await line(contact, homeId))).status).toBe(204);
    await endRoleOf(contact, manager);
    expect((await read(contact)).total).toBe(0);
  });

  test("the contact who was manager too loses nothing by ending that role", async () => {
    const contact = await newEstate();
    const person = { fullName: "Owner Contact", phone: contact.phone };
    const body = { role: "manager", person };
    const given = await call("POST", "/estate/roles", { ...contact, body });
    await moveIn(contact, person);
    await endRoleOf(contact, given.body);
    expect(await read(contact)).toEqual({ total: 0, homes: [] });
  });

  test("changing whether an owner lives there takes nothing off the list, and adds nothing", async () => {
    const { contact, manager, homeId } = await oneListed();
    const change = async (livesHere: boolean) => {
      const { version, current } = await homeOf(manager, homeId);
      const path = `/estate/homes/${homeId}/occupancies/${current[0]?.id}/lives-here`;
      const { status } = await call("POST", path, { ...manager, body: { version, livesHere } });
      expect(status).toBe(200);
    };
    const before = await line(contact, homeId);
    await change(false);
    const after = await line(contact, homeId);
    expect(after.people[0]?.standsBehind).toEqual(before.people[0]?.standsBehind);
    // What was on screen is out of date, though.
    expect(errorOf(await check(contact, before))).toEqual([409, "changed"]);
    expect((await check(contact, after)).status).toBe(204);
    await change(true);
    expect((await read(contact)).total).toBe(0);
  });

  test("everyone in the home is shown on its line, in groups and in name order", async () => {
    const contact = await newEstate();
    const gone = await addPerson(contact, "manager");
    const guard = await addPerson(gone, "guard");
    const last = await moveIn(gone, resident(), "House 10");
    const second = await moveIn(gone, resident("Main Person"), "House 2");
    const first = await moveIn(gone, { fullName: "A guard", phone: guard.phone }, "House 30");
    const underId = (await homeOf(gone, second)).current[0]?.id;
    const member = { kind: "household", underId, person: resident("Household Member") };
    expect((await addPersonTo(gone, second, member)).status).toBe(201);
    await endRoleOf(contact, guard);
    await endRoleOf(contact, gone);
    const { homes } = await read(contact);
    expect(homes.map(({ homeId, group }) => [homeId, group])).toEqual([
      [first, "one_by_one"],
      [second, "recent"],
      [last, "recent"],
    ]);
    expect(homes[1]?.people).toMatchObject([
      { fullName: "Main Person", kind: "owner", underId: null },
      { fullName: "Household Member", kind: "household", underId },
    ]);
    expect(await read(contact, "?limit=0")).toEqual({ total: 3, homes: [] });
    expect((await read(contact, "?limit=2")).homes).toEqual(homes.slice(0, 2));
    for (const limit of ["-1", "1001", "x", "", "1.5", "99999"]) {
      const { status, body } = await call("GET", `/estate/homes-to-check?limit=${limit}`, contact);
      expect([limit, status, body.error?.code]).toEqual([limit, 400, "invalid_input"]);
    }
  });
});

describe("checking", () => {
  test("is refused for your own home, by direct call too, unless you are the contact", async () => {
    const { contact, manager } = await oneListed();
    const homeId = await moveIn(manager, { fullName: "A manager", phone: manager.phone });
    await endRoleOf(contact, manager);
    await giveBack(contact, manager.personId, "manager");
    const own = await line(manager, homeId);
    expect(own.mayCheck).toBe(false);
    const refused = await check(manager, own);
    expect(errorOf(refused)).toEqual([409, "own_home"]);
    // A resident may have added them, so it says what they can do about it.
    expect(refused.body.error.message).toBe(
      "You're linked to this home, so you can't check it. The estate owner contact can. If you shouldn't be linked, a manager can end your link, or move out the main person.",
    );
    const other = (await read(manager)).homes.find((home) => home.mayCheck) as HomeToCheck;
    expect(errorOf(await check(manager, other, own))).toEqual([409, "own_home"]);
    expect((await line(contact, homeId)).mayCheck).toBe(true);
    expect((await read(contact)).total).toBe(2);

    const contactHome = await moveIn(manager, { fullName: "Owner Contact", phone: contact.phone });
    await call("DELETE", `/estate/people/${manager.personId}/roles`, contact);
    const mine = await line(contact, contactHome);
    expect(mine.mayCheck).toBe(true);
    expect((await check(contact, mine)).status).toBe(204);
  });

  test("several at once, but never one that must be checked alone", async () => {
    const contact = await newEstate();
    const gone = await addPerson(contact, "manager");
    const guard = await addPerson(gone, "guard");
    await moveIn(gone, { fullName: "A guard", phone: guard.phone });
    await moveIn(gone, { fullName: "A manager", phone: gone.phone });
    for (let n = 0; n < 3; n++) await moveIn(gone, resident());
    await endRoleOf(contact, guard);
    await endRoleOf(contact, gone);
    const { homes } = await read(contact);
    const groups = homes.map(({ group }) => group);
    expect(groups).toEqual(["one_by_one", "one_by_one", "recent", "recent", "recent"]);
    const [one, two, ...rest] = homes as [HomeToCheck, HomeToCheck, ...HomeToCheck[]];
    for (const together of [
      [one, two],
      [one, ...rest],
    ]) {
      expect(errorOf(await check(contact, ...together))).toEqual([409, "check_one_by_one"]);
    }
    expect((await read(contact)).total).toBe(5);
    expect((await check(contact, ...rest)).status).toBe(204);
    expect((await check(contact, one)).status).toBe(204);
    expect((await check(contact, two)).status).toBe(204);
    expect((await read(contact)).total).toBe(0);
    // One entry for each home, with ids for us that screens don't get.
    const entries = await history(contact, "home.checked");
    expect(entries).toHaveLength(5);
    expect(entries[0]).toMatchObject({
      actorName: "Owner Contact",
      homeLabel: two.label,
      personName: null,
      details: {},
    });
    const { rows } = await database.query(
      "select details from audit_log where estate_id = $1 and action = 'home.checked' order by id",
      [contact.estateId],
    );
    const ids = rows.map(({ details }) => details);
    expect(ids.at(-1)).toEqual({ occupancyIds: two.people.map(({ id }) => id) });
    for (const details of ids) expect(Object.keys(details)).toEqual(["occupancyIds"]);
  });

  test("saves nothing if one of them has changed, isn't listed or isn't here", async () => {
    const { contact, gone, manager, homeId } = await oneListed();
    await giveBack(contact, gone.personId, "manager");
    const quiet = await moveIn(manager, resident());
    const listed = await line(contact, homeId);
    const elsewhere = await oneListed();
    const theirs = await line(elsewhere.contact, elsewhere.homeId);
    const wrong: [HomeToCheck | { homeId: string; seen: string }, number, string][] = [
      [{ homeId: quiet, seen: listed.seen }, 409, "changed"],
      [theirs, 404, "not_found"],
      [{ homeId: crypto.randomUUID(), seen: listed.seen }, 404, "not_found"],
      [listed, 400, "invalid_input"],
    ];
    for (const [home, ...answer] of wrong) {
      expect(errorOf(await check(contact, listed, home))).toEqual(answer);
    }
    expect(errorOf(await check(contact))).toEqual([400, "invalid_input"]);
    const many = Array.from({ length: 51 }, () => ({ homeId: crypto.randomUUID(), seen: "x" }));
    expect(errorOf(await check(contact, ...many))).toEqual([400, "invalid_input"]);
    expect(await line(contact, homeId)).toEqual(listed);
    expect((await read(elsewhere.contact)).total).toBe(1);
    expect(await history(contact, "home.checked")).toEqual([]);
  });

  test("covers only the people shown", async () => {
    const { contact, manager, homeId } = await oneListed();
    const before = await line(contact, homeId);
    const underId = before.people[0]?.id;
    const member = { kind: "household", underId, person: resident("New Member") };
    expect((await addPersonTo(manager, homeId, member)).status).toBe(201);
    expect(errorOf(await check(contact, before))).toEqual([409, "changed"]);
    // A last day that passes, with nobody changing anything.
    const shown = await line(contact, homeId);
    expect(shown.people).toHaveLength(2);
    await database.query("set session_replication_role = replica");
    await database.query(
      `update occupancies set own_ends_at = now() + interval '1 second',
         ends_at = now() + interval '1 second' where id = $1`,
      [shown.people[1]?.id],
    );
    await database.query("set session_replication_role = origin");
    await vi.waitFor(async () => expect((await line(contact, homeId)).people).toHaveLength(1), {
      timeout: 5000,
    });
    expect(errorOf(await check(contact, shown))).toEqual([409, "changed"]);
    expect((await check(contact, await line(contact, homeId))).status).toBe(204);
  });
});

describe("who may see the list", () => {
  test("nobody but the contact and managers, on any of its routes", async () => {
    const { contact, company, colleague } = await runByCompany();
    const person = resident();
    const homeId = await moveIn(colleague, person);
    const body = { homes: [{ homeId, seen: "x" }] };
    const asks = (who: Partial<Signed>) =>
      Promise.all([
        call("GET", "/estate/homes-to-check?limit=0", who),
        call("POST", "/estate/homes-to-check/check", { ...who, body }),
      ]);
    const inside = [
      await addPerson(contact, "committee"),
      await addPerson(colleague, "staff"),
      await addPerson(colleague, "guard"),
      { token: await signIn(person.phone), estateId: contact.estateId },
    ];
    for (const who of inside)
      expect(codes(await asks(who))).toEqual(["not_allowed", "not_allowed"]);
    const outside = [await newEstate(), company].map(({ token }) => token);
    for (const token of outside) {
      const answers = await asks({ token, estateId: contact.estateId });
      expect(codes(answers)).toEqual(["no_estate_access", "no_estate_access"]);
    }
    expect(codes(await asks({ estateId: contact.estateId }))).toEqual(["signed_out", "signed_out"]);
    for (const who of [contact, colleague]) expect((await read(who)).total).toBe(0);
  });

  test("the people list names the homes of those with a role to end, for the same two", async () => {
    const { contact, company, colleague } = await runByCompany();
    const guard = await addPerson(colleague, "guard");
    const committee = await addPerson(contact, "committee");
    const homeIds = [
      await moveIn(colleague, { fullName: "A guard", phone: guard.phone }, "House 10"),
      await moveIn(colleague, { fullName: "A guard", phone: guard.phone }, "House 9"),
    ];
    await moveIn(colleague, { fullName: colleague.fullName, phone: colleague.phone });
    const homesOf = async (who: Signed) =>
      new Map(
        ((await call("GET", "/estate/people", who)).body.people as RoleHolder[]).map((person) => [
          person.phone,
          person.homes,
        ]),
      );
    for (const who of [contact, colleague]) {
      const homes = await homesOf(who);
      expect(homes.get(guard.phone)).toEqual([
        { id: homeIds[1], label: "House 9" },
        { id: homeIds[0], label: "House 10" },
      ]);
      expect(homes.get(committee.phone)).toEqual([]);
      // Here only through the company, so a home beside them would say where a resident works.
      expect(homes.get(colleague.phone)).toBeNull();
    }
    expect([...(await homesOf(committee)).values()]).toEqual([null, null, null, null]);
    // The company's own pages say nothing about homes.
    const pages = await call("GET", `/companies/${company.id}/people`, tokenOnly(company));
    expect(JSON.stringify(pages.body)).not.toContain("House");
  });
});

/** Busy means nothing was saved, so try again as a person would. A slow computer can cause it. */
async function untilNotBusy<T extends { status: number }>(send: () => Promise<T>): Promise<T> {
  const answer = await send();
  return answer.status === 503 ? untilNotBusy(send) : answer;
}

describe("two things at once", () => {
  test("two checks, or a double tap: one check and one entry", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, manager, homeId } = await oneListed();
      const home = await line(contact, homeId);
      const answers = await Promise.all([
        untilNotBusy(() => check(contact, home)),
        untilNotBusy(() => check(contact, home)),
        untilNotBusy(() => check(manager, home)),
      ]);
      expect(codes(answers)).toEqual([204, "changed", "changed"]);
      expect(await history(contact, "home.checked")).toHaveLength(1);
    }
  });

  test("two checks of the same homes in opposite orders never block each other", async () => {
    const contact = await newEstate();
    const gone = await addPerson(contact, "manager");
    const manager = await addPerson(contact, "manager");
    for (let n = 0; n < 8; n++) await moveIn(gone, resident());
    await endRoleOf(contact, gone);
    const { homes } = await read(contact);
    const answers = await Promise.all([
      untilNotBusy(() => check(contact, ...homes)),
      untilNotBusy(() => check(manager, ...[...homes].reverse())),
    ]);
    expect(codes(answers)).toEqual([204, "changed"]);
    expect(await history(contact, "home.checked")).toHaveLength(8);
  });

  test("someone added or moved out: the check covers what was shown or is refused", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, manager, homeId } = await oneListed();
      const home = await line(contact, homeId);
      const mainId = home.people[0]?.id;
      const { version } = await homeOf(manager, homeId);
      const change =
        round % 2
          ? () =>
              call("POST", `/estate/homes/${homeId}/occupancies`, {
                ...manager,
                body: { version, kind: "household", underId: mainId, person: resident() },
              })
          : () =>
              call("POST", `/estate/homes/${homeId}/occupancies/${mainId}/end`, {
                ...manager,
                body: { version, lastDay: null },
              });
      const [checked, changed] = await Promise.all([
        untilNotBusy(() => check(contact, home)),
        untilNotBusy(change),
      ]);
      // Whichever came first, the other was told to look again.
      expect([checked.status === 204, changed.status < 300].sort()).toEqual([false, true]);
      expect(codes([checked.status === 204 ? changed : checked])).toEqual(["changed"]);
      const { rows } = await database.query(
        "select count(*)::int as n from occupancies where home_id = $1 and checked_at is not null",
        [homeId],
      );
      expect(rows[0].n).toBe(checked.status === 204 ? 1 : 0);
    }
  });

  test("the person's role ends: their home is listed afterwards, whichever came first", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, gone, manager } = await oneListed();
      await giveBack(contact, gone.personId, "manager");
      const guard = await addPerson(manager, "guard");
      const homeId = await moveIn(gone, { fullName: "A guard", phone: guard.phone });
      const back = await call("DELETE", `/estate/people/${gone.personId}/roles`, contact);
      expect(back.status).toBe(204);
      const home = await line(contact, homeId);
      expect(home.people[0]?.reasons).toEqual(["nobody_stands_behind"]);
      const [checked, ended] = await Promise.all([
        untilNotBusy(() => check(contact, home)),
        untilNotBusy(() => endRoleOf(contact, guard)),
      ]);
      expect(ended.status).toBe(204);
      expect([204, "changed"]).toContain(codes([checked])[0]);
      expect((await line(contact, homeId)).people[0]?.reasons).toContain("had_role");
    }
  });

  test("a check waits for a role that is being ended, then sees the loss", async () => {
    const { contact, gone, manager } = await oneListed();
    await giveBack(contact, gone.personId, "manager");
    const guard = await addPerson(manager, "guard");
    const homeId = await moveIn(gone, { fullName: "A guard", phone: guard.phone });
    await call("DELETE", `/estate/people/${gone.personId}/roles`, contact);
    const home = await line(contact, homeId);
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let started = (_pid: number) => {};
    const isOpen = new Promise<number>((resolve) => {
      started = resolve;
    });
    const claim = { userId: await userIdOf(contact.phone), estateId: contact.estateId };
    const ending = withEstate(main.db, claim, async (access) => {
      await endRole(access, guard.roleId);
      const { rows } = await access.tx.execute<{ pid: number }>("select pg_backend_pid() as pid");
      started(rows[0]?.pid ?? 0);
      await held;
    });
    const pid = await isOpen;
    const checking = check(contact, home);
    const waiting = "select 1 from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))";
    await vi
      .waitFor(async () => expect((await database.query(waiting, [pid])).rows).toHaveLength(1), {
        interval: 10,
      })
      .finally(finish);
    await ending;
    expect(errorOf(await checking)).toEqual([409, "changed"]);
    expect((await line(contact, homeId)).people[0]?.reasons).toContain("had_role");
  });

  test("the company ends the person's access: their home is listed afterwards", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, company, colleague } = await runByCompany();
      const other = await choose(company, await newColleague(company), contact.estateId);
      const homeId = await moveIn(colleague, { fullName: other.fullName, phone: other.phone });
      expect((await endAccess(company, company, colleague.accessId)).status).toBe(204);
      const home = await line(contact, homeId);
      const ending =
        round % 2
          ? () => endAccess(company, company, other.accessId)
          : () => remove(company, company, other.id);
      const [checked, ended] = await Promise.all([
        untilNotBusy(() => check(contact, home)),
        untilNotBusy(ending),
      ]);
      expect(ended.status).toBe(204);
      expect([204, "changed"]).toContain(codes([checked])[0]);
      expect((await line(contact, homeId)).people[0]?.reasons).toContain("was_manager");
    }
  });

  test("the checker's role ends: the home stays listed, and their next try is refused", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, manager, homeId } = await oneListed();
      const home = await line(manager, homeId);
      const [checked, ended] = await Promise.all([
        untilNotBusy(() => check(manager, home)),
        untilNotBusy(() => endRoleOf(contact, manager)),
      ]);
      expect(ended.status).toBe(204);
      expect([204, "no_estate_access"]).toContain(codes([checked])[0]);
      expect((await read(contact)).total).toBe(1);
      expect(errorOf(await check(manager, home))).toEqual([404, "no_estate_access"]);
    }
  });

  test("the company is replaced: a check by its manager doesn't outlive it", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, company, colleague } = await runByCompany();
      const first = await choose(company, await newColleague(company), contact.estateId);
      const homeId = await moveIn(first, resident());
      await endAccess(company, company, first.accessId);
      const home = await line(colleague, homeId);
      const next = await newCompany();
      const [checked, replaced] = await Promise.all([
        untilNotBusy(() => check(colleague, home)),
        untilNotBusy(() => tryToAppoint(contact as Member, next)),
      ]);
      expect(replaced.status).toBe(201);
      expect([204, "no_estate_access"]).toContain(codes([checked])[0]);
      expect((await read(contact)).total).toBe(1);
    }
  });

  test.each([
    ["the home", "select id from homes where id = $1 for update"],
    [
      "a person in it",
      "select take_person(person_id) from occupancies where home_id = $1 and ends_at is null",
    ],
  ])("a wait for %s of over half a second is busy, and saves nothing", async (_name, lock) => {
    const { contact, homeId } = await oneListed();
    const home = await line(contact, homeId);
    await database.query("begin");
    try {
      await database.query(lock, [homeId]);
      expect(errorOf(await check(contact, home))).toEqual([503, "busy"]);
    } finally {
      await database.query("rollback");
    }
    expect(await line(contact, homeId)).toEqual(home);
    expect(await history(contact, "home.checked")).toEqual([]);
    expect((await check(contact, home)).status).toBe(204);
  });
});
