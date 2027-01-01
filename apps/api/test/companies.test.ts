import type { CompanyPerson, Home } from "@vento-estates/contracts";
import { testPhone } from "@vento-estates/db/testing";
import { beforeAll, describe, expect, test } from "vitest";
import {
  actions,
  addToCompany,
  appoint,
  choose,
  codes,
  currentOf,
  endAccess,
  estatesOf,
  give,
  history,
  mine,
  newColleague,
  newCompany,
  opens,
  peopleOf,
  remove,
  review,
  runByCompany,
  tokenOnly,
  tryToAppoint,
} from "./company-helpers.ts";
import { addPerson, call, newEstate, signIn } from "./helpers.ts";
import { owner } from "./staff-helpers.ts";

const nobody = () => crypto.randomUUID();
const errorOf = ({
  status,
  body,
}: {
  status: number;
  body: { error?: { code: string } } | null;
}) => [status, body?.error?.code];

/** Adds a home, as its manager. */
async function addHome(manager: { token: string; estateId: string }, label = "House 1") {
  const added = await call("POST", "/estate/homes", { ...manager, body: { labels: [label] } });
  expect(added.status).toBe(201);
  return added.body.homes[0].id as string;
}
async function moveIn(
  manager: { token: string; estateId: string },
  homeId: string,
  person: { fullName: string; phone: string },
  kind = "tenant",
) {
  const { version } = (await call("GET", `/estate/homes/${homeId}`, manager)).body.home as Home;
  const livesHere = kind === "owner" ? { livesHere: true } : {};
  return call("POST", `/estate/homes/${homeId}/occupancies`, {
    ...manager,
    body: { version, kind, person, ...livesHere },
  });
}

describe("replacing a company", () => {
  test("stops all its people at their next request, and the new one sees what came before", async () => {
    const { contact, company: a, appointmentId, colleague } = await runByCompany();
    const admin = {
      ...a,
      ...(await choose(a, { ...a, id: a.memberId, fullName: "" }, contact.estateId)),
    };
    const secondAdmin = await choose(a, await newColleague(a, { isAdmin: true }), contact.estateId);
    const everyone = [colleague, admin, secondAdmin];
    const homeId = await addHome(colleague);
    const resident = { fullName: "Old Resident", phone: testPhone() };
    expect((await moveIn(colleague, homeId, resident)).status).toBe(201);
    const guard = await addPerson(colleague, "guard");
    for (const who of everyone) {
      expect(await opens(who)).toEqual(["manager"]);
      expect((await mine(who)).estates).toMatchObject([{ roles: ["manager"] }]);
    }
    expect((await estatesOf(a)).estates).toHaveLength(1);

    const b = await newCompany();
    const later = await appoint(contact, b);
    expect(later).not.toBe(appointmentId);
    for (const who of everyone) {
      expect(await opens(who)).toBe("no_estate_access");
      expect((await mine(who)).estates).toEqual([]);
    }
    expect((await estatesOf(a)).estates).toEqual([]);
    expect((await peopleOf(a)).flatMap((person) => person.estates)).toEqual([]);

    // Nobody from the new one either, until chosen.
    expect((await mine(b)).estates).toEqual([]);
    const manager = await choose(b, await newColleague(b), contact.estateId);
    expect((await call("GET", "/estate/homes", manager)).body.homes).toMatchObject([
      { label: "House 1", tenant: "Old Resident" },
    ]);
    const entries = await history(manager);
    expect(actions(entries)).toEqual([
      "company_access.given",
      "company.replaced",
      "role.given",
      "occupancy.added",
      "homes.added",
      "company_access.given",
      "company_access.given",
      "company_access.given",
      "company.appointed",
      "role.given",
      "estate.created",
    ]);
    expect(entries[1]).toMatchObject({
      actorName: "Owner Contact",
      companyName: b.name,
      previousCompanyName: a.name,
      details: {},
    });
    expect(entries[2]).toMatchObject({ actorName: colleague.fullName, companyName: null });
    expect(await opens(guard)).toEqual(["guard"]);
  });

  test("that fails part way leaves the old one in place, and records nothing", async () => {
    const { contact, company, appointmentId, colleague } = await runByCompany();
    const before = actions(await history(contact));
    const next = await newCompany();
    // First the new appointment fails, after the old one ended. Then the history entry does.
    for (const [table, when] of [
      ["management_appointments", "true"],
      ["audit_log", "new.action = 'company.replaced'"],
    ]) {
      const name = `break_${nobody().replaceAll("-", "")}`;
      await owner.query(`
        create function ${name}() returns trigger language plpgsql as $$
        begin raise exception 'broken on purpose'; end $$`);
      await owner.query(`
        create trigger zz_${name} before insert on ${table} for each row
        when (new.estate_id = '${contact.estateId}' and ${when}) execute function ${name}()`);
      try {
        expect(errorOf(await tryToAppoint(contact, next))).toEqual([500, "server_error"]);
      } finally {
        await owner.query(`drop trigger zz_${name} on ${table}`);
        await owner.query(`drop function ${name}()`);
      }
      expect(await currentOf(contact)).toMatchObject({ id: appointmentId, name: company.name });
      expect(await opens(colleague)).toEqual(["manager"]);
      expect(actions(await history(contact))).toEqual(before);
      expect((await estatesOf(next)).estates).toEqual([]);
    }
    // Nothing is left broken.
    await appoint(contact, next);
  });

  test("the contact can also end it, and go back to their own manager", async () => {
    const { contact, appointmentId, colleague } = await runByCompany();
    const end = (currentId: string) =>
      call("POST", "/estate/company/end", { ...contact, body: { currentId } });
    expect(errorOf(await end(nobody()))).toEqual([409, "changed"]);
    expect((await end(appointmentId.toUpperCase())).body).toEqual({ current: null });
    expect(errorOf(await end(appointmentId))).toEqual([409, "changed"]);
    expect(await opens(colleague)).toBe("no_estate_access");
    expect(await opens(await addPerson(contact, "manager"))).toEqual(["manager"]);
    expect(actions(await history(contact, "company."))).toEqual([
      "company.ended",
      "company.appointed",
    ]);
  });
});

describe("who can open an estate", () => {
  test("only someone chosen for that estate, and only as manager", async () => {
    const { contact, company, colleague } = await runByCompany();
    const second = await newEstate();
    await appoint(second, company);
    // Chosen for the other estate only, not chosen at all, the admin, and another company's.
    const elsewhere = await choose(company, await newColleague(company), second.estateId);
    const notChosen = await newColleague(company);
    const { colleague: outsider } = await runByCompany();
    for (const who of [elsewhere, notChosen, company, outsider]) {
      const tried = { token: who.token, estateId: contact.estateId };
      expect(await opens(tried)).toBe("no_estate_access");
      const write = await call("POST", "/estate/homes", { ...tried, body: { labels: ["X"] } });
      expect(errorOf(write)).toEqual([404, "no_estate_access"]);
    }
    expect((await mine(elsewhere)).estates.map(({ id }) => id)).toEqual([second.estateId]);
    expect(await opens(colleague)).toEqual(["manager"]);
  });

  test("an admin can't choose an estate that hasn't appointed them, or someone else's people", async () => {
    const { contact, company } = await runByCompany();
    const other = await runByCompany();
    const person = await newColleague(company);
    const tries = [
      await give(company, company, person.id, other.contact.estateId),
      await give(company, company, person.id, nobody()),
      await give(company, company, other.colleague.id, contact.estateId),
      await give(company, company, nobody(), contact.estateId),
      await endAccess(company, company, other.colleague.accessId),
      await remove(company, company, other.colleague.id),
    ];
    for (const tried of tries) expect(errorOf(tried)).toEqual([404, "not_found"]);
    expect(new Set(tries.map(({ body }) => body.error.message)).size).toBe(1);
    expect(await opens(other.colleague)).toEqual(["manager"]);
  });

  test("an admin may choose themselves, and has no access until then", async () => {
    const { contact, company } = await runByCompany();
    const self = { token: company.token, estateId: contact.estateId };
    expect(await opens(self)).toBe("no_estate_access");
    expect((await give(company, company, company.memberId, contact.estateId)).status).toBe(201);
    expect(await opens(self)).toEqual(["manager"]);
  });
});

describe("what a company manager can do in an estate", () => {
  test("what any manager can, and nothing for themselves", async () => {
    const { contact, colleague } = await runByCompany();
    const give = (role: string, person: object) =>
      call("POST", "/estate/roles", { ...colleague, body: { role, person } });
    const stranger = () => ({ fullName: "New Person", phone: testPhone() });
    expect((await give("guard", stranger())).status).toBe(201);
    expect((await give("staff", stranger())).status).toBe(201);
    for (const role of ["manager", "committee", "principal"]) {
      expect(errorOf(await give(role, stranger()))).toEqual([403, "not_allowed"]);
    }
    const self = { fullName: colleague.fullName, phone: colleague.phone };
    for (const role of ["guard", "staff", "manager"]) {
      expect(errorOf(await give(role, self))).toEqual([403, "not_allowed"]);
    }
    const { people } = (await call("GET", "/estate/people", contact)).body;
    const contactRole = people.find((p: { roles: { role: string }[] }) =>
      p.roles.some(({ role }) => role === "principal"),
    ).roles[0].id;
    expect(errorOf(await call("DELETE", `/estate/roles/${contactRole}`, colleague))).toEqual([
      403,
      "not_allowed",
    ]);
    expect(errorOf(await call("GET", "/estate/company", colleague))).toEqual([403, "not_allowed"]);
  });

  test("the estate sees them as manager for the company, with no role to end", async () => {
    const { contact, company, colleague } = await runByCompany();
    const { people } = (await call("GET", "/estate/people", contact)).body;
    expect(people).toContainEqual({
      id: expect.any(String),
      fullName: colleague.fullName,
      phone: colleague.phone,
      roles: [],
      company: { name: company.name },
    });
    const { id } = people.find((p: { phone: string }) => p.phone === colleague.phone);
    expect(errorOf(await call("DELETE", `/estate/people/${id}/roles`, contact))).toEqual([
      409,
      "changed",
    ]);
    expect(await opens(colleague)).toEqual(["manager"]);
  });

  test("names: they can't change a colleague's or a former company manager's, and the contact can", async () => {
    const { contact, company, colleague } = await runByCompany();
    const other = await choose(company, await newColleague(company), contact.estateId);
    const { people } = (await call("GET", "/estate/people", contact)).body;
    const idOf = (phone: string) => people.find((p: { phone: string }) => p.phone === phone).id;
    const rename = (by: { token: string; estateId: string }, id: string, fullName: string) =>
      call("PATCH", `/estate/people/${id}`, {
        ...by,
        body: { fullName, previousName: colleague.fullName },
      });
    for (const phone of [other.phone, colleague.phone]) {
      expect((await rename(colleague, idOf(phone), "Blamed Person")).status).toBe(403);
    }
    expect((await endAccess(company, company, other.accessId)).status).toBe(204);
    expect((await rename(colleague, idOf(other.phone), "Blamed Person")).status).toBe(403);
    // A later company's manager can't either.
    const next = await newCompany();
    await appoint(contact, next);
    const later = await choose(next, await newColleague(next), contact.estateId);
    expect((await rename(later, idOf(other.phone), "Blamed Person")).status).toBe(403);
    expect((await rename(contact, idOf(other.phone), "Corrected Name")).status).toBe(200);
    // The company keeps its own name for them.
    expect((await peopleOf(company)).map(({ fullName }) => fullName)).not.toContain(
      "Corrected Name",
    );
  });
});

describe("the company learns nothing about the estate", () => {
  test("its answer is the same whoever the number belongs to there", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const homeId = await addHome(manager);
    const [resident, guard, renamed, former, unknown] = Array.from({ length: 5 }, testPhone);
    const sameName = "Company Colleague";
    await moveIn(manager, homeId, { fullName: sameName, phone: resident as string });
    for (const [phone, fullName] of [
      [guard, sameName],
      [renamed, "A Secret Other Name"],
      [former, "Another Secret Name"],
    ]) {
      const body = { role: "guard", person: { phone, fullName } };
      const added = await call("POST", "/estate/roles", { ...manager, body });
      expect(added.status).toBe(201);
      if (phone === former) {
        await call("DELETE", `/estate/roles/${added.body.roleId}`, manager);
      }
    }
    const company = await newCompany();
    await appoint(contact, company);
    const answers = [];
    for (const phone of [resident, guard, renamed, former, unknown]) {
      const person = await newColleague(company, { phone: phone as string });
      const { status, body } = await give(company, company, person.id, contact.estateId);
      const { id, since, estates, ...rest } = body.person as CompanyPerson;
      const shape = estates.map(({ accessId, ...estate }) => ({ ...estate, hasId: !!accessId }));
      answers.push(JSON.stringify([status, { ...rest, phone: "", estates: shape }]));
    }
    expect(new Set(answers).size).toBe(1);
    const all = JSON.stringify([await peopleOf(company), await estatesOf(company)]);
    expect(all).not.toContain("Secret");

    // The estate keeps its own names, and each is the person it already knew.
    const { people } = (await call("GET", "/estate/people", contact)).body;
    const names = people
      .filter((p: { company: unknown }) => p.company)
      .map((p: { fullName: string }) => p.fullName);
    expect(names.sort()).toEqual([
      "A Secret Other Name",
      "Another Secret Name",
      sameName,
      sameName,
      sameName,
    ]);
    expect(
      await opens({ token: await signIn(guard as string), estateId: contact.estateId }),
    ).toEqual(["guard", "manager"]);
  });

  test("someone refused, and a company that doesn't exist, look the same", async () => {
    const { contact, company, colleague } = await runByCompany();
    const other = await newCompany();
    const answers = [];
    for (const [who, id] of [
      [colleague, company.id],
      [contact, company.id],
      [other, company.id],
      [other, nobody()],
      [other, "not-an-id"],
    ] as const) {
      for (const path of ["estates", "people"]) {
        const { status, body } = await call("GET", `/companies/${id}/${path}`, tokenOnly(who));
        answers.push(JSON.stringify([status, body.error.code, body.error.message]));
      }
    }
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toContain("no_company_access");
  });
});

describe("the access review", () => {
  test("lists who got a role under the old company, and the contact ends them there", async () => {
    const contact = await newEstate();
    const individual = await addPerson(contact, "manager");
    const early = await addPerson(individual, "guard");
    const a = await newCompany();
    await appoint(contact, a);
    const colleague = await choose(a, await newColleague(a), contact.estateId);
    const guard = await addPerson(colleague, "guard");
    const staff = await addPerson(colleague, "staff");
    // A role for a colleague, and a home for them and for the manager.
    const spare = await newColleague(a, { fullName: "Spare Colleague" });
    const spareRole = { fullName: spare.fullName, phone: spare.phone };
    await call("POST", "/estate/roles", {
      ...colleague,
      body: { role: "staff", person: spareRole },
    });
    await choose(a, spare, contact.estateId);
    const self = { fullName: colleague.fullName, phone: colleague.phone };
    const [one, two] = [await addHome(colleague, "House 1"), await addHome(colleague, "House 2")];
    expect((await moveIn(colleague, one, self)).status).toBe(201);
    expect((await moveIn(colleague, two, spareRole, "owner")).status).toBe(201);
    expect(
      (await moveIn(colleague, two, { fullName: "Real Resident", phone: testPhone() })).status,
    ).toBe(201);
    expect((await review(contact)).homes).toEqual([]);

    const b = await newCompany();
    await appoint(contact, b);
    const now = await choose(b, await newColleague(b, { fullName: "New" }), contact.estateId);
    const { roles, homes } = await review(contact);
    const under = (roleId: string) => roles.find(({ id }) => id === roleId)?.givenUnder;
    expect(roles).toHaveLength(5);
    expect(under(individual.roleId)).toBeNull();
    expect(under(early.roleId)).toBeNull();
    expect(under(guard.roleId)).toEqual({ name: a.name });
    expect(under(staff.roleId)).toEqual({ name: a.name });
    expect(roles.find(({ fullName }) => fullName === "Spare Colleague")).toMatchObject({
      role: "staff",
      phone: spare.phone,
      givenUnder: { name: a.name },
    });
    expect(homes).toEqual([
      {
        id: expect.any(String),
        personId: expect.any(String),
        ...self,
        homeId: one,
        homeLabel: "House 1",
        kind: "tenant",
        lastDay: null,
        company: { name: a.name },
      },
      expect.objectContaining({ fullName: "Spare Colleague", homeId: two, kind: "owner" }),
    ]);
    // A home still opens the estate, as a resident only.
    expect(await opens(colleague)).toEqual([]);

    for (const { id } of roles) {
      expect((await call("DELETE", `/estate/roles/${id}`, contact)).status).toBe(204);
    }
    expect((await review(contact)).roles).toEqual([]);
    for (const who of [guard, staff, early, individual]) {
      expect(await opens(who)).toBe("no_estate_access");
    }
    // The new manager ends the homes.
    for (const { id, homeId } of homes) {
      const { version } = (await call("GET", `/estate/homes/${homeId}`, now)).body.home;
      const path = `/estate/homes/${homeId}/occupancies/${id}/end`;
      const ended = await call("POST", path, { ...now, body: { version, lastDay: null } });
      expect(ended.status).toBe(200);
    }
    expect((await review(contact)).homes).toEqual([]);
    expect(await opens(colleague)).toBe("no_estate_access");
  });

  test("lists the contact's own manager role, but never their contact role", async () => {
    const contact = await newEstate();
    const person = { fullName: "Owner Contact", phone: contact.phone };
    await call("POST", "/estate/roles", { ...contact, body: { role: "manager", person } });
    expect((await review(contact)).roles).toMatchObject([{ role: "manager", givenUnder: null }]);
  });
});

describe("what each person leaves behind", () => {
  test("a renewed appointment, and a person added again, start with nobody chosen", async () => {
    const { contact, company, colleague } = await runByCompany();
    await appoint(contact, await newCompany());
    await appoint(contact, company);
    expect(await opens(colleague)).toBe("no_estate_access");
    expect((await peopleOf(company)).flatMap((person) => person.estates)).toEqual([]);
    // The old access can't be ended again, because the appointment took it.
    expect(errorOf(await endAccess(company, company, colleague.accessId))).toEqual([
      409,
      "changed",
    ]);
    const again = await choose(company, colleague, contact.estateId);
    expect(await opens(again)).toEqual(["manager"]);

    expect((await remove(company, company, colleague.id)).status).toBe(204);
    expect(await opens(colleague)).toBe("no_estate_access");
    const back = await newColleague(company, { phone: colleague.phone });
    expect(back.id).not.toBe(colleague.id);
    expect(await opens(colleague)).toBe("no_estate_access");
    expect(errorOf(await give(company, company, colleague.id, contact.estateId))).toEqual([
      404,
      "not_found",
    ]);
    await choose(company, back, contact.estateId);
    expect(await opens(colleague)).toEqual(["manager"]);
  });

  test("removing someone ends their access in every estate, with an entry in each", async () => {
    const { contact, company, colleague } = await runByCompany();
    const second = await newEstate();
    await appoint(second, company);
    await choose(company, colleague, second.estateId);
    // And one estate that has moved on since.
    const third = await newEstate();
    await appoint(third, company);
    await choose(company, colleague, third.estateId);
    await appoint(third, await newCompany());
    expect((await remove(company, company, colleague.id)).status).toBe(204);
    expect((await mine(colleague)).estates).toEqual([]);
    for (const estate of [contact, second]) {
      expect((await history(estate, "company_access."))[0]).toMatchObject({
        action: "company_access.ended",
        actorId: null,
        actorName: company.name,
        personName: colleague.fullName,
        companyName: company.name,
        details: {},
      });
    }
    expect(actions(await history(third, "company_access."))).toEqual(["company_access.given"]);
  });

  test("a removed admin loses the company, and what they set up stays", async () => {
    const { contact, company } = await runByCompany();
    const second = await newColleague(company, { isAdmin: true });
    const phone = testPhone();
    const body = { fullName: "Added By Second", phone, isAdmin: false };
    const added = await addToCompany(second, company, body);
    await give(second, company, added.body.person.id, contact.estateId);
    expect((await mine(second)).companies).toEqual([{ id: company.id, name: company.name }]);
    expect((await remove(company, company, second.id)).status).toBe(204);
    expect((await mine(second)).companies).toEqual([]);
    const refused = await call("GET", `/companies/${company.id}/people`, tokenOnly(second));
    expect(errorOf(refused)).toEqual([404, "no_company_access"]);
    expect(await opens({ token: await signIn(phone), estateId: contact.estateId })).toEqual([
      "manager",
    ]);
  });

  test("a contact who is also a company person stays contact", async () => {
    const contact = await newEstate();
    const company = await newCompany();
    await appoint(contact, company);
    const both = await newColleague(company, { phone: contact.phone });
    await choose(company, both, contact.estateId);
    expect(await opens(contact)).toEqual(["principal", "manager"]);
    await appoint(contact, await newCompany());
    expect(await opens(contact)).toEqual(["principal"]);
  });

  test("one person in two companies keeps the estates of the other", async () => {
    const { contact, company, colleague } = await runByCompany();
    const other = await runByCompany();
    const same = await newColleague(other.company, { phone: colleague.phone });
    await choose(other.company, same, other.contact.estateId);
    expect((await mine(colleague)).estates).toHaveLength(2);
    expect((await remove(company, company, colleague.id)).status).toBe(204);
    expect((await mine(colleague)).estates.map(({ id }) => id)).toEqual([other.contact.estateId]);
    expect(await opens({ token: colleague.token, estateId: contact.estateId })).toBe(
      "no_estate_access",
    );
  });
});

describe("company codes", () => {
  const check = (contact: { token: string; estateId: string }, code: string) =>
    call("POST", "/estate/company/check", { ...contact, body: { code } });
  // No company in these tests has this code, except by a one in a trillion chance.
  const wrong = "ZZZZ-9999";

  test("find a company however they are typed, and show only its name", async () => {
    const contact = await newEstate();
    const { id, name, code } = await newCompany();
    const pretty = ` ${code.slice(0, 4).toLowerCase()} - ${code.slice(4)} `;
    for (const typed of [code, pretty]) {
      const { status, body } = await check(contact, typed);
      expect([status, body]).toEqual([200, { company: { id, name } }]);
    }
    for (const bad of ["ABC", "ABCD-1234", ""]) {
      expect(errorOf(await check(contact, bad))).toEqual([400, "invalid_input"]);
    }
  });

  test("the eleventh wrong try in an hour is refused, then so is a right one", async () => {
    const contact = await newEstate();
    const company = await newCompany();
    // Right codes and badly typed ones aren't counted.
    for (let i = 0; i < 12; i++) expect((await check(contact, company.code)).status).toBe(200);
    for (let i = 0; i < 12; i++) expect((await check(contact, "ABC")).status).toBe(400);
    const tries = await Promise.all(Array.from({ length: 12 }, () => check(contact, wrong)));
    expect(codes(tries)).toEqual([
      ...Array(10).fill("company_not_found"),
      ...Array(2).fill("too_many_tries"),
    ]);
    expect(errorOf(await check(contact, company.code))).toEqual([429, "too_many_tries"]);
    expect(errorOf(await tryToAppoint(contact, company))).toEqual([429, "too_many_tries"]);
    // Nobody else is held up.
    expect((await check(await newEstate(), company.code)).status).toBe(200);
  });

  test("appointing counts wrong codes too, and the code must match the company shown", async () => {
    const contact = await newEstate();
    const [shown, other] = [await newCompany(), await newCompany()];
    const send = (code: string, companyId: string) =>
      call("POST", "/estate/company", { ...contact, body: { code, companyId, currentId: null } });
    for (let i = 0; i < 5; i++) {
      const answers = [await send(other.code, shown.id), await send(wrong, shown.id)];
      for (const answer of answers) expect(errorOf(answer)).toEqual([404, "company_not_found"]);
      expect(answers[0]?.body.error.message).toBe(answers[1]?.body.error.message);
    }
    expect(errorOf(await send(shown.code, shown.id))).toEqual([429, "too_many_tries"]);
    expect(await currentOf(contact)).toBeNull();
  });

  test("the company already here can't be appointed again", async () => {
    const { contact, company } = await runByCompany();
    expect(errorOf(await tryToAppoint(contact, company))).toEqual([409, "already_appointed"]);
  });
});

describe("who can use each endpoint", () => {
  test("only the contact appoints, ends and reviews", async () => {
    const { contact, colleague } = await runByCompany();
    const people = [
      colleague,
      await addPerson(contact, "manager"),
      await addPerson(contact, "committee"),
      await addPerson(colleague, "staff"),
      await addPerson(colleague, "guard"),
    ];
    const outsider = { token: (await newEstate()).token, estateId: contact.estateId };
    const routes: [string, string, object?][] = [
      ["GET", "/estate/company"],
      ["POST", "/estate/company/check", { code: "ZZZZ9999" }],
      ["POST", "/estate/company", { code: "ZZZZ9999", companyId: nobody(), currentId: null }],
      ["POST", "/estate/company/end", { currentId: nobody() }],
      ["GET", "/estate/access-review"],
    ];
    for (const [method, path, body] of routes) {
      for (const who of people) {
        expect(errorOf(await call(method, path, { ...who, body })), path).toEqual([
          403,
          "not_allowed",
        ]);
      }
      expect(errorOf(await call(method, path, { ...outsider, body }))).toEqual([
        404,
        "no_estate_access",
      ]);
      expect((await call(method, path, { estateId: contact.estateId, body })).status).toBe(401);
      expect([200, 404, 409]).toContain((await call(method, path, { ...contact, body })).status);
    }
  });

  test("only a current admin of that company reads or changes it", async () => {
    const { contact, company, colleague } = await runByCompany();
    const removed = await newColleague(company, { isAdmin: true });
    await remove(company, company, removed.id);
    const other = await newCompany();
    const person = { fullName: "X", phone: testPhone(), isAdmin: true };
    const routes: [string, string, object?][] = [
      ["GET", "estates"],
      ["GET", "people"],
      ["POST", "people", person],
      ["POST", `people/${colleague.id}/remove`],
      ["POST", `people/${colleague.id}/estates`, { estateId: contact.estateId }],
      ["DELETE", `access/${colleague.accessId}`],
    ];
    for (const [method, path, body] of routes) {
      const full = `/companies/${company.id}/${path}`;
      for (const who of [colleague, contact, removed, other]) {
        expect(errorOf(await call(method, full, { token: who.token, body })), path).toEqual([
          404,
          "no_company_access",
        ]);
      }
      expect((await call(method, full, { body })).status).toBe(401);
    }
    expect(await peopleOf(company)).toHaveLength(2);
    expect(await opens(colleague)).toEqual(["manager"]);
  });
});

describe("repeats and records", () => {
  test("every change sent twice makes one record and one entry", async () => {
    const contact = await newEstate();
    const company = await newCompany();
    const next = await newCompany();
    const twice = async (send: () => ReturnType<typeof call>) =>
      codes([...(await Promise.all([send(), send()]))]);

    const body = { code: company.code, companyId: company.id, currentId: null };
    const appointIt = () => call("POST", "/estate/company", { ...contact, body });
    expect(await twice(appointIt)).toEqual([201, "changed"]);

    const person = { fullName: "Twice Added", phone: testPhone(), isAdmin: false };
    expect(await twice(() => addToCompany(company, company, person))).toEqual([
      201,
      "already_in_company",
    ]);
    const memberId = (await peopleOf(company)).find((p) => !p.isAdmin)?.id ?? "";
    const choosing = () => give(company, company, memberId, contact.estateId);
    expect(await twice(choosing)).toEqual([201, "already_has_access"]);
    const accessId =
      (await peopleOf(company)).find(({ id }) => id === memberId)?.estates[0]?.accessId ?? "";
    expect(await twice(() => endAccess(company, company, accessId))).toEqual([204, "changed"]);
    expect((await choosing()).status).toBe(201);
    expect(await twice(() => remove(company, company, memberId))).toEqual([204, "changed"]);

    const currentId = (await currentOf(contact))?.id;
    const replacing = { code: next.code, companyId: next.id, currentId };
    expect(
      await twice(() => call("POST", "/estate/company", { ...contact, body: replacing })),
    ).toEqual([201, "changed"]);
    const last = (await currentOf(contact))?.id;
    expect(
      await twice(() =>
        call("POST", "/estate/company/end", { ...contact, body: { currentId: last } }),
      ),
    ).toEqual([200, "changed"]);
    expect(actions(await history(contact, "company"))).toEqual([
      "company.ended",
      "company.replaced",
      "company_access.ended",
      "company_access.given",
      "company_access.ended",
      "company_access.given",
      "company.appointed",
    ]);
  });

  test("history holds ids only, and never names the company's admin to the estate", async () => {
    const { contact, company, colleague } = await runByCompany();
    await endAccess(company, company, colleague.accessId);
    await appoint(contact, await newCompany());
    const shown = await history(contact);
    for (const entry of shown.filter(({ action }) => action.startsWith("company_access."))) {
      expect(entry).toMatchObject({ actorId: null, actorName: company.name });
    }
    const all = JSON.stringify(shown);
    for (const secret of [company.memberId, company.phone, `Admin of ${company.name}`]) {
      expect(all).not.toContain(secret);
    }
    const rows: unknown[] = [];
    await owner.query("begin");
    await owner.query("alter table audit_log no force row level security");
    rows.push(
      ...(await owner.query("select * from audit_log where estate_id = $1", [contact.estateId]))
        .rows,
    );
    await owner.query("rollback");
    expect(rows.length).toBe(shown.length);
    const saved = JSON.stringify(rows);
    for (const secret of [company.name, colleague.fullName, colleague.phone, company.code]) {
      expect(saved).not.toContain(secret);
    }
    expect(saved).toContain(company.memberId);
  });

  test("ids in capitals mean the same, in the path, the body and the header", async () => {
    const contact = await newEstate();
    const company = await newCompany();
    const up = (text: string) => text.toUpperCase();
    const loud = { token: contact.token, estateId: up(contact.estateId) };
    const loudCompany = { id: up(company.id) };
    const body = { code: company.code, companyId: up(company.id), currentId: null };
    expect((await call("POST", "/estate/company", { ...loud, body })).status).toBe(201);
    // Yourself, in capitals, is still yourself.
    expect(errorOf(await remove(company, loudCompany, up(company.memberId)))).toEqual([
      403,
      "not_yourself",
    ]);
    const person = await newColleague(company);
    const given = await give(company, loudCompany, up(person.id), up(contact.estateId));
    expect(given.status).toBe(201);
    expect(errorOf(await give(company, company, person.id, contact.estateId))).toEqual([
      409,
      "already_has_access",
    ]);
    const { accessId } = given.body.person.estates[0];
    expect((await endAccess(company, loudCompany, up(accessId))).status).toBe(204);
    expect((await remove(company, loudCompany, up(person.id))).status).toBe(204);
    const currentId = up((await currentOf(contact))?.id ?? "");
    const ended = await call("POST", "/estate/company/end", { ...loud, body: { currentId } });
    expect(ended.status).toBe(200);
  });
});

describe("a company's people", () => {
  let company: Awaited<ReturnType<typeof newCompany>>;
  beforeAll(async () => {
    company = await newCompany();
  });

  test("are listed with their own details, and removed people aren't", async () => {
    const person = await newColleague(company, { fullName: "Zainab Colleague" });
    expect(await peopleOf(company)).toMatchObject([
      { isAdmin: true, isSelf: true, phone: company.phone, estates: [] },
      { id: person.id, fullName: "Zainab Colleague", isAdmin: false, isSelf: false },
    ]);
    await remove(company, company, person.id);
    expect(await peopleOf(company)).toHaveLength(1);
  });

  test("the same number under any name is refused while they are here", async () => {
    const body = { fullName: "Somebody Else", phone: company.phone, isAdmin: false };
    const again = await addToCompany(company, company, body);
    expect(errorOf(again)).toEqual([409, "already_in_company"]);
    expect(JSON.stringify(again.body)).not.toContain("Admin of");
  });
});
