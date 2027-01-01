import type { Home, HomePerson } from "@vento-living/contracts";
import { testPhone, testUrls } from "@vento-living/db/testing";
import { lagosDate } from "@vento-living/domain";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { addPerson, call, newEstate, signIn } from "./helpers.ts";

type Who = { estateId: string; token: string };
const today = () => lagosDate(new Date());
const dayFromNow = (days: number) => lagosDate(new Date(Date.now() + days * 86_400_000));

/** An estate with a manager and the homes asked for. */
async function setUp(...labels: string[]) {
  const contact = await newEstate();
  const manager = await addPerson(contact, "manager");
  const homes: { id: string; label: string }[] = [];
  if (labels.length > 0) {
    const added = await call("POST", "/estate/homes", { ...manager, body: { labels } });
    expect(added.status).toBe(201);
    homes.push(...added.body.homes);
  }
  return { contact, manager, homeId: homes[0]?.id ?? "", homes };
}

const readHome = async (who: Who, id: string): Promise<Home> =>
  (await call("GET", `/estate/homes/${id}`, who)).body.home;

/** Sends a change with the home's latest version. */
async function change(who: Who, homeId: string, path: string, body: object = {}) {
  const { version } = await readHome(who, homeId);
  return call("POST", `/estate/homes/${homeId}/${path}`, { ...who, body: { version, ...body } });
}

/** Adds someone new to a home and signs them in. */
async function moveIn(who: Who, homeId: string, link: object, fullName = "Resident") {
  const phone = testPhone();
  const added = await change(who, homeId, "occupancies", { ...link, person: { fullName, phone } });
  expect(added.status).toBe(201);
  const person = (added.body.home as Home).current.find((p) => p.phone === phone) as HomePerson;
  return { ...person, estateId: who.estateId, token: await signIn(phone) };
}

/** Puts a different owner or tenant in each home, straight into the database to save time. */
async function fillEveryHome(estateId: string) {
  const client = new pg.Client({ connectionString: testUrls("api").app });
  await client.connect();
  try {
    await client.query("select set_config('app.estate_id', $1, false)", [estateId]);
    await client.query(
      `insert into users (phone)
       select '+234900' || lpad(n::text, 7, '0') from generate_series(1, 1000) n`,
    );
    await client.query(
      `insert into estate_people (estate_id, user_id, full_name, phone)
       select $1, id, 'Resident', phone from users where phone like '+234900%'`,
      [estateId],
    );
    await client.query(
      `insert into occupancies (estate_id, home_id, person_id, kind, lives_here)
       select $1, h.id, p.id, case when h.n % 2 = 0 then 'owner' else 'tenant' end, true
       from (select id, row_number() over (order by id) as n from homes) h
       join (select id, row_number() over (order by id) as n from estate_people
             where phone like '+234900%') p using (n)`,
      [estateId],
    );
  } finally {
    await client.end();
  }
}

const opens = async (who: Who) => (await call("GET", "/estate", who)).status;
const codes = (results: { status: number; body: { error?: { code: string } } }[]) =>
  results.map((r) => r.body?.error?.code ?? r.status).sort();
const history = async (who: Who, action?: string) =>
  (await call("GET", "/estate/audit", who)).body.entries.filter(
    (entry: { action: string }) => !action || entry.action === action,
  );

describe("adding homes", () => {
  test("50 names with 2 duplicates are named, and nothing is saved until fixed", async () => {
    const { manager } = await setUp();
    const labels = Array.from({ length: 48 }, (_, i) => `House ${i + 1}`);
    const sent = [...labels, "  house   7 ", "HOUSE 12"];
    const refused = await call("POST", "/estate/homes", { ...manager, body: { labels: sent } });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({
      code: "duplicate_homes",
      details: { repeated: ["House 7", "House 12"], existing: [] },
    });
    expect((await call("GET", "/estate/homes", manager)).body).toEqual({ homes: [] });
    expect(await history(manager, "homes.added")).toEqual([]);

    const added = await call("POST", "/estate/homes", { ...manager, body: { labels } });
    expect(added.body.homes).toHaveLength(48);
    const again = await call("POST", "/estate/homes", {
      ...manager,
      body: { labels: ["house 3", "House 99"] },
    });
    expect(again.body.error.details).toEqual({ repeated: [], existing: ["House 3"] });
    const { homes } = (await call("GET", "/estate/homes", manager)).body;
    // "House 2" comes before "House 10".
    expect(homes.map((h: { label: string }) => h.label)).toEqual(labels);
    expect(await history(manager, "homes.added")).toMatchObject([{ details: { count: 48 } }]);
  });

  test("the same list sent twice at once is added once", async () => {
    const { manager } = await setUp();
    const labels = Array.from({ length: 30 }, (_, i) => `Flat ${i + 1}`);
    const send = (list: string[]) =>
      call("POST", "/estate/homes", { ...manager, body: { labels: list } });
    const results = await Promise.all([send(labels), send([...labels].reverse()), send(labels)]);
    expect(codes(results)).toEqual([201, "duplicate_homes", "duplicate_homes"]);
    expect((await call("GET", "/estate/homes", manager)).body.homes).toHaveLength(30);
    expect(await history(manager, "homes.added")).toHaveLength(1);
  });

  test("names must be sensible", async () => {
    const { manager } = await setUp();
    for (const labels of [
      [],
      [" "],
      ["x".repeat(61)],
      ["a\u0000b"],
      ["broken \ud800"],
      ["\u3164"],
      Array(501).fill("x"),
    ]) {
      const result = await call("POST", "/estate/homes", { ...manager, body: { labels } });
      expect([result.status, result.body.error.code]).toEqual([400, "invalid_input"]);
    }
  });

  test("names that look the same count as the same home", async () => {
    const { manager } = await setUp();
    const add = (labels: string[]) =>
      call("POST", "/estate/homes", { ...manager, body: { labels } });
    expect((await add(["Ọ̀na Villa".normalize("NFD"), "House\u200b 1"])).status).toBe(201);
    const again = await add(["Ọ̀na Villa".normalize("NFC"), "House 1"]);
    expect(again.body.error.code).toBe("duplicate_homes");
    expect(again.body.error.details.existing).toHaveLength(2);
  });

  test("1,000 homes come back in one quick answer", async () => {
    const { manager } = await setUp();
    for (const block of ["A", "B"]) {
      const labels = Array.from({ length: 500 }, (_, i) => `Block ${block}, flat ${i + 1}`);
      const added = await call("POST", "/estate/homes", { ...manager, body: { labels } });
      expect(added.status).toBe(201);
    }
    await fillEveryHome(manager.estateId);
    const started = performance.now();
    const { homes } = (await call("GET", "/estate/homes", manager)).body;
    expect(homes).toHaveLength(1000);
    const filled = homes.filter((h: { owner: string; tenant: string }) => h.owner ?? h.tenant);
    expect(filled).toHaveLength(1000);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("renaming and archiving", () => {
  test("a rename needs the latest version and a free name", async () => {
    const { manager, homeId } = await setUp("House 1", "House 2");
    const rename = (version: number, label: string) =>
      call("PATCH", `/estate/homes/${homeId}`, { ...manager, body: { version, label } });
    const twice = await Promise.all([rename(1, "Villa 1"), rename(1, "Villa 1")]);
    expect(codes(twice)).toEqual([200, "changed"]);
    const taken = await rename(2, "HOUSE 2");
    expect(taken.body.error).toMatchObject({
      code: "duplicate_homes",
      details: { existing: ["HOUSE 2"] },
    });
    // A refused change doesn't use up the version.
    expect((await rename(2, "villa 1")).body.home).toMatchObject({ label: "villa 1", version: 3 });
    expect((await rename(3, "villa 1")).status).toBe(200);
    expect(await history(manager, "home.renamed")).toHaveLength(2);
  });

  test("two people swapping names at once are never shown an error", async () => {
    const { manager, homes } = await setUp("A1", "A2", "B1", "B2", "C1", "C2");
    const ids = new Map(homes.map(({ id, label }) => [label, id]));
    const rename = (from: string, label: string) =>
      call("PATCH", `/estate/homes/${ids.get(from)}`, { ...manager, body: { version: 1, label } });
    const results = await Promise.all(
      ["A", "B", "C"].flatMap((x) => [rename(`${x}1`, `${x}2`), rename(`${x}2`, `${x}1`)]),
    );
    for (const { body } of results)
      expect(["changed", "duplicate_homes", "busy"]).toContain(body.error.code);
  });

  test("an occupied home can't be archived, and an archived one keeps its history", async () => {
    const { manager, homeId } = await setUp("House 1");
    const owner = await moveIn(manager, homeId, { kind: "owner", livesHere: false });
    const refused = await change(manager, homeId, "archive");
    expect([refused.status, refused.body.error.code]).toEqual([409, "home_occupied"]);
    await change(manager, homeId, `occupancies/${owner.id}/end`, { lastDay: dayFromNow(3) });
    expect((await change(manager, homeId, "archive")).body.error.code).toBe("home_occupied");
    await change(manager, homeId, `occupancies/${owner.id}/end`, { lastDay: null });

    const archived = await change(manager, homeId, "archive");
    expect(archived.body.home).toMatchObject({ current: [], past: [{ fullName: "Resident" }] });
    expect(archived.body.home.archivedAt).toEqual(expect.any(String));
    expect(await readHome(manager, homeId)).toEqual(archived.body.home);
    const person = { fullName: "New", phone: testPhone() };
    for (const [path, body] of [
      ["archive", {}],
      ["occupancies", { kind: "tenant", person }],
    ] as const) {
      expect((await change(manager, homeId, path, body)).body.error.code).toBe("changed");
    }
    // The name is free again.
    const body = { labels: ["House 1"] };
    expect((await call("POST", "/estate/homes", { ...manager, body })).status).toBe(201);
    expect(await history(manager, "home.archived")).toMatchObject([{ homeLabel: "House 1" }]);
  });

  test("archiving and adding someone at once: exactly one happens", async () => {
    const { manager, homes } = await setUp("1", "2", "3", "4", "5", "6");
    for (const { id } of homes) {
      const person = { fullName: "New", phone: testPhone() };
      const results = await Promise.all([
        call("POST", `/estate/homes/${id}/archive`, { ...manager, body: { version: 1 } }),
        call("POST", `/estate/homes/${id}/occupancies`, {
          ...manager,
          body: { version: 1, kind: "tenant", person },
        }),
      ]);
      expect(codes(results)).toContain("changed");
      const home = await readHome(manager, id);
      expect(home.current.length).toBe(home.archivedAt ? 0 : 1);
    }
  });
});

describe("people in a home", () => {
  test("a second owner or main tenant is refused", async () => {
    const { manager, homeId } = await setUp("House 1");
    const owner = { kind: "owner", livesHere: false };
    await moveIn(manager, homeId, owner);
    const tenant = await moveIn(manager, homeId, { kind: "tenant" });
    const add = (link: object) =>
      change(manager, homeId, "occupancies", {
        ...link,
        person: { fullName: "Second", phone: testPhone() },
      });
    expect((await add(owner)).body.error.code).toBe("owner_exists");
    expect((await add({ kind: "tenant" })).body.error.code).toBe("tenant_exists");
    const same = { kind: "household", underId: tenant.id, person: { personId: tenant.personId } };
    expect((await change(manager, homeId, "occupancies", same)).body.error.code).toBe(
      "already_in_home",
    );
    const { homes } = (await call("GET", "/estate/homes", manager)).body;
    expect(homes).toMatchObject([{ owner: "Resident", tenant: "Resident" }]);
  });

  test("two tenants added at once: one wins and is recorded once", async () => {
    const { manager, homeId } = await setUp("House 1");
    const results = await Promise.all(
      ["A", "B", "C"].map((fullName) =>
        call("POST", `/estate/homes/${homeId}/occupancies`, {
          ...manager,
          body: { version: 1, kind: "tenant", person: { fullName, phone: testPhone() } },
        }),
      ),
    );
    expect(codes(results)).toEqual([201, "changed", "changed"]);
    expect((await readHome(manager, homeId)).current).toHaveLength(1);
    expect(await history(manager, "occupancy.added")).toHaveLength(1);
  });

  test("the same new person added to two homes at once is saved once", async () => {
    const { manager, homes } = await setUp("House 1", "House 2");
    const person = { fullName: "Ada Obi", phone: testPhone() };
    const results = await Promise.all(
      homes.map(({ id }) =>
        call("POST", `/estate/homes/${id}/occupancies`, {
          ...manager,
          body: { version: 1, kind: "tenant", person },
        }),
      ),
    );
    expect(codes(results)).toEqual([201, 201]);
    expect(new Set(results.map((r) => r.body.home.current[0].personId)).size).toBe(1);
  });

  test("End now stops a tenant and both household members at their next request", async () => {
    const { manager, homeId } = await setUp("House 1");
    const tenant = await moveIn(manager, homeId, { kind: "tenant" }, "Tenant");
    const under = { kind: "household", underId: tenant.id };
    const everyone = [
      tenant,
      await moveIn(manager, homeId, under, "First"),
      await moveIn(manager, homeId, under, "Second"),
    ];
    for (const who of everyone) {
      expect((await call("GET", "/estate", who)).body.estate).toMatchObject({ roles: [] });
    }
    const ended = await change(manager, homeId, `occupancies/${tenant.id}/end`, { lastDay: null });
    const { current, past } = ended.body.home as Home;
    expect(current).toEqual([]);
    expect(past.map((p) => p.fullName).sort()).toEqual(["First", "Second", "Tenant"]);
    for (const person of past) {
      expect(person).toMatchObject({ lastDay: today(), startsAt: expect.any(String) });
      expect(person.endsAt).toBe(past[0]?.endsAt);
    }
    for (const who of everyone) {
      const refused = await call("GET", "/estate", who);
      expect([refused.status, refused.body.error.code]).toEqual([404, "no_estate_access"]);
      expect((await call("GET", "/me/estates", who)).body).toEqual({
        estates: [],
        companies: [],
      });
    }
    expect(await history(manager, "occupancy.ended")).toMatchObject([
      {
        personName: "Tenant",
        homeLabel: "House 1",
        details: { kind: "tenant", lastDay: today(), household: 2, now: true },
      },
    ]);
  });

  test("a last day can be set, moved and cancelled, and each repeat is refused", async () => {
    const { manager, homeId } = await setUp("House 1");
    const tenant = await moveIn(manager, homeId, { kind: "tenant" });
    const member = await moveIn(manager, homeId, { kind: "household", underId: tenant.id });
    const path = `/estate/homes/${homeId}/occupancies/${tenant.id}`;
    const twice = async (action: string, body: object) => {
      const { version } = await readHome(manager, homeId);
      const send = () =>
        call("POST", `${path}/${action}`, { ...manager, body: { version, ...body } });
      const results = await Promise.all([send(), send()]);
      expect(codes(results)).toEqual([200, "changed"]);
      return results.find((r) => r.status === 200)?.body.home as Home;
    };
    const yesterday = { lastDay: dayFromNow(-1) };
    const late = await change(manager, homeId, `occupancies/${tenant.id}/end`, yesterday);
    expect(late.body.error.code).toBe("date_passed");

    const set = await twice("end", { lastDay: today() });
    expect(set.current.map((p) => [p.lastDay, p.endsWithMain])).toEqual([
      [today(), false],
      [today(), true],
    ]);
    expect([await opens(tenant), await opens(member)]).toEqual([200, 200]);
    const memberCancel = await change(manager, homeId, `occupancies/${member.id}/cancel-end`);
    expect(memberCancel.body.error.code).toBe("ends_with_main");
    const moved = await twice("end", { lastDay: dayFromNow(9) });
    expect(moved.current[1]?.lastDay).toBe(dayFromNow(9));
    const cancelled = await twice("cancel-end", {});
    expect(cancelled.current.map((p) => p.endsAt)).toEqual([null, null]);
    // Nothing is left to cancel.
    expect((await change(manager, homeId, `occupancies/${tenant.id}/cancel-end`)).status).toBe(409);
    expect(await history(manager, "occupancy.ended")).toHaveLength(2);
    expect(await history(manager, "occupancy.end_cancelled")).toHaveLength(1);

    await twice("end", { lastDay: null });
    // Only the one that stopped access at once says so. The others lasted to the end of a day.
    const entries = await history(manager, "occupancy.ended");
    expect(entries.map(({ details }: { details: object }) => "now" in details)).toEqual([
      true,
      false,
      false,
    ]);
    for (const [action, body] of [
      ["end", { lastDay: null }],
      ["cancel-end", {}],
      ["lives-here", { livesHere: true }],
    ] as const) {
      const again = await change(manager, homeId, `occupancies/${tenant.id}/${action}`, body);
      expect(again.body.error.code).toBe("changed");
    }
    const late2 = await change(manager, homeId, "occupancies", {
      kind: "household",
      underId: tenant.id,
      person: { fullName: "Late", phone: testPhone() },
    });
    expect(late2.body.error.code).toBe("changed");
  });

  test("a household member's own date after the tenant's changes nothing", async () => {
    const { manager, homeId } = await setUp("House 1");
    const tenant = await moveIn(manager, homeId, { kind: "tenant" });
    const member = await moveIn(manager, homeId, { kind: "household", underId: tenant.id });
    const at = (id: string, action: string) => `occupancies/${id}/${action}`;
    await change(manager, homeId, at(tenant.id, "end"), { lastDay: dayFromNow(2) });
    const ended = await change(manager, homeId, at(member.id, "end"), { lastDay: dayFromNow(9) });
    expect(ended.body.home.current[1]).toMatchObject({
      lastDay: dayFromNow(2),
      endsWithMain: true,
    });
    const [latest] = await history(manager, "occupancy.ended");
    expect(latest.details.lastDay).toBe(dayFromNow(2));
    const cancelled = await change(manager, homeId, at(member.id, "cancel-end"));
    expect(cancelled.body.error.code).toBe("ends_with_main");
    expect(await history(manager, "occupancy.end_cancelled")).toEqual([]);
  });

  test("a date that makes no sense is refused clearly", async () => {
    const { manager, homeId } = await setUp("House 1");
    const tenant = await moveIn(manager, homeId, { kind: "tenant" });
    for (const lastDay of ["0000-01-01", "1999-12-31", "2200-01-01", "2027-02-30", ""]) {
      const result = await change(manager, homeId, `occupancies/${tenant.id}/end`, { lastDay });
      expect([result.status, result.body.error.code], lastDay).toEqual([400, "invalid_input"]);
    }
  });

  test("only the manager and the owner contact get residents' phone numbers", async () => {
    const { contact, manager, homeId } = await setUp("House 1");
    const committee = await addPerson(contact, "committee");
    const gone = await moveIn(manager, homeId, { kind: "tenant" });
    await change(manager, homeId, `occupancies/${gone.id}/end`, { lastDay: null });
    const tenant = await moveIn(manager, homeId, { kind: "tenant" });
    for (const [who, phones] of [
      [manager, [tenant.phone, gone.phone]],
      [contact, [tenant.phone, gone.phone]],
      [committee, [null, null]],
    ] as const) {
      const { current, past } = await readHome(who, homeId);
      expect([...current, ...past].map((p) => p.phone)).toEqual(phones);
    }
  });

  test("moving out while household is added never leaves the household behind", async () => {
    const { manager, homes } = await setUp("1", "2", "3", "4", "5", "6");
    for (const { id } of homes) {
      const tenant = await moveIn(manager, id, { kind: "tenant" });
      const { version } = await readHome(manager, id);
      const path = `/estate/homes/${id}/occupancies`;
      const person = { fullName: "Member", phone: testPhone() };
      const results = await Promise.all([
        call("POST", `${path}/${tenant.id}/end`, { ...manager, body: { version, lastDay: null } }),
        call("POST", path, {
          ...manager,
          body: { version, kind: "household", underId: tenant.id, person },
        }),
      ]);
      expect(codes(results)).toContain("changed");
      const { current } = await readHome(manager, id);
      expect(current.length === 0 || current.length === 2).toBe(true);
    }
  });

  test("someone who leaves one of two homes keeps the other", async () => {
    const { manager, homes } = await setUp("House 1", "House 2");
    const [first, second] = homes.map(({ id }) => id) as [string, string];
    const tenant = await moveIn(manager, first, { kind: "tenant" });
    const person = { personId: tenant.personId };
    await change(manager, second, "occupancies", { kind: "owner", livesHere: false, person });
    await change(manager, first, `occupancies/${tenant.id}/end`, { lastDay: null });
    expect(await opens(tenant)).toBe(200);
    const [link] = (await readHome(manager, second)).current;
    await change(manager, second, `occupancies/${link?.id}/end`, { lastDay: null });
    expect(await opens(tenant)).toBe(404);
  });

  test("changing whether an owner lives there starts a new link", async () => {
    const { manager, homeId } = await setUp("House 1");
    const owner = await moveIn(manager, homeId, { kind: "owner", livesHere: true });
    const member = await moveIn(manager, homeId, { kind: "household", underId: owner.id });
    const livesHere = (id: string, value: boolean) =>
      change(manager, homeId, `occupancies/${id}/lives-here`, { livesHere: value });
    expect((await livesHere(owner.id, true)).body.error.code).toBe("changed");
    await change(manager, homeId, `occupancies/${owner.id}/end`, { lastDay: dayFromNow(2) });
    expect((await livesHere(owner.id, false)).body.error.code).toBe("move_out_pending");
    await change(manager, homeId, `occupancies/${owner.id}/cancel-end`);

    const { current, past } = (await livesHere(owner.id, false)).body.home as Home;
    expect(current).toMatchObject([{ personId: owner.personId, livesHere: false }]);
    expect(past.map((p) => p.id).sort()).toEqual([owner.id, member.id].sort());
    expect([await opens(owner), await opens(member)]).toEqual([200, 404]);
    expect(await history(manager, "occupancy.lives_here_changed")).toMatchObject([
      { personName: "Resident", details: { livesHere: false, household: 1 } },
    ]);
    const tenant = await moveIn(manager, homeId, { kind: "tenant" });
    expect((await livesHere(tenant.id, false)).body.error.code).toBe("invalid_input");
  });

  test("a saved number under another name is confirmed first, and nothing is saved", async () => {
    const { manager, homeId } = await setUp("House 1");
    const add = (person: object) =>
      change(manager, homeId, "occupancies", { kind: "tenant", person });
    const asked = await add({ fullName: "Typing Mistake", phone: manager.phone });
    expect(asked.body.error).toMatchObject({
      code: "person_exists",
      details: { personId: manager.personId, fullName: "A manager" },
    });
    expect((await readHome(manager, homeId)).version).toBe(1);
    // Ids are accepted in capitals too.
    expect((await add({ personId: manager.personId.toUpperCase() })).status).toBe(201);
  });

  test("a number known in another estate gives nothing away", async () => {
    const [one, two] = [await setUp("House 1"), await setUp("House 1")];
    const resident = await moveIn(one.manager, one.homeId, { kind: "tenant" }, "Ada Obi");
    const added = await change(two.manager, two.homeId, "occupancies", {
      kind: "tenant",
      person: { fullName: "Mrs Obi", phone: resident.phone },
    });
    expect(added.status).toBe(201);
    expect(added.body.home.current).toMatchObject([{ fullName: "Mrs Obi" }]);
    expect(JSON.stringify(added.body)).not.toContain("Ada Obi");
  });
});

describe("who can do what", () => {
  test("every endpoint checks the role", async () => {
    const { contact, manager, homeId } = await setUp("House 1");
    const committee = await addPerson(contact, "committee");
    const staff = await addPerson(manager, "staff");
    const guard = await addPerson(manager, "guard");
    const resident = await moveIn(manager, homeId, { kind: "tenant" });
    const people = { contact, manager, committee, staff, guard, resident };
    const person = { fullName: "X", phone: testPhone() };
    const nobody = crypto.randomUUID();
    const version = 999;
    const home = `/estate/homes/${nobody}`;
    const link = `${home}/occupancies/${nobody}`;
    // Ids that don't exist: allowed people get "not found", everyone else is refused first.
    const routes: [allowed: string, method: string, path: string, body?: object][] = [
      ["contact manager committee staff guard resident", "GET", "/estate"],
      ["manager", "PATCH", "/estate", { name: "New name" }],
      ["contact manager committee", "GET", "/estate/homes"],
      ["manager", "POST", "/estate/homes", { labels: ["House 2"] }],
      ["contact manager committee", "GET", home],
      ["manager", "PATCH", home, { version, label: "X" }],
      ["manager", "POST", `${home}/archive`, { version }],
      ["manager", "POST", `${home}/occupancies`, { version, kind: "tenant", person }],
      ["manager", "POST", `${link}/end`, { version, lastDay: null }],
      ["manager", "POST", `${link}/cancel-end`, { version }],
      ["manager", "POST", `${link}/lives-here`, { version, livesHere: true }],
      ["contact manager committee", "GET", "/estate/people"],
      [
        "contact manager",
        "PATCH",
        `/estate/people/${nobody}`,
        { fullName: "X", previousName: "Y" },
      ],
      ["contact", "POST", "/estate/roles", { role: "manager", person: { personId: nobody } }],
      ["contact", "POST", "/estate/roles", { role: "committee", person: { personId: nobody } }],
      ["manager", "POST", "/estate/roles", { role: "staff", person: { personId: nobody } }],
      ["manager", "POST", "/estate/roles", { role: "guard", person: { personId: nobody } }],
      ["", "POST", "/estate/roles", { role: "principal", person: { personId: nobody } }],
      ["contact manager", "DELETE", `/estate/roles/${nobody}`],
      ["contact manager", "DELETE", `/estate/people/${nobody}/roles`],
      ["contact manager committee", "GET", "/estate/audit"],
    ];
    const outsider = { ...(await newEstate()), estateId: manager.estateId };
    for (const [allowed, method, path, body] of routes) {
      const passed: string[] = [];
      for (const [name, { token, estateId }] of Object.entries(people)) {
        const result = await call(method, path, { token, estateId, body });
        if (result.status === 403) expect(result.body.error.code).toBe("not_allowed");
        else {
          passed.push(name);
          expect([200, 201, 404], `${method} ${path}`).toContain(result.status);
          if (result.status === 404) expect(result.body.error.code).toBe("not_found");
        }
      }
      expect(passed.join(" "), `${method} ${path} ${JSON.stringify(body)}`).toBe(allowed);
      const refused = await call(method, path, { ...outsider, body });
      expect([refused.status, refused.body.error.code]).toEqual([404, "no_estate_access"]);
      expect((await call(method, path, { estateId: manager.estateId, body })).status).toBe(401);
    }
  });

  test("an unknown estate and someone else's look the same", async () => {
    const [mine, theirs] = [await newEstate(), await newEstate()];
    const answers = await Promise.all(
      [theirs.estateId, crypto.randomUUID(), "nonsense"].map(
        async (estateId) => (await call("GET", "/estate", { token: mine.token, estateId })).body,
      ),
    );
    const plain = answers.map(({ error: { requestId: _, ...error } }) => error);
    expect(plain[0].code).toBe("no_estate_access");
    expect(plain[1]).toEqual(plain[0]);
    expect(plain[2]).toEqual(plain[0]);
  });

  test("homes and people from another estate are not found", async () => {
    const [mine, theirs] = [await setUp("House 1"), await setUp("House 1")];
    const resident = await moveIn(theirs.manager, theirs.homeId, { kind: "tenant" });
    const version = 1;
    const person = { personId: resident.personId };
    const at = (home: string, id = resident.id) => `/estate/homes/${home}/occupancies/${id}`;
    const tries: [method: string, path: string, body?: object][] = [
      ["GET", `/estate/homes/${theirs.homeId}`],
      ["PATCH", `/estate/homes/${theirs.homeId}`, { version: 2, label: "Taken" }],
      ["POST", `/estate/homes/${theirs.homeId}/archive`, { version: 2 }],
      ["POST", `/estate/homes/${mine.homeId}/occupancies`, { version, kind: "tenant", person }],
      ["POST", `${at(theirs.homeId)}/end`, { version: 2, lastDay: null }],
      ["POST", `${at(mine.homeId)}/end`, { version, lastDay: null }],
      [
        "PATCH",
        `/estate/people/${resident.personId}`,
        { fullName: "X", previousName: resident.fullName },
      ],
    ];
    for (const [method, path, body] of tries) {
      const result = await call(method, path, { ...mine.manager, body });
      expect([result.status, result.body.error.code], path).toEqual([404, "not_found"]);
    }
    expect((await readHome(theirs.manager, theirs.homeId)).current).toHaveLength(1);
  });
});

test("history keeps ids, never names, home names or phone numbers", async () => {
  const { contact, manager, homeId } = await setUp("Secret Villa");
  const tenant = await moveIn(manager, homeId, { kind: "tenant" }, "Secret Person");
  await change(manager, homeId, `occupancies/${tenant.id}/end`, { lastDay: dayFromNow(1) });
  await change(manager, homeId, `occupancies/${tenant.id}/cancel-end`);
  await call("PATCH", `/estate/people/${tenant.personId}`, {
    ...manager,
    body: { previousName: "Secret Person", fullName: "Secret Other" },
  });
  await change(manager, homeId, `occupancies/${tenant.id}/end`, { lastDay: null });
  await change(manager, homeId, "archive");

  const shown = await history(contact);
  expect(shown.map((entry: { action: string }) => entry.action)).toEqual([
    "home.archived",
    "occupancy.ended",
    "person.renamed",
    "occupancy.end_cancelled",
    "occupancy.ended",
    "occupancy.added",
    "homes.added",
    "role.given",
    "role.given",
    "estate.created",
  ]);
  const client = new pg.Client({ connectionString: testUrls("api").app });
  await client.connect();
  try {
    await client.query("select set_config('app.estate_id', $1, false)", [manager.estateId]);
    const { rows } = await client.query("select to_jsonb(audit_log) as row from audit_log");
    expect(rows).toHaveLength(shown.length);
    const stored = JSON.stringify(rows);
    for (const value of ["Secret", "A manager", "Owner Contact", manager.phone, tenant.phone]) {
      expect(stored).not.toContain(value);
    }
  } finally {
    await client.end();
  }
});
