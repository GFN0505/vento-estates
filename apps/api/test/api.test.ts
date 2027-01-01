import { loadApiEnv } from "@vento-estates/config";
import { testPhone, testUrls } from "@vento-estates/db/testing";
import type { EstateRole } from "@vento-estates/domain";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { addPerson, app, askForCode, call, newEstate, origin, sent, signIn } from "./helpers.ts";

describe("sign-in", () => {
  test("unknown numbers get the same answer and no message", async () => {
    const { phone } = await newEstate();
    const unknown = testPhone();
    const known = await call("POST", "/auth/code", { body: { phone } });
    const other = await call("POST", "/auth/code", { body: { phone: unknown } });
    expect(other.status).toBe(known.status);
    expect(Object.keys(other.body)).toEqual(Object.keys(known.body));
    expect(other.body.message).toBe(known.body.message);
    expect(sent.has(unknown)).toBe(false);
  });

  test("a code works once, even when used twice at the same moment", async () => {
    const { phone } = await newEstate();
    const body = await askForCode(phone);
    const results = await Promise.all([1, 2, 3].map(() => call("POST", "/auth/verify", { body })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 401, 401]);
  });

  test("five wrong guesses use up the code, even all at once", async () => {
    const { phone } = await newEstate();
    const right = await askForCode(phone);
    const wrong = { ...right, code: right.code === "000000" ? "000001" : "000000" };
    await Promise.all([1, 2, 3, 4, 5].map(() => call("POST", "/auth/verify", { body: wrong })));
    expect((await call("POST", "/auth/verify", { body: right })).status).toBe(401);
  });

  test("a stranger can't use up someone else's code or chances", async () => {
    const { phone } = await newEstate();
    const mine = await askForCode(phone);
    const headers = { "x-test-address": "198.51.100.7" };
    for (let i = 0; i < 6; i++) await call("POST", "/auth/code", { body: { phone }, headers });
    const guess = { ...mine, requestId: crypto.randomUUID(), code: "123456" };
    for (let i = 0; i < 6; i++) await call("POST", "/auth/verify", { body: guess, headers });
    expect((await call("POST", "/auth/verify", { body: mine })).status).toBe(200);
    await askForCode(phone);
  });

  test("one patient stranger can't use up a phone number's codes for the day", async () => {
    const { phone } = await newEstate();
    const headers = { "x-test-address": "198.51.100.8" };
    const owner = new pg.Client({ connectionString: testUrls("api").owner });
    await owner.connect();
    const statuses: number[] = [];
    try {
      for (let i = 0; i < 8; i++) {
        statuses.push((await call("POST", "/auth/code", { body: { phone }, headers })).status);
        // As if the stranger waited two hours each time. Eight tries still fit in a day.
        await owner.query("update login_codes set created_at = created_at - interval '2 hours'");
      }
    } finally {
      await owner.end();
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429, 429, 429]);
    await askForCode(phone);
  });

  test("a code works only for the phone number it was sent to", async () => {
    const [first, second] = [await newEstate(), await newEstate()];
    const body = { ...(await askForCode(first.phone)), phone: second.phone };
    expect((await call("POST", "/auth/verify", { body })).status).toBe(401);
  });

  test("only one of many simultaneous requests from one place sends a code", async () => {
    const phone = testPhone();
    const headers = { "x-test-address": "192.0.2.9" };
    const results = await Promise.all(
      [1, 2, 3, 4].map(() => call("POST", "/auth/code", { body: { phone }, headers })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 429, 429, 429]);
  });

  test("one phone number gets a limited number of codes a day, from anywhere", async () => {
    const phone = testPhone();
    const statuses: number[] = [];
    for (let i = 0; i < 16; i++) {
      statuses.push((await call("POST", "/auth/code", { body: { phone } })).status);
    }
    expect(statuses).toEqual([...Array(15).fill(200), 429]);
  });

  test("one address can't ask for codes, or guess them, without limit", async () => {
    const headers = { "x-test-address": "192.0.2.1" };
    const code = () => call("POST", "/auth/code", { body: { phone: testPhone() }, headers });
    const guess = () =>
      call("POST", "/auth/verify", {
        body: {
          requestId: crypto.randomUUID(),
          phone: testPhone(),
          code: "123456",
          client: "mobile",
        },
        headers,
      });
    for (const [go, allowed] of [
      [code, 200],
      [guess, 401],
    ] as const) {
      const statuses = (await Promise.all(Array.from({ length: 65 }, go))).map((r) => r.status);
      expect(statuses.filter((status) => status === allowed)).toHaveLength(60);
      expect(statuses.filter((status) => status === 429)).toHaveLength(5);
    }
  });

  test("other websites can't use a visitor's browser to ask for codes", async () => {
    const phone = testPhone();
    const evil = await call("POST", "/auth/code", {
      body: { phone },
      headers: { origin: "https://evil.example" },
    });
    expect(evil.status).toBe(403);
    const plain = await app.request("/auth/code", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ phone }),
    });
    expect(plain.status).toBe(400);
  });

  test("signing out everywhere ends every session, and only that person's", async () => {
    const [mine, other] = [await newEstate(), await newEstate()];
    const second = await signIn(mine.phone);
    const path = "/auth/sign-out-everywhere";
    expect((await call("POST", path, { token: second })).status).toBe(204);
    for (const [token, status] of [
      [mine.token, 401],
      [second, 401],
      [other.token, 200],
    ] as const) {
      expect((await call("GET", "/me/estates", { token })).status).toBe(status);
    }
  });

  test("signing out ends the session at once", async () => {
    const { token } = await newEstate();
    expect((await call("GET", "/me/estates", { token })).status).toBe(200);
    expect((await call("POST", "/auth/sign-out", { token })).status).toBe(204);
    expect((await call("GET", "/me/estates", { token })).status).toBe(401);
  });

  test("web sign-in uses a protected cookie and checks the page's address", async () => {
    const { phone, estateId } = await newEstate();
    const body = await askForCode(phone, "web");
    expect((await call("POST", "/auth/verify", { body })).status).toBe(403);
    const verified = await call("POST", "/auth/verify", { body, headers: { origin } });
    expect(verified.body).toEqual({ token: null });
    const setCookie = verified.headers.get("set-cookie") ?? "";
    for (const part of ["__Host-vento_session=", "HttpOnly", "Secure", "SameSite=Lax"]) {
      expect(setCookie).toContain(part);
    }
    const cookie = setCookie.split(";")[0] ?? "";
    expect((await call("GET", "/estate", { estateId, headers: { cookie } })).status).toBe(200);
    const evil = { cookie, origin: "https://evil.example" };
    expect((await call("POST", "/auth/sign-out", { headers: evil })).status).toBe(403);
    expect((await call("POST", "/auth/sign-out", { headers: { cookie, origin } })).status).toBe(
      204,
    );
  });
});

describe("keeping estates apart", () => {
  const routes: [method: string, path: string, body?: unknown][] = [
    ["GET", "/estate"],
    ["PATCH", "/estate", { name: "Taken over" }],
    ["GET", "/estate/people"],
    [
      "POST",
      "/estate/roles",
      { role: "committee", person: { fullName: "X", phone: "08035550000" } },
    ],
    ["GET", "/estate/audit"],
  ];

  test.each(routes)("%s %s needs sign-in and a link to that estate", async (method, path, body) => {
    const [mine, theirs] = [await newEstate(), await newEstate()];
    const { estateId } = theirs;
    expect((await call(method, path, { body, estateId })).status).toBe(401);
    const { token } = mine;
    expect((await call(method, path, { body, estateId, token })).status).toBe(404);
    expect((await call(method, path, { body, token })).status).toBe(404);
    expect((await call(method, path, { body, token, estateId: "' or 1=1" })).status).toBe(404);
  });

  test("ids from another estate are not found", async () => {
    const [mine, theirs] = [await newEstate(), await newEstate()];
    const other = await addPerson(theirs, "manager");
    const give = await call("POST", "/estate/roles", {
      ...mine,
      body: { role: "committee", person: { personId: other.personId } },
    });
    expect(give.status).toBe(404);
    expect((await call("DELETE", `/estate/roles/${other.roleId}`, mine)).status).toBe(404);
    expect((await call("GET", "/estate", other)).status).toBe(200);
  });

  test("one person can belong to two estates and sees each alone", async () => {
    const [first, second] = [await newEstate(), await newEstate()];
    const shared = await addPerson(first, "manager");
    const added = await call("POST", "/estate/roles", {
      ...second,
      body: { role: "committee", person: { fullName: "Other name", phone: shared.phone } },
    });
    expect(added.status).toBe(201);
    const { body } = await call("GET", "/me/estates", { token: shared.token });
    const byId = Object.fromEntries(
      body.estates.map((e: { id: string; roles: string[] }) => [e.id, e.roles]),
    );
    expect(byId).toEqual({ [first.estateId]: ["manager"], [second.estateId]: ["committee"] });
    const people = await call("GET", "/estate/people", second);
    expect(people.body.people.map((p: { fullName: string }) => p.fullName).sort()).toEqual([
      "Other name",
      "Owner Contact",
    ]);
  });
});

describe("roles", () => {
  test("each role can do only what it should", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const committee = await addPerson(principal, "committee");
    const guard = await addPerson(manager, "guard");
    const status = async (who: { token: string; estateId: string }) => [
      (await call("GET", "/estate", who)).status,
      (await call("PATCH", "/estate", { ...who, body: { name: "New name" } })).status,
      (await call("GET", "/estate/people", who)).status,
      (await call("GET", "/estate/audit", who)).status,
    ];
    expect(await status(principal)).toEqual([200, 403, 200, 200]);
    expect(await status(manager)).toEqual([200, 200, 200, 200]);
    expect(await status(committee)).toEqual([200, 403, 200, 200]);
    expect(await status(guard)).toEqual([200, 403, 403, 403]);
  });

  test("nobody can raise their own access", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const guard = await addPerson(manager, "guard");
    const tries: [typeof manager, EstateRole][] = [
      [manager, "committee"],
      [manager, "principal"],
      [guard, "manager"],
    ];
    for (const [who, role] of tries) {
      const body = { role, person: { personId: who.personId } };
      expect((await call("POST", "/estate/roles", { ...who, body })).status).toBe(403);
    }
  });

  test("nobody can give themselves a spare role to keep after being replaced", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    for (const person of [
      { personId: manager.personId },
      // The same id in capitals is still the same person.
      { personId: manager.personId.toUpperCase() },
      { fullName: "A manager", phone: manager.phone },
      // Refused before the name is compared.
      { fullName: "Someone else", phone: manager.phone },
    ]) {
      const body = { role: "guard", person };
      const given = await call("POST", "/estate/roles", { ...manager, body });
      expect([given.status, given.body.error.code]).toEqual([403, "not_allowed"]);
    }
  });

  test("the owner contact can also be the manager, but nothing else", async () => {
    for (const change of [(id: string) => id, (id: string) => id.toUpperCase()]) {
      const contact = await newEstate();
      const { people } = (await call("GET", "/estate/people", contact)).body;
      const person = { personId: change(people[0].id) };
      const give = (role: EstateRole, who: object = person) =>
        call("POST", "/estate/roles", { ...contact, body: { role, person: who } });
      expect((await give("committee")).status).toBe(403);
      const given = await give("manager", { fullName: "Owner Contact", phone: contact.phone });
      expect(given.status).toBe(201);
      expect((await call("GET", "/estate", contact)).body.estate.roles).toEqual([
        "principal",
        "manager",
      ]);
      // Being manager now lets them add guards, but still not themselves.
      for (const role of ["staff", "guard", "committee"] as const) {
        expect((await give(role)).status).toBe(403);
      }
      expect((await give("manager")).body.error.code).toBe("already_has_role");
      const path = `/estate/roles/${given.body.roleId}`;
      expect((await call("DELETE", path, contact)).status).toBe(204);
      expect((await call("GET", "/estate", contact)).body.estate.roles).toEqual(["principal"]);
    }
  });

  test("the owner contact can end every role someone holds, in one go", async () => {
    const principal = await newEstate();
    const [first, second] = [
      await addPerson(principal, "manager"),
      await addPerson(principal, "manager"),
    ];
    const path = `/estate/people/${second.personId}/roles`;
    const spare = { role: "guard", person: { personId: second.personId } };
    expect((await call("POST", "/estate/roles", { ...first, body: spare })).status).toBe(201);
    expect((await call("DELETE", path, first)).status).toBe(403);
    expect((await call("GET", "/estate", second)).status).toBe(200);
    expect((await call("DELETE", path, principal)).status).toBe(204);
    expect((await call("GET", "/estate", second)).status).toBe(404);
    const people = (await call("GET", "/estate/people", principal)).body.people;
    const own = people.find((p: { phone: string }) => p.phone === principal.phone);
    expect((await call("DELETE", `/estate/people/${own.id}/roles`, principal)).status).toBe(403);
  });

  test("the audit log pages without gaps, repeats or an empty last page", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    // Three entries exist so far. Fill exactly two pages.
    for (let i = 0; i < 97; i++) {
      await call("PATCH", "/estate", { ...manager, body: { name: `Name ${i}` } });
    }
    const first = (await call("GET", "/estate/audit", principal)).body;
    const second = (await call("GET", `/estate/audit?before=${first.next}`, principal)).body;
    expect([first.entries.length, second.entries.length, second.next]).toEqual([50, 50, null]);
    const ids = [...first.entries, ...second.entries].map((entry: { id: string }) => entry.id);
    expect(new Set(ids).size).toBe(100);
  });

  test("replacing a manager ends their access at once and keeps the history", async () => {
    const principal = await newEstate();
    const old = await addPerson(principal, "manager");
    await call("PATCH", "/estate", { ...old, body: { name: "Renamed by old manager" } });
    expect((await call("DELETE", `/estate/roles/${old.roleId}`, principal)).status).toBe(204);
    expect((await call("GET", "/estate", old)).status).toBe(404);
    expect((await call("GET", "/me/estates", old)).body.estates).toEqual([]);

    const next = await addPerson(principal, "manager");
    const { body } = await call("GET", "/estate/audit", next);
    expect(body.entries.map((e: { action: string }) => e.action)).toEqual([
      "role.given",
      "role.ended",
      "estate.renamed",
      "role.given",
      "role.given",
      "estate.created",
    ]);
  });

  test("history shows today's names for who did it and who it was about", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const path = `/estate/people/${manager.personId}`;
    const names = { previousName: "A manager", fullName: "Corrected" };
    expect((await call("PATCH", path, { ...principal, body: names })).body).toEqual({
      person: { id: manager.personId, fullName: "Corrected" },
    });
    const { entries } = (await call("GET", "/estate/audit", principal)).body;
    expect(entries[0]).toMatchObject({
      action: "person.renamed",
      actorName: "Owner Contact",
      personName: "Corrected",
      homeLabel: null,
      details: {},
    });
    expect(entries[1]).toMatchObject({ personName: "Corrected", details: { role: "manager" } });
    expect(entries.at(-1)).toMatchObject({ action: "estate.created", actorName: null });
  });

  test("nobody can use a name change to blame someone else", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const other = await addPerson(contact, "manager");
    const committee = await addPerson(contact, "committee");
    const guard = await addPerson(manager, "guard");
    const former = await addPerson(contact, "committee");
    await call("DELETE", `/estate/roles/${former.roleId}`, contact);
    const keep = { role: "guard", person: { personId: former.personId } };
    await call("POST", "/estate/roles", { ...manager, body: keep });
    const { people } = (await call("GET", "/estate/people", contact)).body;
    const contactId = people.find((p: { phone: string }) => p.phone === contact.phone).id;
    const rename = async (by: { estateId: string; token: string }, id: string, was: string) => {
      const body = { previousName: was, fullName: "Someone Else" };
      return (await call("PATCH", `/estate/people/${id}`, { ...by, body })).status;
    };
    expect(await rename(manager, manager.personId, "A manager")).toBe(403);
    expect(await rename(manager, manager.personId.toUpperCase(), "A manager")).toBe(403);
    expect(await rename(manager, other.personId, "A manager")).toBe(403);
    expect(await rename(manager, committee.personId, "A committee")).toBe(403);
    expect(await rename(manager, contactId, "Owner Contact")).toBe(403);
    // Ending the role doesn't open the door.
    expect(await rename(manager, former.personId, "A committee")).toBe(403);
    expect(await rename(contact, contactId, "Owner Contact")).toBe(403);
    expect(await rename(manager, guard.personId, "A guard")).toBe(200);
    expect(await rename(contact, former.personId, "A committee")).toBe(200);
    expect(await rename(contact, other.personId, "A manager")).toBe(200);
  });

  test("a manager can't rename someone who is being made a manager at that moment", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const guard = await addPerson(manager, "guard");
    const other = new pg.Client({ connectionString: testUrls("api").app });
    await other.connect();
    try {
      await other.query("begin");
      await other.query("select set_config('app.estate_id', $1, true)", [contact.estateId]);
      await other.query(
        "insert into estate_roles (estate_id, person_id, role) values ($1, $2, 'manager')",
        [contact.estateId, guard.personId],
      );
      let done = false;
      const body = { previousName: "A guard", fullName: "Someone Else" };
      const path = `/estate/people/${guard.personId}`;
      const rename = call("PATCH", path, { ...manager, body }).finally(() => {
        done = true;
      });
      // Save the new role only once the rename is waiting for it, or has wrongly gone ahead.
      await expect
        .poll(async () => {
          const { rows } = await other.query(
            "select 1 from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))",
          );
          return done || rows.length > 0;
        })
        .toBe(true);
      await other.query("commit");
      expect((await rename).status).toBe(403);
    } finally {
      await other.end();
    }
  });

  test("history says who acted by an id that a name change can't alter", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    await call("PATCH", "/estate", { ...manager, body: { name: "New name" } });
    const { entries } = (await call("GET", "/estate/audit", contact)).body;
    expect(entries[0]).toMatchObject({ action: "estate.renamed", actorId: manager.personId });
    expect(entries.at(-1)).toMatchObject({ action: "estate.created", actorId: null });
  });

  test("renaming the estate is recorded once, and not when nothing changes", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const rename = (name: string) => call("PATCH", "/estate", { ...manager, body: { name } });
    const results = [...(await Promise.all([rename("New"), rename("New")])), await rename("New")];
    expect(results.map((r) => [r.status, r.body.estate.name])).toEqual(Array(3).fill([200, "New"]));
    const { entries } = (await call("GET", "/estate/audit", contact)).body;
    const renames = entries.filter((e: { action: string }) => e.action === "estate.renamed");
    expect(renames).toHaveLength(1);
  });

  test("correcting a name that has changed since is refused, and repeats add nothing", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const path = `/estate/people/${manager.personId}`;
    const rename = (previousName: string, fullName: string) =>
      call("PATCH", path, { ...principal, body: { previousName, fullName } });
    const twice = await Promise.all([rename("A manager", "Ada"), rename("A manager", "Ada")]);
    expect(twice.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await rename("A manager", "Bola")).body.error.code).toBe("changed");
    const { entries } = (await call("GET", "/estate/audit", principal)).body;
    const renames = entries.filter((e: { action: string }) => e.action === "person.renamed");
    expect(renames).toHaveLength(1);
  });

  test("ending a role twice says it has changed, and is recorded once", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const paths = [`/estate/roles/${manager.roleId}`, `/estate/people/${manager.personId}/roles`];
    for (const path of paths) {
      const extra = path === paths[1] ? await addPerson(principal, "manager") : null;
      const target = extra ? `/estate/people/${extra.personId}/roles` : path;
      const results = await Promise.all([1, 2].map(() => call("DELETE", target, principal)));
      expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
      expect((await call("DELETE", target, principal)).body.error.code).toBe("changed");
    }
    const { entries } = (await call("GET", "/estate/audit", principal)).body;
    expect(entries.filter((e: { action: string }) => e.action === "role.ended")).toHaveLength(2);
  });

  test("the same role can't be given twice, even at once", async () => {
    const principal = await newEstate();
    const person = { fullName: "Ada Obi", phone: testPhone() };
    const give = (who: object) =>
      call("POST", "/estate/roles", { ...principal, body: { role: "manager", person: who } });
    const results = await Promise.all([1, 2, 3].map(() => give(person)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect((await give(person)).body.error.code).toBe("already_has_role");
  });

  test("a saved number under another name must be confirmed", async () => {
    const principal = await newEstate();
    const manager = await addPerson(principal, "manager");
    const give = (person: object) =>
      call("POST", "/estate/roles", { ...principal, body: { role: "committee", person } });
    const asked = await give({ fullName: "Typing Mistake", phone: manager.phone });
    expect(asked.status).toBe(409);
    expect(asked.body.error).toMatchObject({
      code: "person_exists",
      details: { personId: manager.personId, fullName: "A manager" },
    });
    expect((await give({ personId: manager.personId })).status).toBe(201);
    // Capitals and spaces don't make it another name.
    const guard = { role: "guard", person: { fullName: " a  MANAGER", phone: manager.phone } };
    const other = await addPerson(principal, "manager");
    expect((await call("POST", "/estate/roles", { ...other, body: guard })).status).toBe(201);
  });
});

describe("bad input and settings", () => {
  test("errors are clear and carry a reference", async () => {
    const result = await call("POST", "/auth/code", { body: { phone: "123" } });
    expect(result.status).toBe(400);
    expect(result.body.error.message).toBe("Enter a valid phone number.");
    expect(result.body.error.requestId).toBe(result.headers.get("x-request-id"));
    expect((await call("POST", "/auth/code", {})).status).toBe(400);
  });

  test("hidden control characters in a name are refused", async () => {
    const principal = await newEstate();
    const person = { fullName: "a\u0000b", phone: testPhone() };
    const body = { role: "manager", person };
    expect((await call("POST", "/estate/roles", { ...principal, body })).status).toBe(400);
  });

  test("broken names are refused, invisible characters dropped, and real names kept", async () => {
    const principal = await newEstate();
    const add = (fullName: string) =>
      call("POST", "/estate/roles", {
        ...principal,
        body: { role: "committee", person: { fullName, phone: testPhone() } },
      });
    for (const fullName of ["Ada\ud800", "\u3164", "Ada\u0600"]) {
      const { status, body } = await add(fullName);
      expect([status, body.error.code], JSON.stringify(fullName)).toEqual([400, "invalid_input"]);
    }
    for (const fullName of ["Ada\u200b Obi", "\u202eAda Obi", "Ada\u00ad  Obi"]) {
      expect((await add(fullName)).status).toBe(201);
    }
    const { people } = (await call("GET", "/estate/people", principal)).body;
    expect(people.filter((p: { fullName: string }) => p.fullName === "Ada Obi")).toHaveLength(3);
    const real = [
      "Adébáyọ̀ Ọláṣubọ̀mí",
      "Chukwuemeka Ọkọńkwọ",
      "Ṅkeiru Nwáńkwọ",
      "Ɓala Ɗanƙwambo",
      "Sanusi ’Yar’Adua",
      "Aisha ʼYar-Adua",
      "Ẹ̀fẹ́ Omo-Agege Jr.",
    ];
    for (const fullName of real) {
      // Accents can be stored joined to the letter or as separate marks.
      for (const form of ["NFC", "NFD"]) {
        expect((await add(fullName.normalize(form))).status, fullName).toBe(201);
      }
    }
    for (const previousName of ["a\u0000b", "a\ud800"]) {
      const body = { previousName, fullName: "Ada" };
      const path = `/estate/people/${crypto.randomUUID()}`;
      expect((await call("PATCH", path, { ...principal, body })).status).toBe(400);
    }
  });

  test("a mistake inside a person gets its own message", async () => {
    const principal = await newEstate();
    const messageFor = async (person: unknown) => {
      const body = { role: "manager", person };
      return (await call("POST", "/estate/roles", { ...principal, body })).body.error.message;
    };
    expect(await messageFor({ fullName: "Ada", phone: "12" })).toBe("Enter a valid phone number.");
    expect(await messageFor({ fullName: " ", phone: "08031234567" })).toBe("Enter a name.");
  });

  test("production refuses the console message sender", () => {
    const settings = {
      NODE_ENV: "production",
      DATABASE_URL: "postgres://x",
      AUTH_SECRET: "x".repeat(40),
      WEB_ORIGINS: origin,
      SMS_SENDER: "console",
    };
    expect(() => loadApiEnv(settings)).toThrow("SMS_SENDER");
    expect(() => loadApiEnv(settings)).toThrow("TRUSTED_PROXY_COUNT");
    expect(() => loadApiEnv({ ...settings, NODE_ENV: "test" })).not.toThrow();
  });
});
