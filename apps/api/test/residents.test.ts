import type { MyHome } from "@vento-living/contracts";
import pg from "pg";
import { describe, expect, test, vi } from "vitest";
import { keyedHasher } from "../src/secrets.ts";
import { history, runByCompany } from "./company-helpers.ts";
import { addPerson, call, newEstate, signIn } from "./helpers.ts";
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
  type Person,
  removeMember,
  type Signed,
  see,
  seen,
  someone,
  useSwitches,
  withTenant,
} from "./resident-helpers.ts";

const noHome = [404, "no_home_access"];
const noEstate = [404, "no_estate_access"];
const notAllowed = [403, "not_allowed"];
const text = expect.any(String);

describe("the homes someone has", () => {
  test("are listed by estate, then name, with how they are linked", async () => {
    const one = await withTenant();
    const two = await withTenant();
    const { person } = one.tenant;
    await database.query("update estates set name = $2 where id = $1", [
      one.contact.estateId,
      "Zebra Court",
    ]);
    const tenth = await newHome(two.manager, "Flat 10");
    await moveIn(two.manager, tenth, { kind: "owner", livesHere: false }, person);
    const second = await newHome(two.manager, "Flat 2");
    await moveIn(two.manager, second, { kind: "tenant" }, person);
    const line = (signed: Signed, estateName: string, homeId: string, rest: object) => ({
      ...{ estateId: signed.estateId, estateName, homeId },
      ...rest,
    });
    const { label } = await homeOf(one.manager, one.homeId);
    expect(await myHomes(one.tenant)).toEqual([
      line(two.contact, "Palm Court", second, { label: "Flat 2", kind: "tenant", livesHere: true }),
      line(two.contact, "Palm Court", tenth, {
        ...{ label: "Flat 10", kind: "owner", livesHere: false },
      }),
      line(one.contact, "Zebra Court", one.homeId, { label, kind: "tenant", livesHere: true }),
    ]);
  });

  test("are none for someone with only a role, and one that ended isn't there", async () => {
    const { contact, manager, homeId, tenant } = await withTenant();
    expect(await myHomes(contact)).toEqual([]);
    expect(await myHomes(manager)).toEqual([]);
    expect(await myHomes(tenant)).toHaveLength(1);
    await moveOut(manager, homeId, tenant.linkId);
    expect(await myHomes(tenant)).toEqual([]);
    expect(errorOf(await call("GET", "/me/homes"))).toEqual([401, "signed_out"]);
  });
});

describe("what each person sees", () => {
  test("the tenant and an owner living there see everyone, and change only their own", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const owner = await moveIn(
      manager,
      homeId,
      { kind: "owner", livesHere: true },
      someone("The Owner"),
    );
    const byEstate = await moveIn(
      manager,
      homeId,
      { kind: "household", underId: owner.linkId },
      someone("From The Estate"),
    );
    const byTenant = await addMember(tenant, someone("Typed By Tenant"));
    const shared = { lastDay: null, since: text };
    const people = (mine: "owner" | "tenant") => [
      ...(mine === "owner"
        ? [{ id: tenant.linkId, name: "The Tenant", kind: "tenant", addedByEstate: true }]
        : [{ id: owner.linkId, name: "The Owner", kind: "owner", addedByEstate: true }]
      ).map((person) => ({ ...person, ...shared, mine: null })),
      {
        ...{ id: byEstate.linkId, name: "From The Estate", kind: "household", ...shared },
        addedByEstate: true,
        mine: mine === "owner" ? { phone: null, answersGate: false } : null,
      },
      {
        ...{ id: byTenant.linkId, name: "Typed By Tenant", kind: "household", ...shared },
        addedByEstate: false,
        mine: mine === "tenant" ? { phone: byTenant.person.phone, answersGate: false } : null,
      },
    ];
    const { label } = await homeOf(manager, homeId);
    const home = { id: homeId, label, canManage: true, placesLeft: 9 };
    const me = { livesHere: true, lastDay: null, answersGate: true };
    expect(await seen(owner)).toEqual({
      ...home,
      me: { id: owner.linkId, kind: "owner", ...me },
      people: people("owner"),
    });
    expect(await seen(tenant)).toEqual({
      ...home,
      me: { id: tenant.linkId, kind: "tenant", ...me },
      people: people("tenant"),
    });
    // Each can change only those under them, by the API itself.
    expect(errorOf(await removeMember(owner, homeId, byTenant.linkId))).toEqual(notAllowed);
    expect(errorOf(await letAnswer(owner, homeId, byTenant.linkId))).toEqual(notAllowed);
    expect(errorOf(await removeMember(tenant, homeId, byEstate.linkId))).toEqual(notAllowed);
    for (const main of [owner, tenant]) {
      expect(errorOf(await removeMember(main, homeId, owner.linkId))).toEqual(notAllowed);
      expect(errorOf(await removeMember(main, homeId, tenant.linkId))).toEqual(notAllowed);
    }
    // And one the estate added can be removed.
    expect((await removeMember(owner, homeId, byEstate.linkId)).status).toBe(200);
  });

  test("a household member, and an owner living elsewhere, see only the home and their own link", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    const away = await moveIn(manager, homeId, { kind: "owner", livesHere: false });
    const { label } = await homeOf(manager, homeId);
    const home = { id: homeId, label, canManage: false, placesLeft: null, people: [] };
    const me = { lastDay: null, answersGate: false };
    expect(await seen(member)).toEqual({
      ...home,
      me: { id: member.linkId, kind: "household", livesHere: true, ...me },
    });
    expect(await seen(away)).toEqual({
      ...home,
      me: { id: away.linkId, kind: "owner", livesHere: false, ...me },
    });
    // The tenant isn't told about the owner either, even if they somehow have the link's id.
    expect((await seen(tenant)).people.map((person) => person.id)).toEqual([member.linkId]);
    expect(errorOf(await removeMember(tenant, homeId, away.linkId))).toEqual([404, "not_found"]);
  });

  test("a last day shows for them and for their household", async () => {
    const { manager, homeId, tenant } = await withTenant();
    await addMember(tenant);
    const { version } = await homeOf(manager, homeId);
    await call("POST", `/estate/homes/${homeId}/occupancies/${tenant.linkId}/end`, {
      ...manager,
      body: { version, lastDay: "2099-12-31" },
    });
    expect(await seen(tenant)).toMatchObject({
      me: { lastDay: "2099-12-31" },
      people: [{ lastDay: "2099-12-31" }],
    });
  });
});

describe("criterion 6: nothing says whether the estate knows a number", () => {
  /** What the database was asked while this ran, with $1 in place of each value. */
  async function statementsOf<T>(work: () => Promise<T>) {
    const asked: string[] = [];
    const real = pg.Client.prototype.query;
    const spy = vi.spyOn(pg.Client.prototype, "query").mockImplementation(function (
      this: pg.Client,
      ...args: unknown[]
    ) {
      const [query] = args as [string | { text: string }];
      asked.push(typeof query === "string" ? query : query.text);
      return (real as (...args: unknown[]) => unknown).apply(this, args);
    } as never);
    try {
      return { result: await work(), asked };
    } finally {
      spy.mockRestore();
    }
  }

  test("the same answer, statements and headers for every kind of number", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const guard = await addPerson(manager, "guard");
    const former = await addPerson(manager, "guard");
    await call("DELETE", `/estate/roles/${former.roleId}`, contact);
    const block = (phone: string) =>
      database.query("update users set status = 'blocked' where phone = $1", [phone]);
    const inEstate = async (fullName: string) => {
      const person = someone(fullName);
      await moveIn(manager, await newHome(manager), { kind: "tenant" }, person);
      return person.phone;
    };
    const elsewhere = (await withTenant()).tenant.person.phone;
    const blocked = await inEstate("Typed Name");
    await block(blocked);
    const blockedElsewhere = (await withTenant()).tenant.person.phone;
    await block(blockedElsewhere);
    const phones = {
      new: someone().phone,
      "known by the same name": await inEstate("Typed Name"),
      "known by another name": await inEstate("Secret Estate Name"),
      blocked,
      "blocked, and not in this estate": blockedElsewhere,
      "known in another estate": elsewhere,
      "a guard": guard.phone,
      "a former guard": former.phone,
      "the manager": manager.phone,
      "the contact": contact.phone,
    };

    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const answers = [];
    for (const [kind, phone] of Object.entries(phones)) {
      const homeId = await newHome(manager, "Same Name");
      const tenant = await moveIn(manager, homeId, { kind: "tenant" });
      const { result, asked } = await statementsOf(() =>
        add(tenant, homeId, { fullName: "Typed Name", phone }),
      );
      const { status, body, headers } = result;
      expect(JSON.stringify(body), kind).not.toContain("Secret");
      expect(body.home.people[0].mine.phone).toBe(phone);
      const same = JSON.stringify(body)
        .replaceAll(phone, "PHONE")
        .replaceAll(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "ID")
        .replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME");
      answers.push({ kind, status, same, asked, headers: [...headers.keys()].sort() });
      // And the next time they look.
      expect((await seen(tenant)).people[0]?.name, kind).toBe("Typed Name");
      await call("PATCH", `/estate/homes/${homeId}`, {
        ...manager,
        body: { version: (await homeOf(manager, homeId)).version, label: `Was ${homeId}` },
      });
    }
    const [first, ...others] = answers;
    expect(first?.status).toBe(201);
    expect(first?.asked.length).toBeGreaterThan(10);
    for (const other of others) expect(other).toEqual({ ...first, kind: other.kind });
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
    // A blocked person still can't sign in.
    const code = await call("POST", "/auth/code", { body: { phone: blocked } });
    expect(code.status).toBe(200);
    await expect(signIn(blocked)).rejects.toThrow();
  }, 60_000);

  test("the estate keeps its own name, and a new number gets the one typed", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const known = someone("Estate Name");
    await moveIn(manager, await newHome(manager), { kind: "tenant" }, known);
    await addMember(tenant, { ...known, fullName: "Nickname" });
    const fresh = await addMember(tenant, someone("Typed First"));
    expect((await homeOf(manager, homeId)).current.map(({ fullName }) => fullName)).toEqual([
      "The Tenant",
      "Estate Name",
      "Typed First",
    ]);
    // The manager corrects it. The resident still sees what they typed.
    const personId = (await homeOf(manager, homeId)).current[2]?.personId;
    const body = { fullName: "Corrected", previousName: "Typed First" };
    expect((await call("PATCH", `/estate/people/${personId}`, { ...manager, body })).status).toBe(
      200,
    );
    expect((await seen(tenant)).people.map(({ name }) => name)).toEqual([
      "Nickname",
      "Typed First",
    ]);
    // An owner living there sees what was typed too, and no number.
    const owner = await moveIn(manager, homeId, { kind: "owner", livesHere: true });
    const { people } = await seen(owner);
    expect(people.map(({ name }) => name)).toEqual(["The Tenant", "Nickname", "Typed First"]);
    const answer = JSON.stringify(people);
    for (const secret of ["Estate Name", "Corrected", known.phone, fresh.person.phone]) {
      expect(answer).not.toContain(secret);
    }
  });

  test("nothing a resident is answered has the id of a person", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    const ids = (await homeOf(manager, homeId)).current.map(({ personId }) => personId);
    const answers = [
      await see(tenant, homeId),
      await letAnswer(tenant, homeId, member.linkId),
      await removeMember(tenant, homeId, member.linkId),
      await add(tenant, homeId, member.person),
      await call("GET", "/me/homes", { token: tenant.token }),
    ];
    for (const { status, body } of answers) {
      expect(status).toBeLessThan(300);
      for (const personId of ids) expect(JSON.stringify(body)).not.toContain(personId);
      expect(JSON.stringify(body)).not.toMatch(/person_?id/i);
    }
  });

  test("the eleventh try in an hour is refused, across all their homes", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const secondHome = await newHome(manager);
    await moveIn(manager, secondHome, { kind: "tenant" }, tenant.person);
    const elsewhere = await withTenant();
    const thirdHome = await newHome(elsewhere.manager);
    const abroad = await moveIn(elsewhere.manager, thirdHome, { kind: "tenant" }, tenant.person);
    // Tries that are refused count too.
    for (let n = 0; n < 4; n++) {
      expect(errorOf(await add(tenant, homeId, tenant.person))).toEqual([409, "own_number"]);
    }
    const first = someone();
    expect((await add(tenant, homeId, first)).status).toBe(201);
    for (let n = 0; n < 3; n++) expect((await add(tenant, secondHome)).status).toBe(201);
    for (let n = 0; n < 2; n++) expect((await add(abroad, thirdHome)).status).toBe(201);
    for (const [who, home] of [
      [tenant, homeId],
      [tenant, secondHome],
      [abroad, thirdHome],
    ] as const) {
      expect(errorOf(await add(who, home))).toEqual([429, "too_many_tries"]);
    }
    // A repeat isn't a try, and nobody else is held up.
    expect((await add(tenant, homeId, first)).status).toBe(201);
    expect((await add(elsewhere.tenant, elsewhere.homeId)).status).toBe(201);
    // An hour later they can go on. Only a hash was kept.
    const { rows } = await database.query("select id from users where phone = $1", [
      tenant.person.phone,
    ]);
    const key = keyedHasher("test-secret-that-is-long-enough-to-use").householdTries(rows[0].id);
    const older = await database.query(
      "update sign_in_tries set created_at = created_at - interval '61 minutes' where ip_hash = $1",
      [key],
    );
    expect(older.rowCount).toBe(10);
    expect((await add(tenant, homeId)).status).toBe(201);
  });

  test("asking who is already in the home, or asking when it is full, uses a try too", async () => {
    const { homeId, tenant } = await withTenant();
    const { phone } = (await addMember(tenant)).person;
    for (let n = 0; n < 9; n++) {
      const answer = await add(tenant, homeId, { fullName: `Guess ${n}`, phone });
      expect(errorOf(answer)).toEqual([409, "already_in_home"]);
    }
    const refused = [429, "too_many_tries"];
    expect(errorOf(await add(tenant, homeId, { fullName: "Guess", phone }))).toEqual(refused);

    const full = await withTenant();
    const owner = await moveIn(full.manager, full.homeId, { kind: "owner", livesHere: true });
    for (let n = 0; n < 10; n++) expect((await add(owner, full.homeId)).status).toBe(201);
    for (let n = 0; n < 10; n++) {
      expect(errorOf(await add(full.tenant, full.homeId))).toEqual([409, "household_full"]);
    }
    expect(errorOf(await add(full.tenant, full.homeId))).toEqual(refused);
  });

  test("what it does say: their own number, and someone already linked to this home", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const away = await moveIn(
      manager,
      homeId,
      { kind: "owner", livesHere: false },
      someone("Secret Owner"),
    );
    const member = await addMember(tenant);
    const before = (await homeOf(manager, homeId)).version;
    expect(errorOf(await add(tenant, homeId, tenant.person))).toEqual([409, "own_number"]);
    for (const { phone } of [away.person, member.person]) {
      const answer = await add(tenant, homeId, { fullName: "Another Name", phone });
      expect(errorOf(answer)).toEqual([409, "already_in_home"]);
      expect(Object.keys(answer.body.error).sort()).toEqual(["code", "message", "requestId"]);
      expect(answer.body.error.message).toBe("This person is already in this home.");
    }
    // Nothing was changed, so a manager looking at the home isn't told it was.
    expect((await homeOf(manager, homeId)).version).toBe(before);
  });

  test("a full home is refused before the number is looked at", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const owner = await moveIn(manager, homeId, { kind: "owner", livesHere: true });
    for (let n = 0; n < 6; n++) expect((await add(tenant, homeId)).status).toBe(201);
    for (let n = 0; n < 4; n++) expect((await add(owner, homeId)).status).toBe(201);
    expect((await seen(owner)).placesLeft).toBe(0);
    const unknown = someone();
    for (const person of [unknown, owner.person, tenant.person]) {
      expect(errorOf(await add(tenant, homeId, person))).toEqual([409, "household_full"]);
    }
    const { rows } = await database.query("select 1 from users where phone = $1", [unknown.phone]);
    expect(rows).toEqual([]);
    // The estate can still add more.
    await moveIn(manager, homeId, { kind: "household", underId: tenant.linkId });
    const gone = (await seen(tenant)).people.find(
      ({ addedByEstate, mine }) => !addedByEstate && mine,
    );
    await removeMember(tenant, homeId, gone?.id ?? "");
    expect((await seen(tenant)).placesLeft).toBe(1);
    expect((await add(tenant, homeId)).status).toBe(201);
  });
});

describe("criterion 7: only their own link to this home lets anyone in", () => {
  /** Every route about a home, each with something that would work for the tenant. */
  const everyRoute = async (who: Signed, homeId: string, memberId: string) =>
    [
      await see(who, homeId),
      await add(who, homeId),
      await removeMember(who, homeId, memberId),
      await letAnswer(who, homeId, memberId),
    ].map(errorOf);

  test("a household member and an owner living elsewhere change nothing", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    const sibling = await addMember(tenant);
    const away = await moveIn(manager, homeId, { kind: "owner", livesHere: false });
    await letAnswer(tenant, homeId, member.linkId);
    const before = (await seen(tenant)).people;
    for (const who of [member, away]) {
      expect(await everyRoute(who, homeId, sibling.linkId)).toEqual([
        [200, undefined],
        ...Array(3).fill(notAllowed),
      ]);
    }
    // Not even themselves.
    expect(errorOf(await removeMember(member, homeId, member.linkId))).toEqual(notAllowed);
    expect(errorOf(await letAnswer(member, homeId, member.linkId, false))).toEqual(notAllowed);
    expect((await seen(tenant)).people).toEqual(before);
  });

  test("no role helps, in someone else's home or with none", async () => {
    const { contact, manager, homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    const guard = await addPerson(manager, "guard");
    const staff = await addPerson(manager, "staff");
    const committee = await addPerson(contact, "committee");
    const neighbour = await moveIn(manager, await newHome(manager), { kind: "tenant" });
    for (const who of [contact, manager, guard, staff, committee, neighbour]) {
      expect(await everyRoute(who, homeId, member.linkId)).toEqual(Array(4).fill(noHome));
    }
    // A manager who is a household member there is only that.
    const person = { fullName: "A manager", phone: manager.phone };
    await addMember(tenant, person);
    expect(await everyRoute(manager, homeId, member.linkId)).toEqual([
      [200, undefined],
      ...Array(3).fill(notAllowed),
    ]);
  });

  test("another estate, a company, and a home that doesn't exist", async () => {
    const { homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    const other = await withTenant();
    const { contact, company, colleague } = await runByCompany();
    const made = { estateId: contact.estateId, token: company.token };
    for (const who of [
      { ...other.tenant, estateId: tenant.estateId },
      { ...made, estateId: tenant.estateId },
      { ...colleague, estateId: tenant.estateId },
      made,
    ]) {
      expect(await everyRoute(who, homeId, member.linkId)).toEqual(Array(4).fill(noEstate));
    }
    // In their own estate, a home in another one is the same as no home.
    for (const unknown of [homeId, crypto.randomUUID(), "not-an-id"]) {
      for (const who of [other.tenant, colleague]) {
        expect(await everyRoute(who, unknown, member.linkId)).toEqual(Array(4).fill(noHome));
      }
    }
    // And someone who lives in another home isn't found in this one.
    for (const unknown of [other.tenant.linkId, crypto.randomUUID(), "not-an-id"]) {
      expect(errorOf(await removeMember(tenant, homeId, unknown))).toEqual([404, "not_found"]);
      expect(errorOf(await letAnswer(tenant, homeId, unknown))).toEqual([404, "not_found"]);
    }
  });

  test("a resident has no more in the estate than before", async () => {
    const { homeId, tenant } = await withTenant();
    const version = 1;
    for (const [method, path, body] of [
      ["GET", "/estate/homes"],
      ["GET", `/estate/homes/${homeId}`],
      ["GET", "/estate/people"],
      ["GET", "/estate/audit"],
      ["GET", "/estate/homes-to-check"],
      ["POST", `/estate/homes/${homeId}/archive`, { version }],
      [
        "POST",
        `/estate/homes/${homeId}/occupancies`,
        { version, kind: "tenant", person: someone() },
      ],
    ] as const) {
      expect(errorOf(await call(method, path, { ...tenant, body })), path).toEqual(notAllowed);
    }
  });

  test("strange input is refused and not repeated back", async () => {
    const { homeId, tenant } = await withTenant();
    for (const body of [
      { fullName: "", phone: someone().phone },
      { fullName: "A", phone: "12" },
      { fullName: "x".repeat(121), phone: someone().phone },
      { ...someone(), answersGate: true },
      { ...someone(), underId: tenant.linkId },
      { personId: crypto.randomUUID() },
    ]) {
      expect(errorOf(await add(tenant, homeId, body))).toEqual([400, "invalid_input"]);
    }
    const member = await addMember(tenant);
    expect(errorOf(await letAnswer(tenant, homeId, member.linkId, "yes"))).toEqual([
      400,
      "invalid_input",
    ]);
  });
});

describe("criterion 8: someone removed is refused at their next request", () => {
  test("out of the estate, or only out of that home if they have another", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    const person: Person = someone("Has Two Homes");
    const secondHome = await newHome(manager);
    const resident = await moveIn(manager, secondHome, { kind: "tenant" }, person);
    const twice = await addMember(tenant, person);
    expect(await myHomes(twice)).toHaveLength(2);

    for (const { linkId } of [member, twice]) {
      const { status, body } = await removeMember(tenant, homeId, linkId);
      expect(status).toBe(200);
      expect((body.home as MyHome).people.map((left) => left.id)).not.toContain(linkId);
    }
    expect(errorOf(await see(member, homeId))).toEqual(noEstate);
    expect(await myHomes(member)).toEqual([]);
    expect(errorOf(await see(twice, homeId))).toEqual(noHome);
    expect((await myHomes(twice)).map((home) => home.homeId)).toEqual([secondHome]);
    expect((await seen(resident)).canManage).toBe(true);
    // Their own household goes with a main person who is moved out.
    const last = await addMember(tenant);
    await moveOut(manager, homeId, tenant.linkId);
    for (const who of [last, tenant]) expect(errorOf(await see(who, homeId))).toEqual(noEstate);
  });

  test("added again, they start with nothing from before", async () => {
    const { homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    await letAnswer(tenant, homeId, member.linkId);
    expect((await seen(member)).me.answersGate).toBe(true);
    await removeMember(tenant, homeId, member.linkId);
    expect(errorOf(await letAnswer(tenant, homeId, member.linkId))).toEqual([409, "changed"]);
    const again = await addMember(tenant, member.person);
    expect(again.linkId).not.toBe(member.linkId);
    expect((await seen(again)).me.answersGate).toBe(false);
  });
});

describe("History", () => {
  test("says what the resident did, by reference only, once for each change", async () => {
    const { contact, homeId, tenant } = await withTenant();
    const member = await addMember(tenant, someone("Private Typed Name"));
    await add(tenant, homeId, member.person);
    for (const on of [true, true, false]) await letAnswer(tenant, homeId, member.linkId, on);
    for (let n = 0; n < 2; n++) {
      expect((await removeMember(tenant, homeId, member.linkId)).status).toBe(200);
    }
    const entries = (await history(contact, "occupancy.")).filter(
      ({ actorName }) => actorName === "The Tenant",
    );
    const about = { personName: "Private Typed Name", homeLabel: text };
    expect(entries).toMatchObject([
      {
        action: "occupancy.ended",
        ...about,
        details: { kind: "household", lastDay: text, household: 0, now: true },
      },
      { action: "occupancy.gate_answers_changed", ...about, details: { on: false } },
      { action: "occupancy.gate_answers_changed", ...about, details: { on: true } },
      { action: "occupancy.added", ...about, details: { kind: "household" } },
    ]);
    const { rows } = await database.query(
      "select details::text from audit_log where estate_id = $1",
      [contact.estateId],
    );
    for (const { details } of rows) {
      expect(details).not.toContain("Private");
      expect(details).not.toContain(member.person.phone.slice(1));
    }
  });

  test("the switch can be changed 30 times an hour, and only real changes count", async () => {
    const { contact, homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    const turn = (on: boolean) => letAnswer(tenant, homeId, member.linkId, on);
    await useSwitches(tenant, 28);
    for (const on of [true, true, true, false, false]) expect((await turn(on)).status).toBe(200);
    const refused = await turn(true);
    expect(errorOf(refused)).toEqual([429, "too_many_tries"]);
    expect(refused.body.error.message).toContain("30 changes in an hour");
    expect((await turn(false)).status).toBe(200);
    expect((await seen(member)).me.answersGate).toBe(false);
    expect(await history(contact, "occupancy.gate_answers_changed")).toHaveLength(2);
    // Counted apart from adding, and adding has its own message.
    for (let n = 0; n < 9; n++) expect((await add(tenant, homeId)).status).toBe(201);
    const full = await add(tenant, homeId);
    expect(errorOf(full)).toEqual([429, "too_many_tries"]);
    expect(full.body.error.message).toContain("10 tries in an hour");
  });

  test("adding and removing raise the home's version, and the switch doesn't", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const version = async () => (await homeOf(manager, homeId)).version;
    const start = await version();
    const member = await addMember(tenant);
    expect(await version()).toBe(start + 1);
    await add(tenant, homeId, member.person);
    await letAnswer(tenant, homeId, member.linkId);
    expect(await version()).toBe(start + 1);
    await removeMember(tenant, homeId, member.linkId);
    await removeMember(tenant, homeId, member.linkId);
    expect(await version()).toBe(start + 2);
  });
});
