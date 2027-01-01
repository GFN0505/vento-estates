import type { Home } from "@vento-living/contracts";
import { findPerson, rolesEverHeld, withEstate } from "@vento-living/db";
import { testPhone } from "@vento-living/db/testing";
import { estateRoles } from "@vento-living/domain";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { keyedHasher } from "../src/secrets.ts";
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
import { addPerson, app, call, main, newEstate, signIn } from "./helpers.ts";
import { newAdmin, newStaff, owner, type Staff, staffCall } from "./staff-helpers.ts";

// Unusual people, sizes, orders and failures, on top of what companies.test.ts covers.

type Signed = { token: string; estateId: string };
const errorOf = ({
  status,
  body,
}: {
  status: number;
  body: { error?: { code: string } } | null;
}) => [status, body?.error?.code];

async function addHome(manager: Signed, label: string) {
  const { body } = await call("POST", "/estate/homes", { ...manager, body: { labels: [label] } });
  return body.homes[0].id as string;
}
async function moveIn(manager: Signed, label: string, person: object) {
  const homeId = await addHome(manager, label);
  const { version } = (await call("GET", `/estate/homes/${homeId}`, manager)).body.home as Home;
  const added = await call("POST", `/estate/homes/${homeId}/occupancies`, {
    ...manager,
    body: { version, kind: "tenant", person },
  });
  expect(added.status).toBe(201);
  return homeId;
}
const userIdOf = async (phone: string): Promise<string> =>
  (await owner.query("select id from users where phone = $1", [phone])).rows[0].id;

/** Makes matching rows impossible to save while `work` runs. */
async function whileBroken(table: string, when: string, work: () => Promise<unknown>) {
  const name = `break_${crypto.randomUUID().replaceAll("-", "")}`;
  await owner.query(`
    create function ${name}() returns trigger language plpgsql as $$
    begin raise exception 'broken on purpose'; end $$`);
  await owner.query(`
    create trigger zz_${name} before insert on ${table} for each row
    when (${when}) execute function ${name}()`);
  try {
    await work();
  } finally {
    await owner.query(`drop trigger zz_${name} on ${table}`);
    await owner.query(`drop function ${name}()`);
  }
}

describe("one person in many places", () => {
  test("contact, company admin and resident at once: replacing the company takes only its part", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const person = { fullName: "Owner Contact", phone: contact.phone };
    const homeId = await moveIn(manager, "House 1", person);
    // They run the company too, and appoint it themselves.
    const company = await newCompany(undefined, contact.phone);
    await appoint(contact, company);
    expect(await opens(contact)).toEqual(["principal"]);
    await choose(company, { ...company, id: company.memberId, fullName: "" }, contact.estateId);
    expect(await opens(contact)).toEqual(["principal", "manager"]);
    expect(await mine(contact)).toEqual({
      estates: [{ id: contact.estateId, name: "Palm Court", roles: ["principal", "manager"] }],
      companies: [{ id: company.id, name: company.name }],
    });
    // Being manager through the company adds nothing they can keep.
    const self = { role: "guard", person };
    expect(errorOf(await call("POST", "/estate/roles", { ...contact, body: self }))).toEqual([
      403,
      "not_allowed",
    ]);
    expect((await review(contact)).roles.map(({ role }) => role)).toEqual(["manager"]);

    await appoint(contact, await newCompany());
    expect(await opens(contact)).toEqual(["principal"]);
    expect((await mine(contact)).companies).toHaveLength(1);
    expect((await call("GET", `/estate/homes/${homeId}`, contact)).body.home.tenant).not.toBeNull();
    const add = { ...contact, body: { labels: ["House 2"] } };
    expect(errorOf(await call("POST", "/estate/homes", add))).toEqual([403, "not_allowed"]);
  });

  test("in two companies, one after the other in the same estate: each ends only its own part", async () => {
    const { contact, company: a, colleague } = await runByCompany();
    const b = await newCompany();
    const sameInB = await newColleague(b, { phone: colleague.phone, fullName: "Known As Other" });
    // B isn't here yet, so it can't choose them, though they can open the estate through A.
    expect(errorOf(await give(b, b, sameInB.id, contact.estateId))).toEqual([404, "not_found"]);
    await appoint(contact, b);
    expect(await opens(colleague)).toBe("no_estate_access");
    await choose(b, sameInB, contact.estateId);
    expect(await opens(colleague)).toEqual(["manager"]);

    const { people } = (await call("GET", "/estate/people", contact)).body;
    const shown = people.filter((p: { phone: string }) => p.phone === colleague.phone);
    // One person, by the estate's first name for them, and only the company here now.
    expect(shown).toMatchObject([
      { fullName: colleague.fullName, roles: [], company: { name: b.name } },
    ]);
    // A has nothing left to end here, and removing them from A changes nothing.
    expect(errorOf(await endAccess(a, a, colleague.accessId))).toEqual([409, "changed"]);
    expect((await remove(a, a, colleague.id)).status).toBe(204);
    expect(await opens(colleague)).toEqual(["manager"]);
    expect(JSON.stringify([await peopleOf(b), await estatesOf(b)])).not.toContain(a.name);
    expect((await peopleOf(b)).map(({ fullName }) => fullName)).toContain("Known As Other");
    expect(
      (await history(contact, "company_access.")).map(({ action, actorName }) => [
        action,
        actorName,
      ]),
    ).toEqual([
      ["company_access.given", b.name],
      ["company_access.given", a.name],
    ]);
  });

  test("a resident chosen and then dropped by the company keeps the home, and is in the review", async () => {
    const { contact, company, colleague } = await runByCompany();
    const person = await newColleague(company);
    await moveIn(colleague, "House 1", { fullName: person.fullName, phone: person.phone });
    const resident = { token: person.token, estateId: contact.estateId };
    expect(await opens(resident)).toEqual([]);
    const { accessId } = await choose(company, person, contact.estateId);
    expect(await opens(resident)).toEqual(["manager"]);
    expect((await review(contact)).homes).toEqual([]);
    expect((await endAccess(company, company, accessId)).status).toBe(204);
    expect(await opens(resident)).toEqual([]);
    expect(errorOf(await call("GET", "/estate/homes", resident))).toEqual([403, "not_allowed"]);
    // The same company is still here, and the review names it.
    expect((await review(contact)).homes).toMatchObject([
      { phone: person.phone, company: { name: company.name } },
    ]);
  });

  test("the review names the company of the time, also after gaps and a renewed appointment", async () => {
    const contact = await newEstate();
    const [a, b] = [await newCompany(), await newCompany()];
    const people = [];
    for (const company of [null, a, b, null, a]) {
      const current = await currentOf(contact);
      if (company) await appoint(contact, company);
      else if (current) {
        const body = { currentId: current.id };
        expect((await call("POST", "/estate/company/end", { ...contact, body })).status).toBe(200);
      }
      people.push({ ...(await addPerson(contact, "committee")), company });
    }
    const { roles } = await review(contact);
    for (const { roleId, company } of people) {
      const role = roles.find(({ id }) => id === roleId);
      expect(role?.givenUnder).toEqual(company && { name: company.name });
    }
  });
});

describe("a former manager who still has a home", () => {
  test("is in the review, with no company if they never came from one", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const person = { fullName: "A manager", phone: manager.phone };
    await moveIn(manager, "House 1", person);
    await moveIn(manager, "House 2", { fullName: "Real Resident", phone: testPhone() });
    expect((await review(contact)).homes).toEqual([]);
    expect((await call("DELETE", `/estate/roles/${manager.roleId}`, contact)).status).toBe(204);
    expect((await review(contact)).homes).toMatchObject([
      { ...person, homeLabel: "House 1", company: null },
    ]);
  });

  test("isn't the contact, who loses nothing", async () => {
    const contact = await newEstate();
    const person = { fullName: "Owner Contact", phone: contact.phone };
    const body = { role: "manager", person };
    const { roleId } = (await call("POST", "/estate/roles", { ...contact, body })).body;
    await moveIn(contact, "House 1", person);
    expect((await call("DELETE", `/estate/roles/${roleId}`, contact)).status).toBe(204);
    expect(await review(contact)).toEqual({ roles: [], homes: [] });
  });

  test("doesn't give away a company colleague who was never chosen for the estate", async () => {
    const { contact, company, colleague } = await runByCompany();
    const other = await newColleague(company);
    await moveIn(colleague, "House 1", { fullName: other.fullName, phone: other.phone });
    await appoint(contact, await newCompany());
    expect((await review(contact)).homes).toEqual([]);
  });
});

describe("a blocked number", () => {
  let staff: Staff;
  beforeAll(async () => {
    staff = await newStaff(await newAdmin(), "operations");
  });

  test("of a company admin closes the company and its estates, and unblocking brings no session back", async () => {
    const { contact, company } = await runByCompany();
    const self = { ...company, fullName: "" };
    await choose(company, { ...self, id: company.memberId }, contact.estateId);
    const { phone } = company;
    const block = { ...staff, body: { phone, reason: "lost_phone" } };
    expect((await staffCall("POST", "/phones/block", block)).status).toBe(204);
    const closed = [
      await call("GET", `/companies/${company.id}/people`, tokenOnly(company)),
      await call("GET", "/me/estates", tokenOnly(company)),
      await call("GET", "/estate", { token: company.token, estateId: contact.estateId }),
    ];
    for (const answer of closed) expect(errorOf(answer)).toEqual([401, "signed_out"]);

    const unblock = { ...staff, body: { phone } };
    expect((await staffCall("POST", "/phones/unblock", unblock)).status).toBe(204);
    expect((await call("GET", "/me/estates", tokenOnly(company))).status).toBe(401);
    expect((await mine({ token: await signIn(phone) })).companies).toHaveLength(1);
  });

  test("given as a new company's first admin opens nothing", async () => {
    const phone = testPhone();
    const block = { ...staff, body: { phone, reason: "lost_phone" } };
    await newCompany(undefined, phone);
    expect((await staffCall("POST", "/phones/block", block)).status).toBe(204);
    const body = {
      id: crypto.randomUUID(),
      name: "Wrong Number Again",
      admin: { fullName: "Wrong Number", phone },
    };
    expect((await staffCall("POST", "/companies", { ...staff, body })).status).toBe(201);
    const asked = await call("POST", "/auth/code", { body: { phone } });
    const verify = { requestId: asked.body.requestId, phone, code: "000000", client: "mobile" };
    expect((await call("POST", "/auth/verify", { body: verify })).status).toBe(401);
  });

  test("adding a company that fails at its last step leaves no company, and can be tried again", async () => {
    const phone = testPhone();
    const body = {
      id: crypto.randomUUID(),
      name: "Half Made",
      admin: { fullName: "Half Admin", phone },
    };
    const add = () => staffCall("POST", "/companies", { ...staff, body });
    await whileBroken("platform_activity", `new.target_id = '${body.id}'`, async () => {
      expect((await add()).status).toBe(500);
    });
    const { companies } = (await staffCall("GET", "/companies", staff)).body;
    expect(JSON.stringify(companies)).not.toContain(body.id);
    expect((await owner.query("select 1 from users where phone = $1", [phone])).rows).toEqual([]);
    expect((await add()).status).toBe(201);
  });
});

describe("failing part way", () => {
  test("removing someone who opens two estates: the second fails, so neither changes", async () => {
    const { contact, company, colleague } = await runByCompany();
    const second = await newEstate();
    await appoint(second, company);
    await choose(company, colleague, second.estateId);
    // The order is by id, so break the one that comes last.
    const [first, last] = [contact, second].sort((a, b) => (a.estateId < b.estateId ? -1 : 1));
    const when = `new.estate_id = '${last?.estateId}' and new.action = 'company_access.ended'`;
    await whileBroken("audit_log", when, async () => {
      expect(errorOf(await remove(company, company, colleague.id))).toEqual([500, "server_error"]);
    });
    for (const estate of [first, last] as Signed[]) {
      expect(await opens({ ...colleague, estateId: estate.estateId })).toEqual(["manager"]);
      expect(await history(estate, "company_access.ended")).toEqual([]);
    }
    expect((await peopleOf(company)).map(({ id }) => id)).toContain(colleague.id);
    expect((await remove(company, company, colleague.id)).status).toBe(204);
  });

  test("giving access: no access, no history and no new person in the estate", async () => {
    const { contact, company } = await runByCompany();
    const person = await newColleague(company);
    const when = `new.estate_id = '${contact.estateId}'`;
    await whileBroken("audit_log", when, async () => {
      const failed = await give(company, company, person.id, contact.estateId);
      expect(errorOf(failed)).toEqual([500, "server_error"]);
    });
    expect(await opens({ ...person, estateId: contact.estateId })).toBe("no_estate_access");
    const claim = { userId: await userIdOf(contact.phone), estateId: contact.estateId };
    const saved = await withEstate(main.db, claim, (access) =>
      findPerson(access, { fullName: "", phone: person.phone }),
    );
    expect(saved).toBeNull();
  });
});

describe("at the same moment", () => {
  const rounds = 5;

  test("two admins remove, choose or end the same person: one change, one entry", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, company, colleague } = await runByCompany();
      const second = await newColleague(company, { isAdmin: true });
      const person = await newColleague(company);
      const both = (send: (by: { token: string }) => ReturnType<typeof call>) =>
        Promise.all([send(company), send(second)]).then(codes);
      expect(await both((by) => give(by, company, person.id, contact.estateId))).toEqual([
        201,
        "already_has_access",
      ]);
      expect(await both((by) => endAccess(by, company, colleague.accessId))).toEqual([
        204,
        "changed",
      ]);
      expect(await both((by) => remove(by, company, person.id))).toEqual([204, "changed"]);
      expect(actions(await history(contact, "company_access."))).toEqual([
        "company_access.ended",
        "company_access.ended",
        "company_access.given",
        "company_access.given",
      ]);
    }
  });

  test("ending and replacing: one happens, and the other is told to look again", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, appointmentId, colleague } = await runByCompany();
      const next = await newCompany();
      const replacing = { code: next.code, companyId: next.id, currentId: appointmentId };
      const [replaced, ended] = await Promise.all([
        call("POST", "/estate/company", { ...contact, body: replacing }),
        call("POST", "/estate/company/end", { ...contact, body: { currentId: appointmentId } }),
      ]);
      expect([
        [201, "changed"],
        [200, "changed"],
      ]).toContainEqual(codes([replaced, ended]));
      expect((await currentOf(contact))?.name).toBe(
        replaced.status === 201 ? next.name : undefined,
      );
      expect(await history(contact, "company.")).toHaveLength(2);
      expect(await opens(colleague)).toBe("no_estate_access");
    }
  });

  test("two companies add the same new number, and the estate adds it as a guard: all are one person", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, company, colleague } = await runByCompany();
      const other = await newCompany();
      const phone = testPhone();
      const person = { fullName: "Same Person", phone, isAdmin: false };
      const added = await Promise.all([
        addToCompany(company, company, person),
        addToCompany(other, other, person),
      ]);
      expect(codes(added)).toEqual([201, 201]);
      const memberId = added[0]?.body.person.id;
      const guard = { role: "guard", person: { fullName: "Same Person", phone } };
      const both = await Promise.all([
        give(company, company, memberId, contact.estateId),
        call("POST", "/estate/roles", { ...colleague, body: guard }),
      ]);
      expect(codes(both)).toEqual([201, 201]);
      expect(await opens({ token: await signIn(phone), estateId: contact.estateId })).toEqual([
        "guard",
        "manager",
      ]);
      const { people } = (await call("GET", "/estate/people", contact)).body;
      expect(people.filter((p: { phone: string }) => p.phone === phone)).toHaveLength(1);
    }
  });

  test("a manager correcting a resident's name holds up the company choosing that resident", async () => {
    const { contact, company, colleague } = await runByCompany();
    const person = await newColleague(company);
    await moveIn(colleague, "House 1", { fullName: person.fullName, phone: person.phone });
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let started = () => {};
    const isOpen = new Promise<void>((resolve) => {
      started = resolve;
    });
    let pid = 0;
    const claim = { userId: await userIdOf(colleague.phone), estateId: contact.estateId };
    const correcting = withEstate(main.db, claim, async (access) => {
      const found = await findPerson(access, { fullName: "", phone: person.phone });
      expect(await rolesEverHeld(access, found?.id ?? "")).toEqual([]);
      const { rows } = await access.tx.execute<{ pid: number }>("select pg_backend_pid() as pid");
      pid = rows[0]?.pid ?? 0;
      started();
      await held;
    });
    await isOpen;
    let isGiven = false;
    const giving = give(company, company, person.id, contact.estateId).then((answer) => {
      isGiven = true;
      return answer;
    });
    try {
      await vi.waitFor(async () => {
        const waiting = await owner.query(
          "select 1 from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))",
          [pid],
        );
        expect(waiting.rows).toHaveLength(1);
      });
      expect(isGiven).toBe(false);
    } finally {
      finish();
    }
    await correcting;
    expect((await giving).status).toBe(201);
  });

  test("wrong codes by checking and by appointing share one limit", async () => {
    const contact = await newEstate();
    const body = { code: "ZZZZ9999", companyId: crypto.randomUUID(), currentId: null };
    const tries = await Promise.all(
      Array.from({ length: 14 }, (_, i) =>
        i % 2
          ? call("POST", "/estate/company", { ...contact, body })
          : call("POST", "/estate/company/check", { ...contact, body: { code: body.code } }),
      ),
    );
    expect(codes(tries)).toEqual([
      ...Array(10).fill("company_not_found"),
      ...Array(4).fill("too_many_tries"),
    ]);
  });
});

test("wrong codes count per person across estates, and run out after an hour", async () => {
  const contact = await newEstate();
  const company = await newCompany();
  const second = await newEstate();
  const check = (estateId: string, code: string) =>
    call("POST", "/estate/company/check", { token: contact.token, estateId, body: { code } });
  for (let i = 0; i < 10; i++) {
    expect((await check(contact.estateId, "ZZZZ9999")).status).toBe(404);
  }
  expect((await check(contact.estateId, company.code)).status).toBe(429);
  // Somebody else's estate is refused before any code is looked at.
  expect(errorOf(await check(second.estateId, company.code))).toEqual([404, "no_estate_access"]);
  expect((await appoint(second, company)).length).toBeGreaterThan(0);
  const hash = keyedHasher("test-secret-that-is-long-enough-to-use");
  const mineOnly = hash.companyCodeTries(await userIdOf(contact.phone));
  const move = async (minutes: number) => {
    const { rowCount } = await owner.query(
      `update sign_in_tries set created_at = created_at - make_interval(mins => $1)
       where ip_hash = $2`,
      [minutes, mineOnly],
    );
    expect(rowCount).toBe(10);
  };
  await move(59);
  expect((await check(contact.estateId, company.code)).status).toBe(429);
  await move(2);
  expect((await check(contact.estateId, company.code)).status).toBe(200);
  await appoint(contact, company);
});

describe("empty, huge and odd input", () => {
  test("is refused with a clear answer, and saves nothing", async () => {
    const { contact, company, appointmentId, colleague } = await runByCompany();
    const other = await newCompany();
    const good = { fullName: "Good Name", phone: testPhone(), isAdmin: false };
    const people = `/companies/${company.id}/people`;
    const appointing = { code: other.code, companyId: other.id, currentId: appointmentId };
    const bad: [string, string, unknown][] = [
      ["POST", people, undefined],
      ["POST", people, {}],
      ["POST", people, []],
      ["POST", people, { ...good, fullName: "" }],
      ["POST", people, { ...good, fullName: "   \u200b " }],
      ["POST", people, { ...good, fullName: "x".repeat(121) }],
      ["POST", people, { ...good, fullName: "Two\nLines" }],
      ["POST", people, { ...good, phone: "123" }],
      ["POST", people, { ...good, phone: "9".repeat(10_000) }],
      ["POST", people, { ...good, isAdmin: "yes" }],
      ["POST", people, { ...good, companyId: other.id }],
      ["POST", `${people}/${colleague.id}/estates`, {}],
      ["POST", `${people}/${colleague.id}/estates`, { estateId: "x" }],
      ["POST", "/estate/company/check", { code: "A".repeat(10_000) }],
      ["POST", "/estate/company/check", { code: 12345678 }],
      ["POST", "/estate/company", { code: other.code, companyId: other.id }],
      ["POST", "/estate/company", { ...appointing, currentId: "" }],
      ["POST", "/estate/company", { ...appointing, estateId: crypto.randomUUID() }],
      ["POST", "/estate/company/end", { currentId: null }],
    ];
    for (const [method, path, body] of bad) {
      const who = path.startsWith("/estate") ? contact : company;
      const answer = await call(method, path, { ...who, body });
      expect([path, body, ...errorOf(answer)]).toEqual([path, body, 400, "invalid_input"]);
    }
    for (const path of [`${people}/nobody/remove`, `${people}/%00/remove`]) {
      expect(errorOf(await call("POST", path, tokenOnly(company)))).toEqual([404, "not_found"]);
    }
    const huge = { ...good, fullName: "x".repeat(2_000_000) };
    expect((await addToCompany(company, company, huge)).status).toBe(413);
    expect(await peopleOf(company)).toHaveLength(2);
    expect((await currentOf(contact))?.id).toBe(appointmentId);
  });

  test("names are kept as typed, up to 120 letters in any script", async () => {
    const company = await newCompany();
    for (const fullName of [
      "Ọláyínká Ṣówándé",
      "محمد بن علي",
      "O'Brien-<b>& Co",
      "ọ".repeat(120),
    ]) {
      const added = await addToCompany(company, company, {
        fullName,
        phone: testPhone(),
        isAdmin: false,
      });
      expect([added.status, added.body.person?.fullName]).toEqual([201, fullName.normalize("NFC")]);
    }
  });

  test("the same number typed two ways is one person", async () => {
    const company = await newCompany();
    const phone = testPhone();
    const typed = `0${phone.slice(4, 7)} ${phone.slice(7, 10)}-${phone.slice(10)}`;
    const person = { fullName: "Typed Twice", phone, isAdmin: false };
    expect((await addToCompany(company, company, person)).status).toBe(201);
    const again = await addToCompany(company, company, { ...person, phone: typed });
    expect(errorOf(again)).toEqual([409, "already_in_company"]);
  });

  test("a big company: 40 people and 25 estates, and removing someone who opens them all", async () => {
    const company = await newCompany();
    const person = await newColleague(company);
    const estates = [];
    for (let i = 0; i < 25; i++) {
      const estate = await newEstate();
      await appoint(estate, company);
      await choose(company, person, estate.estateId);
      estates.push(estate);
    }
    for (let i = 0; i < 38; i++) {
      const body = { fullName: `Person ${i}`, phone: testPhone(), isAdmin: false };
      expect((await addToCompany(company, company, body)).status).toBe(201);
    }
    expect(await peopleOf(company)).toHaveLength(40);
    expect((await mine(person)).estates).toHaveLength(25);
    const next = await newCompany();
    // Five estates move on while the person is being removed.
    const moving = estates.slice(0, 5);
    const [removed, ...moved] = await Promise.all([
      remove(company, company, person.id),
      ...moving.map((estate) => tryToAppoint(estate, next)),
    ]);
    expect(removed.status).toBe(204);
    expect(moved.map(({ status }) => status)).toEqual(Array(5).fill(201));
    expect((await mine(person)).estates).toEqual([]);
    for (const estate of estates.slice(5)) {
      expect(actions(await history(estate, "company_access.ended"))).toHaveLength(1);
    }
  }, 60_000);
});

describe("who is refused", () => {
  test("every estate role, a resident and a company person, on every company route, changes nothing", async () => {
    const { contact, company, colleague } = await runByCompany();
    const resident = testPhone();
    await moveIn(colleague, "House 1", { fullName: "A Resident", phone: resident });
    const estateId = contact.estateId;
    const people: Signed[] = [
      contact,
      colleague,
      { token: await signIn(resident), estateId },
      ...(await Promise.all(
        estateRoles
          .filter((role) => role !== "principal")
          .map((role) =>
            addPerson(role === "staff" || role === "guard" ? colleague : contact, role),
          ),
      )),
    ];
    const bodies: Record<string, unknown> = {
      "POST /companies/:companyId/people": { fullName: "X", phone: testPhone(), isAdmin: true },
      "POST /companies/:companyId/people/:memberId/estates": { estateId },
      "POST /estate/company/check": { code: company.code },
      "POST /estate/company": { code: company.code, companyId: company.id, currentId: null },
      "POST /estate/company/end": { currentId: (await currentOf(contact))?.id },
    };
    // Read from the server, so a new route can't be forgotten here.
    const routes = app.routes.filter(
      ({ method, path }) =>
        method !== "ALL" && /^\/(companies\/|estate\/(company|access-review))/.test(path),
    );
    const names = new Set(routes.map(({ method, path }) => `${method} ${path}`));
    expect(names.size).toBe(11);
    for (const name of names) {
      const [method = "", path = ""] = name.split(" ");
      const full = path
        .replace(":companyId", company.id)
        .replace(":memberId", colleague.id)
        .replace(":accessId", colleague.accessId);
      const isCompany = path.startsWith("/companies");
      for (const who of people.slice(isCompany ? 0 : 1)) {
        const refused = await call(method, full, { ...who, body: bodies[name] });
        expect([name, ...errorOf(refused)]).toEqual(
          isCompany ? [name, 404, "no_company_access"] : [name, 403, "not_allowed"],
        );
      }
      expect([name, (await call(method, full, { estateId, body: bodies[name] })).status]).toEqual([
        name,
        401,
      ]);
    }
    expect(await peopleOf(company)).toHaveLength(2);
    expect(await opens(colleague)).toEqual(["manager"]);
    expect((await currentOf(contact))?.companyId).toBe(company.id);
  });

  test("a cookie from another website can't change a company", async () => {
    const { company, colleague } = await runByCompany();
    const path = `/companies/${company.id}/people/${colleague.id}/remove`;
    const cookie = `__Host-vento_session=${company.token}`;
    for (const origin of [undefined, "null", "https://evil.example"]) {
      const headers = { cookie, ...(origin && { origin }) };
      expect(errorOf(await call("POST", path, { headers }))).toEqual([403, "wrong_origin"]);
    }
    expect(await opens(colleague)).toEqual(["manager"]);
  });

  test("an admin who was removed and added again as a worker has no admin pages, with the same session", async () => {
    const { contact, company } = await runByCompany();
    const second = await newColleague(company, { isAdmin: true });
    await choose(company, second, contact.estateId);
    await remove(company, company, second.id);
    const back = await addToCompany(company, company, {
      fullName: "Back Again",
      phone: second.phone,
      isAdmin: false,
    });
    expect(back.status).toBe(201);
    const pages = await call("GET", `/companies/${company.id}/people`, tokenOnly(second));
    expect(errorOf(pages)).toEqual([404, "no_company_access"]);
    expect(await mine(second)).toEqual({ estates: [], companies: [] });
  });
});
