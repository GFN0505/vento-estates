import type { HomesToCheck, MyHome } from "@vento-living/contracts";
import { describe, expect, test, vi } from "vitest";
import { appoint, codes, history, newCompany, runByCompany } from "./company-helpers.ts";
import { app, call } from "./helpers.ts";
import {
  add,
  addMember,
  database,
  errorOf,
  homeOf,
  letAnswer,
  moveIn,
  myHomes,
  newHome,
  type Resident,
  removeMember,
  see,
  seen,
  someone,
  untilNotBusy,
  withTenant,
} from "./resident-helpers.ts";

// What a phone depends on: what it may send, and what it gets back.

const invalid = [400, "invalid_input"];
const routes = (homeId: string, id: string) =>
  [
    ["GET", "/me/homes"],
    ["GET", `/estate/my-homes/${homeId}`],
    ["POST", `/estate/my-homes/${homeId}/household`, someone()],
    ["POST", `/estate/my-homes/${homeId}/household/${id}/remove`],
    ["PATCH", `/estate/my-homes/${homeId}/household/${id}`, { answersGate: true }],
  ] as const;

describe("who is asking", () => {
  const everyRoute = async (who: Partial<Resident>, { homeId, linkId }: Resident) => {
    const answers = [];
    for (const [method, path, body] of routes(homeId, linkId)) {
      answers.push(errorOf(await call(method, path, { ...who, body })));
    }
    return answers;
  };

  test("no session, one that was signed out and a number that was blocked are all signed out", async () => {
    const { homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    const all = Array(5).fill([401, "signed_out"]);
    const { estateId } = tenant;
    expect(await everyRoute({ estateId }, member)).toEqual(all);
    expect(await everyRoute({ estateId, token: "made-up" }, member)).toEqual(all);
    const other = await withTenant();
    await call("POST", "/auth/sign-out", other.tenant);
    expect(await everyRoute(other.tenant, other.tenant)).toEqual(all);
    await database.query("update users set status = 'blocked' where phone = $1", [
      tenant.person.phone,
    ]);
    expect(await everyRoute(tenant, member)).toEqual(all);
    // Their household is still there.
    expect((await see(member, homeId)).status).toBe(200);
  });

  test("an estate that is missing or isn't one is the same as no estate", async () => {
    const { tenant } = await withTenant();
    const member = await addMember(tenant);
    const refused = [[200, undefined], ...Array(4).fill([404, "no_estate_access"])];
    const { token } = tenant;
    for (const estateId of ["", "palm-court", crypto.randomUUID()]) {
      expect(await everyRoute({ token, estateId }, member)).toEqual(refused);
    }
    expect((await seen(tenant)).people).toHaveLength(1);
  });
});

describe("what was sent", () => {
  /** Sends the text as it is, so it needn't be JSON. */
  const sendText = async (who: Resident, method: string, path: string, body?: string) => {
    const response = await app.request(path, {
      method,
      headers: {
        authorization: `Bearer ${who.token}`,
        "x-estate-id": who.estateId,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body }),
    });
    const answer = (await response.json()) as { error?: { code: string } };
    return [response.status, answer.error?.code];
  };

  test("anything but the right JSON is refused, uses no tries and saves nothing", async () => {
    const { homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    const before = await seen(tenant);
    const household = `/estate/my-homes/${homeId}/household`;
    for (const body of [undefined, "", "{", "null", "[]", '"text"', "{}"]) {
      expect(await sendText(tenant, "POST", household, body), body).toEqual(invalid);
      const one = `${household}/${member.linkId}`;
      expect(await sendText(tenant, "PATCH", one, body), body).toEqual(invalid);
    }
    for (const answersGate of [null, 1, "true"]) {
      expect(errorOf(await letAnswer(tenant, homeId, member.linkId, answersGate))).toEqual(invalid);
    }
    for (const wrong of [
      { fullName: "   " },
      { fullName: "Two\nlines" },
      { fullName: "Nothing\0here" },
      { fullName: "\u200b" },
      { fullName: "Broken \ud800" },
      { fullName: null },
      { fullName: ["Bola"] },
      { phone: "" },
      { phone: "+" },
      { phone: 8031234567 },
      { phone: "0803 123 456" },
      { phone: "9".repeat(5000) },
    ]) {
      const answer = await add(tenant, homeId, { ...someone(), ...wrong });
      expect(errorOf(answer), JSON.stringify(wrong)).toEqual(invalid);
    }
    const huge = JSON.stringify({ ...someone(), fullName: "x".repeat(70_000) });
    expect(await sendText(tenant, "POST", household, huge)).toEqual([413, "too_large"]);
    expect(await seen(tenant)).toEqual(before);
    for (let n = 0; n < 9; n++) expect((await add(tenant, homeId)).status).toBe(201);
    expect(errorOf(await add(tenant, homeId))).toEqual([429, "too_many_tries"]);
  });

  test("long and unusual names come back as typed, tidied, to the resident and the estate", async () => {
    const { manager, homeId, tenant } = await withTenant();
    const names = [
      ["x".repeat(120), "x".repeat(120)],
      ["ọ".repeat(120), "ọ".repeat(120)],
      ["  Ọlá   Adébáyọ̀ ", "Ọlá Adébáyọ̀"],
      ["محمد بن علي", "محمد بن علي"],
      ['<b>O\'Neil</b> & "Sons"; --', '<b>O\'Neil</b> & "Sons"; --'],
      ["Bola 😀", "Bola 😀"],
      ["%s $1 \\", "%s $1 \\"],
    ] as const;
    for (const [fullName] of names) {
      expect((await add(tenant, homeId, someone(fullName))).status, fullName).toBe(201);
    }
    const tidied = names.map(([, name]) => name.normalize("NFC"));
    expect((await seen(tenant)).people.map(({ name }) => name)).toEqual(tidied);
    const { current } = await homeOf(manager, homeId);
    expect(current.slice(1).map(({ fullName }) => fullName)).toEqual(tidied);
  });

  test("ids work in capitals", async () => {
    const { tenant } = await withTenant();
    const member = await addMember(tenant);
    const who = { ...tenant, estateId: tenant.estateId.toUpperCase() };
    const homeId = tenant.homeId.toUpperCase();
    expect((await see(who, homeId)).body).toEqual((await see(tenant, tenant.homeId)).body);
    expect((await letAnswer(who, homeId, member.linkId.toUpperCase())).status).toBe(200);
    expect((await removeMember(who, homeId, member.linkId.toUpperCase())).status).toBe(200);
  });
});

describe("after a lost answer", () => {
  test("the same person typed a little differently is a repeat, in every home", async () => {
    const { contact, manager, homeId, tenant } = await withTenant();
    const secondHome = await newHome(manager);
    await moveIn(manager, secondHome, { kind: "tenant" }, tenant.person);
    const { phone } = someone();
    const local = `0${phone.slice(4)}`;
    for (const home of [homeId, secondHome]) {
      const first = await add(tenant, home, { fullName: "Ọlá Bello", phone });
      expect(first.status).toBe(201);
      for (const person of [
        { fullName: "Ọlá Bello".normalize("NFD"), phone: local },
        { fullName: " Ọlá  Bello ", phone: `${local.slice(0, 4)} ${local.slice(4)}` },
      ]) {
        const repeat = await add(tenant, home, person);
        expect(repeat.status).toBe(201);
        expect(repeat.body).toEqual(first.body);
      }
    }
    const added = (await history(contact, "occupancy.added")).filter(
      ({ personName }) => personName?.normalize("NFC") === "Ọlá Bello".normalize("NFC"),
    );
    expect(added).toHaveLength(2);
  });

  test("capitals don't matter either, but another name is not a repeat", async () => {
    const { homeId, tenant } = await withTenant();
    const { phone } = someone();
    const first = await add(tenant, homeId, { fullName: "Bola Ade", phone });
    const repeat = await add(tenant, homeId, { fullName: " bola  ADE", phone });
    expect(repeat.status).toBe(201);
    expect(repeat.body).toEqual(first.body);
    const other = await add(tenant, homeId, { fullName: "Bola Adé", phone });
    expect(errorOf(other)).toEqual([409, "already_in_home"]);
  });

  test("a repeat works when the home is full or the tries are used up, and says how it is now", async () => {
    const { homeId, tenant } = await withTenant();
    const people = Array.from({ length: 10 }, () => someone());
    for (const person of people) expect((await add(tenant, homeId, person)).status).toBe(201);
    const repeat = await add(tenant, homeId, people[9]);
    expect(repeat.status).toBe(201);
    expect(repeat.body.home).toMatchObject({ placesLeft: 0 });
    expect((repeat.body.home as MyHome).people).toHaveLength(10);
  });

  test("a late repeat of Remove doesn't touch someone added again", async () => {
    const { homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    await removeMember(tenant, homeId, member.linkId);
    const again = await addMember(tenant, member.person);
    const late = await removeMember(tenant, homeId, member.linkId);
    expect(late.status).toBe(200);
    expect((late.body.home as MyHome).people.map(({ id }) => id)).toEqual([again.linkId]);
  });
});

describe("at the same time as the estate", () => {
  test("a manager and the tenant add the same new number: one link, and no surprise", async () => {
    for (let round = 0; round < 6; round++) {
      const { manager, homeId, tenant } = await withTenant();
      const { phone } = someone();
      const { version } = await homeOf(manager, homeId);
      const body = {
        ...{ version, kind: "household", underId: tenant.linkId },
        person: { fullName: "By The Manager", phone },
      };
      const [byManager, byTenant] = await Promise.all([
        untilNotBusy(() =>
          call("POST", `/estate/homes/${homeId}/occupancies`, { ...manager, body }),
        ),
        untilNotBusy(() => add(tenant, homeId, { fullName: "By The Tenant", phone })),
      ]);
      const { people } = await seen(tenant);
      expect(people).toHaveLength(1);
      if (byTenant.status === 201) {
        expect(codes([byManager])).toEqual(["changed"]);
        expect(people[0]).toMatchObject({ name: "By The Tenant", addedByEstate: false });
      } else {
        expect(byManager.status).toBe(201);
        expect(errorOf(byTenant)).toEqual([409, "already_in_home"]);
        expect(people[0]).toMatchObject({ name: "By The Manager", addedByEstate: true });
      }
    }
  });

  test("the company is replaced while a tenant adds someone: both of them are listed", async () => {
    for (let round = 0; round < 4; round++) {
      const { contact, colleague } = await runByCompany();
      const next = await newCompany();
      const homeId = await newHome(colleague);
      const tenant = await moveIn(colleague, homeId, { kind: "tenant" });
      const [, added] = await Promise.all([
        appoint(contact, next),
        untilNotBusy(() => add(tenant, homeId)),
      ]);
      expect(added.status).toBe(201);
      const { homes } = (await call("GET", "/estate/homes-to-check", contact)).body as HomesToCheck;
      expect(homes).toMatchObject([
        {
          people: [
            { reasons: ["nobody_stands_behind"], addedByResident: false },
            { reasons: ["nobody_stands_behind"], addedByResident: true, standsBehind: null },
          ],
        },
      ]);
    }
  });
});

test("an estate that is busy is left out of the list, which says so", async () => {
  const one = await withTenant();
  const two = await withTenant();
  await moveIn(two.manager, await newHome(two.manager), { kind: "tenant" }, one.tenant.person);
  const ask = ({ token }: Resident) => call("GET", "/me/homes", { token });
  const whole = await ask(one.tenant);
  expect(whole.body).toMatchObject({ incomplete: false, homes: [{}, {}] });
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  await database.query("begin");
  try {
    // As when its company is being changed.
    await database.query("select take_estate($1)", [one.contact.estateId]);
    const started = performance.now();
    const { status, body } = await ask(one.tenant);
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(status).toBe(200);
    expect(body).toEqual({
      incomplete: true,
      homes: whole.body.homes.filter(
        ({ estateId }: { estateId: string }) => estateId === two.contact.estateId,
      ),
    });
    // With nothing to show, an empty list would say they have no home.
    await database.query("select take_estate($1)", [two.contact.estateId]);
    expect(errorOf(await ask(one.tenant))).toEqual([503, "busy"]);
    expect(errorOf(await ask(two.tenant))).toEqual([503, "busy"]);
  } finally {
    await database.query("rollback");
    logged.mockRestore();
  }
  expect((await ask(one.tenant)).body).toEqual(whole.body);
  // Someone with no home at all gets an empty list that is whole.
  expect((await ask(one.contact as unknown as Resident)).body).toEqual({
    incomplete: false,
    homes: [],
  });
});

test("many busy estates together hold the list up for about a second, and the rest are in it", async () => {
  const { contact, tenant } = await withTenant();
  const busy = [];
  for (let n = 0; n < 6; n++) {
    const { contact, manager } = await withTenant();
    await moveIn(manager, await newHome(manager), { kind: "tenant" }, tenant.person);
    busy.push(contact.estateId);
  }
  expect(await myHomes(tenant)).toHaveLength(7);
  await database.query("begin");
  try {
    for (const estateId of busy) await database.query("select take_estate($1)", [estateId]);
    const started = performance.now();
    const { status, body } = await call("GET", "/me/homes", { token: tenant.token });
    // Half a second for each would be three.
    expect(performance.now() - started).toBeLessThan(2_200);
    expect(status).toBe(200);
    expect(body).toMatchObject({ incomplete: true, homes: [{ estateId: contact.estateId }] });
    expect(body.homes).toHaveLength(1);
  } finally {
    await database.query("rollback");
  }
});

test("an estate whose last link ends while the list is being read is left out", async () => {
  const one = await withTenant();
  const two = await withTenant();
  await moveIn(two.manager, await newHome(two.manager), { kind: "tenant" }, one.tenant.person);
  expect(await myHomes(one.tenant)).toHaveLength(2);
  await database.query("begin");
  let list: ReturnType<typeof call>;
  try {
    // As when the company is being changed, so the list waits to open this estate.
    await database.query("select take_estate($1)", [one.contact.estateId]);
    await database.query("update occupancies set own_ends_at = clock_timestamp() where id = $1", [
      one.tenant.linkId,
    ]);
    list = call("GET", "/me/homes", { token: one.tenant.token });
    await vi.waitFor(
      async () => {
        const { rows } = await database.query(
          "select 1 from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))",
        );
        expect(rows).toHaveLength(1);
      },
      { interval: 5, timeout: 3_500 },
    );
  } finally {
    await database.query("commit");
  }
  const { status, body } = await list;
  expect(status).toBe(200);
  expect(body.homes).toMatchObject([{ estateId: two.contact.estateId }]);
});

test("someone with homes in two estates is never mixed up between them", async () => {
  const one = await withTenant();
  const two = await withTenant();
  const homeId = await newHome(two.manager);
  const there = await moveIn(
    two.manager,
    homeId,
    { kind: "owner", livesHere: false },
    one.tenant.person,
  );
  const member = await addMember(one.tenant);
  expect(await myHomes(there)).toHaveLength(2);
  // The right home with the other estate's id, and the other way round.
  for (const who of [
    { ...one.tenant, estateId: two.contact.estateId },
    { ...there, homeId, estateId: one.contact.estateId },
  ]) {
    expect(errorOf(await see(who, who.homeId))).toEqual([404, "no_home_access"]);
    expect(errorOf(await add(who, who.homeId))).toEqual([404, "no_home_access"]);
  }
  // Tenant in one gives nothing in the one they let.
  expect(errorOf(await add(there, homeId))).toEqual([403, "not_allowed"]);
  expect(errorOf(await removeMember(there, homeId, member.linkId))).toEqual([403, "not_allowed"]);
  expect((await seen(one.tenant)).people).toHaveLength(1);
});
