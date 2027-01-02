import { giveRole, withEstate } from "@vento-living/db";
import { testPhone } from "@vento-living/db/testing";
import { describe, expect, test, vi } from "vitest";
import {
  actions,
  addToCompany,
  appoint,
  choose,
  codes,
  currentOf,
  endAccess,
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
} from "./company-helpers.ts";
import { addPerson, call, main, newEstate } from "./helpers.ts";
import { owner } from "./staff-helpers.ts";

// Real requests at the same moment. Where either order is fine, the test checks what must be true
// after both.

const rounds = 6;
// Each test is up to a hundred requests. On a busy machine they are slow together, without a fault.
vi.setConfig({ testTimeout: 60_000 });
const replaceWith = async (
  contact: Awaited<ReturnType<typeof newEstate>>,
  next: { code: string; id: string },
) => {
  const currentId = (await currentOf(contact))?.id ?? null;
  const body = { code: next.code, companyId: next.id, currentId };
  return () => call("POST", "/estate/company", { ...contact, body });
};

describe("replacing a company", () => {
  test("waits for a request its manager already started, so the review shows what it saved", async () => {
    const { contact, colleague } = await runByCompany();
    const { rows } = await owner.query("select id from users where phone = $1", [colleague.phone]);
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let started = () => {};
    const isOpen = new Promise<void>((resolve) => {
      started = resolve;
    });
    const person = { fullName: "Late Guard", phone: testPhone() };
    const claim = { userId: rows[0].id, estateId: contact.estateId };
    const running = withEstate(main.db, claim, async (access) => {
      await giveRole(access, person, "guard");
      started();
      await held;
    });
    await isOpen;
    const replacing = (await replaceWith(contact, await newCompany()))();
    await vi.waitFor(async () => {
      const waiting = await owner.query(
        `select 1 from pg_locks where locktype = 'advisory' and not granted
           and ((classid::bigint << 32) | objid::bigint) = estate_lock_key($1)`,
        [contact.estateId],
      );
      expect(waiting.rows).toHaveLength(1);
    });
    finish();
    await running;
    expect((await replacing).status).toBe(201);
    expect((await review(contact)).roles).toMatchObject([{ fullName: "Late Guard" }]);
    expect(await opens(colleague)).toBe("no_estate_access");
  });

  test("while its manager adds guards: the review misses nobody", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, colleague } = await runByCompany();
      const replace = await replaceWith(contact, await newCompany());
      const addGuard = () =>
        call("POST", "/estate/roles", {
          ...colleague,
          body: { role: "guard", person: { fullName: "A guard", phone: testPhone() } },
        });
      const results = await Promise.all([addGuard(), addGuard(), replace(), addGuard()]);
      expect(results[2]?.status).toBe(201);
      const saved = results.filter((result, i) => i !== 2 && result.status === 201);
      expect((await review(contact)).roles).toHaveLength(saved.length);
      expect((await addGuard()).status).toBe(404);
    }
  });

  test("while its admin chooses someone: they never keep access", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, company } = await runByCompany();
      const person = await newColleague(company);
      const replace = await replaceWith(contact, await newCompany());
      const [given, replaced] = await Promise.all([
        give(company, company, person.id, contact.estateId),
        replace(),
      ]);
      expect(replaced.status).toBe(201);
      expect([201, "not_found"]).toContain(codes([given])[0]);
      expect(await opens({ token: person.token, estateId: contact.estateId })).toBe(
        "no_estate_access",
      );
    }
  });

  test("with two others at once: one wins, and the other is told to look again", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact } = await runByCompany();
      const [one, two] = [await newCompany(), await newCompany()];
      const both = [await replaceWith(contact, one), await replaceWith(contact, two)];
      expect(codes(await Promise.all(both.map((send) => send())))).toEqual([201, "changed"]);
      expect(actions(await history(contact, "company.replaced"))).toHaveLength(1);
      expect([one.name, two.name]).toContain((await currentOf(contact))?.name);
    }
  });

  test("while it removes someone who can open two estates: neither blocks the other", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, company, colleague } = await runByCompany();
      const second = await newEstate();
      await appoint(second, company);
      await choose(company, colleague, second.estateId);
      const replaces = [
        await replaceWith(contact, await newCompany()),
        await replaceWith(second, await newCompany()),
      ];
      const results = await Promise.all([
        remove(company, company, colleague.id),
        ...replaces.map((send) => send()),
      ]);
      expect(results.map(({ status }) => status)).toEqual([204, 201, 201]);
      expect((await mine(colleague)).estates).toEqual([]);
      for (const estate of [contact, second]) {
        // Ended by the company, or with the appointment, but never recorded twice.
        const ended = await history(estate, "company_access.ended");
        expect(ended.length).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("two admins of one company", () => {
  test("who remove each other: one always remains, and the other is out", async () => {
    for (let round = 0; round < rounds; round++) {
      const first = await newCompany();
      const second = await newColleague(first, { isAdmin: true });
      const results = await Promise.all([
        remove(first, first, second.id),
        remove(second, first, first.memberId),
      ]);
      expect(codes(results)).toEqual([204, "no_company_access"]);
      const reading = [first, second].map(async ({ token }) =>
        call("GET", `/companies/${first.id}/people`, { token }),
      );
      expect(codes(await Promise.all(reading))).toEqual([200, "no_company_access"]);
    }
  });

  test("where one is removed while changing things: each change is whole or refused", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, company, colleague } = await runByCompany();
      const second = await newColleague(company, { isAdmin: true });
      const person = { fullName: "Late Person", phone: testPhone(), isAdmin: false };
      const [removed, added, ended] = await Promise.all([
        remove(company, company, second.id),
        addToCompany(second, company, person),
        endAccess(second, company, colleague.accessId),
      ]);
      expect(removed.status).toBe(204);
      expect([201, "no_company_access"]).toContain(codes([added])[0]);
      const people = await peopleOf(company);
      expect(people.some(({ fullName }) => fullName === "Late Person")).toBe(added.status === 201);
      expect(await opens(colleague)).toEqual(
        ended.status === 204 ? "no_estate_access" : ["manager"],
      );
      expect(await history(contact, "company_access.ended")).toHaveLength(
        ended.status === 204 ? 1 : 0,
      );
    }
  });

  test("where one is removed and chosen at once: no access is left", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, company } = await runByCompany();
      const second = await newColleague(company, { isAdmin: true });
      const person = await newColleague(company);
      const [given, removed] = await Promise.all([
        give(second, company, person.id, contact.estateId),
        remove(company, company, person.id),
      ]);
      expect(removed.status).toBe(204);
      expect([201, "not_found"]).toContain(codes([given])[0]);
      expect(await opens({ token: person.token, estateId: contact.estateId })).toBe(
        "no_estate_access",
      );
      const entries = actions(await history(contact, "company_access.")).slice(0, -1);
      expect(entries).toEqual(
        given.status === 201 ? ["company_access.ended", "company_access.given"] : [],
      );
    }
  });
});

test("appointing while someone is removed from the company: neither affects the other", async () => {
  for (let round = 0; round < rounds; round++) {
    const contact = await newEstate();
    const company = await newCompany();
    const person = await newColleague(company);
    const send = await replaceWith(contact, company);
    const [appointed, removed] = await Promise.all([send(), remove(company, company, person.id)]);
    expect([appointed.status, removed.status]).toEqual([201, 204]);
    expect((await mine(person)).estates).toEqual([]);
  }
});

test("someone removed during their own requests is refused at the next one", async () => {
  const { company, colleague } = await runByCompany();
  const results = await Promise.all([
    ...Array.from({ length: 5 }, () => call("GET", "/estate/homes", colleague)),
    remove(company, company, colleague.id),
  ]);
  for (const { status } of results.slice(0, 5)) expect([200, 404]).toContain(status);
  expect(results[5]?.status).toBe(204);
  expect(await opens(colleague)).toBe("no_estate_access");
});

test("many requests in one estate never wait for each other", async () => {
  const { contact, colleague } = await runByCompany();
  const guard = await addPerson(colleague, "guard");
  const { rows } = await owner.query("select id from users where phone = $1", [contact.phone]);
  const claim = { userId: rows[0].id, estateId: contact.estateId };
  // One request is held open while the others finish.
  await withEstate(main.db, claim, async () => {
    expect([await opens(guard), await opens(colleague)]).toEqual([["guard"], ["manager"]]);
    expect((await call("GET", "/estate/company", contact)).status).toBe(200);
  });
});
