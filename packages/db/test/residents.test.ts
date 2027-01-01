import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, describe, expect, inject, test } from "vitest";
import { scopeSettings } from "../src/access.ts";
import {
  addHomes,
  addHouseholdMember,
  addOccupancy,
  changeGateAnswers,
  changeLivesHere,
  checkHomes,
  connect,
  type EstateAccess,
  endRole,
  getHome,
  giveRole,
  listHomesToCheck,
  Refused,
  removeHouseholdMember,
  withEstate,
  withHome,
} from "../src/index.ts";
import { createEstate, testPhone, testUrls } from "../src/testing.ts";

const urls = testUrls("db");
const app = connect(urls.app, { max: 12 });
const platform = connect(urls.platform, { max: 2 });
/** Sees every row, and with triggers off can make things that happened months ago. */
const past = new pg.Client({ connectionString: urls.superuser });
await past.connect();
await past.query("set session_replication_role = replica");
afterAll(() => Promise.all([app.close(), platform.close(), past.end()]));

type Who = { userId: string; estateId: string; personId: string };
type Person = { fullName: string; phone: string };
const as = <T>(who: Who, work: (access: EstateAccess) => Promise<T>) =>
  withEstate(app.db, who, work);
const someone = (fullName = "A Resident"): Person => ({ fullName, phone: testPhone() });

/** An estate with its contact, two managers, and a home whose tenant the first one added. */
async function setUp() {
  const phone = testPhone();
  const { estateId, principalId } = await createEstate(platform.db, {
    name: "Test Estate",
    state: "Lagos",
    managementType: "association",
    principal: { fullName: "Test Contact", phone },
  });
  const whoIs = async ({ phone }: Pick<Person, "phone">): Promise<Who> => {
    const { rows } = await past.query(
      `select user_id as "userId", estate_id as "estateId", id as "personId" from estate_people
       where estate_id = $1 and phone = $2`,
      [estateId, phone],
    );
    return rows[0];
  };
  const contact: Who = { ...(await whoIs({ phone })), personId: principalId };
  const give = async (role: "manager" | "guard", person = someone(`A ${role}`)) => {
    const { roleId } = await as(contact, (access) => giveRole(access, person, role));
    return { ...(await whoIs(person)), roleId, person };
  };
  const manager = await give("manager");
  const other = await give("manager", someone("Other Manager"));
  const homes = await as(manager, (access) => addHomes(access, ["House 1", "House 2"]));
  const [homeId = "", nextHomeId = ""] = homes.map(({ id }) => id);
  /** As a manager does. Answers with the new link. */
  const moveIn = async (
    by: Who,
    link:
      | { kind: "owner"; livesHere: boolean }
      | { kind: "tenant" }
      | { kind: "household"; underId: string },
    person: Person = someone(),
    home = homeId,
  ) => {
    await as(by, async (access) => {
      const { version } = await getHome(access, home);
      await addOccupancy(access, home, { version, person, ...link });
    });
    const who = await whoIs(person);
    const { rows } = await past.query(
      "select id from occupancies where person_id = $1 and home_id = $2 and ends_at is null",
      [who.personId, home],
    );
    return { ...who, linkId: rows[0].id as string, homeId: home, person };
  };
  const tenant = await moveIn(manager, { kind: "tenant" }, someone("The Tenant"));
  const list = async () => (await as(contact, (access) => listHomesToCheck(access, 100))).homes;
  const check = async (by: Who) => {
    const homes = (await list()).map(({ homeId, seen }) => ({ homeId, seen }));
    await as(by, (access) => checkHomes(access, homes));
  };
  const leave = ({ roleId }: { roleId: string }) =>
    as(contact, (access) => endRole(access, roleId));
  const estate = { estateId, contact, manager, other, give, homeId, nextHomeId, tenant };
  return { ...estate, moveIn, list, check, leave, whoIs };
}
type Resident = Who & { linkId: string; homeId: string };

const keysOf = ({ userId }: Who) => ({
  tries: Buffer.from(userId.replaceAll("-", ""), "hex"),
  switches: Buffer.from(`switches ${userId}`),
});
/** As the app does. */
async function add(by: Resident, person: Person = someone("Typed Name")) {
  const result = await as(by, (access) =>
    withHome(access, by.homeId, "household.manage", (home) =>
      addHouseholdMember(home, person, keysOf(by)),
    ),
  );
  if (result instanceof Refused) throw result;
  const { rows } = await past.query(
    `select o.* from occupancies o join estate_people p on p.id = o.person_id
     where o.home_id = $1 and p.phone = $2 order by o.id desc limit 1`,
    [by.homeId, person.phone],
  );
  return rows[0];
}
const linkOf = async (id: string) =>
  (await past.query("select * from occupancies where id = $1", [id])).rows[0];

/** One statement as the API's role, by this person or by nobody. Answers with who refused it. */
async function direct(estateId: string, personId: string | null, query: ReturnType<typeof sql>) {
  try {
    await app.db.transaction(async (tx) => {
      await tx.execute(sql`select ${scopeSettings({ estateId })}`);
      await tx.execute(sql`select set_config('app.person_id', ${personId ?? ""}, true)`);
      await tx.execute(query);
    });
    return "saved";
  } catch (error) {
    const { cause } = error as { cause?: { constraint?: string; message?: string } };
    return cause?.constraint ?? cause?.message;
  }
}
const typed = (by: Resident, personId: string, name: string | null = "Typed Name") => sql`
  insert into occupancies (estate_id, home_id, person_id, kind, lives_here, under_id, typed_name)
  values (${by.estateId}, ${by.homeId}, ${personId}, 'household', true, ${by.linkId}, ${name})`;

describe("households from before residents could add anyone", () => {
  const { before, after } = inject("householdsBeforeResidents");

  test("keep everything they had, and nobody answers gate requests yet", () => {
    expect(before.map(({ checked_by }) => checked_by !== null)).toEqual([true, true, false, false]);
    expect(before[0]).not.toHaveProperty("typed_name");
    expect(after).toEqual(
      before.map((link) => ({ ...link, typed_name: null, answers_gate: false })),
    );
  });

  test("can be changed by the tenant, and whoever checked the tenant stands behind a new member", async () => {
    for (const [main, member] of [after.slice(0, 2), after.slice(2)]) {
      const { rows } = await past.query("select user_id from estate_people where id = $1", [
        main?.person_id,
      ]);
      const tenant = {
        userId: rows[0].user_id as string,
        estateId: main?.estate_id as string,
        personId: main?.person_id as string,
        homeId: main?.home_id as string,
        linkId: main?.id as string,
      };
      expect(await add(tenant)).toMatchObject({
        added_by: main?.checked_by ?? main?.added_by,
        checked_by: null,
      });
      const memberId = member?.id as string;
      const { people } = await as(tenant, (access) =>
        withHome(access, tenant.homeId, "household.manage", (home) =>
          changeGateAnswers(home, memberId, true, keysOf(tenant)),
        ),
      );
      expect(people).toMatchObject([
        { id: memberId, addedByEstate: true, mine: { phone: null, answersGate: true } },
        { name: "Typed Name", addedByEstate: false, mine: { answersGate: false } },
      ]);
    }
  });
});

describe("who stands behind someone a resident added", () => {
  test("is whoever added the resident, from the same moment, and never a check", async () => {
    const { tenant, manager, list, leave, check, contact } = await setUp();
    const member = await add(tenant);
    const main = await linkOf(tenant.linkId);
    expect(member).toMatchObject({
      added_by: manager.personId,
      checked_by: null,
      checked_at: null,
      typed_name: "Typed Name",
      answers_gate: false,
    });
    expect(member.added_at).toEqual(main.added_at);
    expect(member.starts_at.getTime()).toBeGreaterThan(member.added_at.getTime());
    expect(await list()).toEqual([]);

    await leave(manager);
    expect(await list()).toMatchObject([
      {
        group: "recent",
        people: [
          {
            fullName: "The Tenant",
            reasons: ["nobody_stands_behind"],
            addedByResident: false,
            standsBehind: { did: "added", name: "A manager" },
          },
          {
            fullName: "Typed Name",
            reasons: ["nobody_stands_behind"],
            addedByResident: true,
            standsBehind: null,
          },
        ],
      },
    ]);
    // A real check covers them both, and then there is someone to name.
    await check(contact);
    expect(await list()).toEqual([]);
    expect(await linkOf(member.id)).toMatchObject({
      added_by: manager.personId,
      checked_by: contact.personId,
    });
  });

  test("is whoever last checked the resident, until they stop managing too", async () => {
    const { tenant, manager, other, list, leave, check, contact } = await setUp();
    await leave(manager);
    await check(other);
    const main = await linkOf(tenant.linkId);
    const member = await add(tenant);
    expect(member).toMatchObject({ added_by: other.personId, checked_by: null });
    expect(member.added_at).toEqual(main.checked_at);
    expect(await list()).toEqual([]);
    await leave(other);
    expect(await list()).toMatchObject([
      {
        people: [
          { standsBehind: { did: "checked", name: "Other Manager" } },
          { addedByResident: true, standsBehind: null, reasons: ["nobody_stands_behind"] },
        ],
      },
    ]);
    // Once checked, the line names whoever did it, and still says a resident added them.
    await check(contact);
    await past.query("update occupancies set checked_by = $1 where id = $2", [
      other.personId,
      member.id,
    ]);
    const [line] = await list();
    expect(line?.people[1]).toMatchObject({
      addedByResident: true,
      standsBehind: { did: "checked", name: "Other Manager" },
    });
  });

  test.each(["guard", "manager"] as const)(
    "never hides that they were a %s, even straight after a check",
    async (role) => {
      const { tenant, manager, other, give, leave, check, list, contact } = await setUp();
      const former = await give(role);
      await leave(former);
      await leave(manager);
      await check(contact);
      expect(await list()).toEqual([]);
      await add(tenant, { ...former.person, fullName: "Innocent Name" });
      const lines = await list();
      expect(lines).toMatchObject([
        {
          group: "one_by_one",
          people: [
            { fullName: "The Tenant", reasons: [] },
            {
              // The estate's own name, whatever the resident typed.
              fullName: `A ${role}`,
              reasons: [role === "guard" ? "had_role" : "was_manager"],
              addedByResident: true,
              standsBehind: null,
            },
          ],
        },
      ]);
      await check(other);
      expect(await list()).toEqual([]);
    },
  );

  test("someone who loses a role after they were added is listed too", async () => {
    const { tenant, give, leave, list } = await setUp();
    const guard = await give("guard");
    await add(tenant, guard.person);
    expect(await list()).toEqual([]);
    await leave(guard);
    expect(await list()).toMatchObject([
      { group: "one_by_one", people: [{}, { reasons: ["had_role"] }] },
    ]);
  });

  test("nobody is said to have added themselves when a resident added them", async () => {
    const { tenant, manager, leave, list } = await setUp();
    // The very person who stands behind the tenant.
    const member = await add(tenant, manager.person);
    expect(member.added_by).toBe(member.person_id);
    expect(await list()).toEqual([]);
    await leave(manager);
    expect((await list())[0]?.people[1]).toMatchObject({
      reasons: ["was_manager", "nobody_stands_behind"],
      addedByResident: true,
      standsBehind: null,
    });
  });

  test("nobody, when nobody is known to stand behind the resident", async () => {
    const { tenant, list } = await setUp();
    await past.query("update occupancies set added_by = null, added_at = null where id = $1", [
      tenant.linkId,
    ]);
    expect(await add(tenant)).toMatchObject({ added_by: null, added_at: null, checked_by: null });
    expect((await list())[0]?.people).toHaveLength(2);
  });

  test("the API can't choose it, or change the name later", async () => {
    const { tenant, contact, estateId } = await setUp();
    const { id } = await add(tenant);
    for (const column of ["typed_name", "added_by", "under_id"]) {
      const query = sql`update occupancies set ${sql.identifier(column)} = null where id = ${id}`;
      expect(await direct(estateId, tenant.personId, query)).toBe(
        "permission denied for table occupancies",
      );
    }
    expect(
      await direct(
        estateId,
        tenant.personId,
        sql`insert into occupancies
              (estate_id, home_id, person_id, kind, lives_here, under_id, answers_gate)
            values (${estateId}, ${tenant.homeId}, ${contact.personId}, 'household', true,
                    ${tenant.linkId}, true)`,
      ),
    ).toBe("permission denied for table occupancies");
  });
});

describe("the database refuses a typed name", () => {
  test("from anyone but the main person they go under", async () => {
    const estate = await setUp();
    const { tenant, estateId, contact, manager, other, moveIn, nextHomeId } = estate;
    const owner = await moveIn(manager, { kind: "owner", livesHere: true });
    const member = await moveIn(manager, { kind: "household", underId: tenant.linkId });
    const neighbour = await moveIn(manager, { kind: "tenant" }, someone(), nextHomeId);
    const stranger = (await setUp()).tenant;
    for (const who of [contact, manager, other, owner, member, neighbour, stranger, null]) {
      const answer = await direct(estateId, who?.personId ?? null, typed(tenant, contact.personId));
      expect(answer).toBe("occupancies_typed_by_main");
    }
    expect(await direct(estateId, tenant.personId, typed(tenant, contact.personId))).toBe("saved");
  });

  test("under someone who let the home, and under a household member", async () => {
    const { tenant, contact, estateId, manager, moveIn } = await setUp();
    const away = await moveIn(manager, { kind: "owner", livesHere: false });
    const member = await moveIn(manager, { kind: "household", underId: tenant.linkId });
    for (const who of [away, member]) {
      const answer = await direct(estateId, who.personId, typed(who, contact.personId));
      expect(answer).toBe("occupancies_under_who_lives_here");
    }
  });

  test("for an owner or tenant, and an empty or very long one", async () => {
    const { tenant, contact, estateId } = await setUp();
    const answers = [];
    for (const name of ["", "x".repeat(121)]) {
      answers.push(await direct(estateId, tenant.personId, typed(tenant, contact.personId, name)));
    }
    expect(answers).toEqual(Array(2).fill("occupancies_typed_name_for_household"));
    const asOwner = sql`
      insert into occupancies (estate_id, home_id, person_id, kind, lives_here, typed_name)
      values (${estateId}, ${tenant.homeId}, ${contact.personId}, 'owner', true, 'Typed Name')`;
    expect(await direct(estateId, tenant.personId, asOwner)).toBe("occupancies_typed_by_main");
    // And with no trigger in the way.
    await expect(
      past.query("update occupancies set typed_name = 'x' where id = $1", [tenant.linkId]),
    ).rejects.toMatchObject({ constraint: "occupancies_typed_name_for_household" });
  });
});

describe("who can answer gate requests", () => {
  test("only the main person they are under says so, and only about household", async () => {
    const { tenant, estateId, contact, manager, moveIn } = await setUp();
    const owner = await moveIn(manager, { kind: "owner", livesHere: true });
    const member = await moveIn(manager, { kind: "household", underId: tenant.linkId });
    expect((await linkOf(member.linkId)).answers_gate).toBe(false);
    const turnOn = (id: string) => sql`update occupancies set answers_gate = true where id = ${id}`;
    for (const who of [contact, manager, owner, member, null]) {
      const answer = await direct(estateId, who?.personId ?? null, turnOn(member.linkId));
      expect(answer).toBe("occupancies_answers_gate_by_main");
    }
    expect((await linkOf(member.linkId)).answers_gate).toBe(false);
    expect(await direct(estateId, tenant.personId, turnOn(member.linkId))).toBe("saved");
    expect((await linkOf(member.linkId)).answers_gate).toBe(true);
    expect(await direct(estateId, tenant.personId, turnOn(tenant.linkId))).toBe(
      "occupancies_answers_gate_by_main",
    );
    await expect(
      past.query("update occupancies set answers_gate = true where id = $1", [tenant.linkId]),
    ).rejects.toMatchObject({ constraint: "occupancies_answers_gate_for_household" });
  });

  test("changing it at the same time as a check still needs both to be allowed", async () => {
    const { tenant, estateId, contact, manager, moveIn } = await setUp();
    const { linkId } = await moveIn(manager, { kind: "household", underId: tenant.linkId });
    const both = sql`update occupancies set answers_gate = true, checked_at = now()
                     where id = ${linkId}`;
    expect(await direct(estateId, contact.personId, both)).toBe("occupancies_answers_gate_by_main");
    expect(await direct(estateId, tenant.personId, both)).toBe("occupancies_not_own_check");
  });
});

describe("ten people added by residents in one home", () => {
  /** Waiting half a second is too long here, so try again as a person would. */
  const untilNotBusy = async (
    send: () => Promise<string | undefined>,
  ): Promise<string | undefined> => {
    const answer = await send();
    return answer === "canceling statement due to lock timeout" ? untilNotBusy(send) : answer;
  };

  test("is the most, by the database itself, with an owner and a tenant adding at once", async () => {
    const { tenant, manager, estateId, moveIn } = await setUp();
    const owner = await moveIn(manager, { kind: "owner", livesHere: true });
    // One that a manager added doesn't count.
    await moveIn(manager, { kind: "household", underId: tenant.linkId });
    const { rows } = await past.query(
      `with u as (insert into users (phone)
                  select '+23481' || lpad((random() * 99999999)::int::text, 8, '0')
                  from generate_series(1, 14) returning id, phone)
       insert into estate_people (estate_id, user_id, full_name, phone)
       select $1, id, 'Somebody', phone from u returning id`,
      [estateId],
    );
    const answers = await Promise.all(
      rows.map(({ id }, n) => {
        const by = n % 2 ? owner : tenant;
        return untilNotBusy(() => direct(estateId, by.personId, typed(by, id)));
      }),
    );
    expect(answers.sort()).toEqual([
      ...Array(4).fill("occupancies_household_full"),
      ...Array(10).fill("saved"),
    ]);
    const { rows: counted } = await past.query(
      `select count(*)::int as n from occupancies
       where home_id = $1 and typed_name is not null and ends_at is null`,
      [tenant.homeId],
    );
    expect(counted).toEqual([{ n: 10 }]);
    // A place comes free when someone goes.
    await past.query(
      `update occupancies set ends_at = now(), own_ends_at = now() where id = (
         select id from occupancies where home_id = $1 and typed_name is not null limit 1)`,
      [tenant.homeId],
    );
    expect(await direct(estateId, tenant.personId, typed(tenant, manager.personId))).toBe("saved");
  });
});

describe("how long one request waits for locks", () => {
  type Lock = [after: number, query: string, values: unknown[]];
  /** Holds each lock for that many milliseconds, then lets it go, while `work` runs. */
  async function whileHeld<T>(locks: Lock[], work: () => Promise<T>) {
    const holders = await Promise.all(
      locks.map(async ([, query, values]) => {
        const client = new pg.Client({ connectionString: urls.superuser });
        await client.connect();
        await client.query("begin");
        await client.query(query, values);
        return client;
      }),
    );
    try {
      const freeing = holders.map(async (holder, n) => {
        await new Promise((resolve) => setTimeout(resolve, locks[n]?.[0]));
        await holder.query("rollback");
      });
      const started = performance.now();
      const answer = await work().then(
        () => "saved",
        (error: { code?: string }) => error.code,
      );
      const took = performance.now() - started;
      await Promise.all(freeing);
      return { answer, took };
    } finally {
      await Promise.all(holders.map((holder) => holder.end()));
    }
  }
  const turnOf = (who: Who, after: number): Lock => [
    after,
    "select pg_advisory_xact_lock($1::bigint)",
    [keysOf(who).tries.readBigInt64BE(0).toString()],
  ];
  const homeLock = ({ homeId }: Resident, after: number): Lock => [
    after,
    "select 1 from homes where id = $1 for update",
    [homeId],
  ];
  const change = (by: Resident, id: string, what: "remove" | "switch") =>
    as(by, (access) =>
      withHome(access, by.homeId, "household.manage", (home) =>
        what === "remove"
          ? removeHouseholdMember(home, id, keysOf(by))
          : changeGateAnswers(home, id, true, keysOf(by)),
      ),
    );

  // Each lock comes free less than half a second after the one before, so no single wait is too long.
  test.each(["a new number", "a known number"])(
    "adding %s gives up when the waits add up, and saves nothing",
    async (kind) => {
      const { tenant, whoIs, moveIn, manager, nextHomeId } = await setUp();
      const person = someone();
      let number: Lock = [1100, "insert into users (phone) values ($1)", [person.phone]];
      if (kind === "a known number") {
        const { personId } = await moveIn(manager, { kind: "tenant" }, person, nextHomeId);
        // As when someone is correcting their name.
        number = [1100, "select 1 from estate_people where id = $1 for update", [personId]];
      }
      const { answer, took } = await whileHeld(
        [turnOf(tenant, 300), homeLock(tenant, 650), number],
        () => add(tenant, person),
      );
      expect(answer).toBe("busy");
      expect(took).toBeGreaterThan(600);
      // A change of company waits two seconds.
      expect(took).toBeLessThan(1500);
      if (kind === "a new number") expect(await whoIs(person)).toBeUndefined();
      const { rows } = await past.query("select 1 from sign_in_tries where ip_hash = $1", [
        keysOf(tenant).tries,
      ]);
      expect(rows).toEqual([]);
      expect(await add(tenant, person)).toMatchObject({ typed_name: "A Resident" });
    },
  );

  test.each(["remove", "switch"] as const)("a %s gives up too", async (what) => {
    const { tenant } = await setUp();
    const { id } = await add(tenant);
    const { answer, took } = await whileHeld([turnOf(tenant, 450), homeLock(tenant, 900)], () =>
      change(tenant, id, what),
    );
    expect(answer).toBe("busy");
    expect(took).toBeGreaterThan(600);
    expect(took).toBeLessThan(1500);
    expect(await linkOf(id)).toMatchObject({ ends_at: null, answers_gate: false });
    await change(tenant, id, what);
  });

  test("short waits are fine, and the limits afterwards are as they were", async () => {
    const { tenant } = await setUp();
    const limits = async ({ tx }: Pick<EstateAccess, "tx">) =>
      (
        await tx.execute(
          sql`select current_setting('statement_timeout') as s, current_setting('lock_timeout') as l`,
        )
      ).rows;
    const { answer } = await whileHeld([turnOf(tenant, 100), homeLock(tenant, 200)], () =>
      as(tenant, (access) =>
        withHome(access, tenant.homeId, "household.manage", async (home) => {
          const before = await limits(home);
          expect(before).toEqual([{ s: "15s", l: "500ms" }]);
          const added = await addHouseholdMember(home, someone(), keysOf(tenant));
          if (added instanceof Refused) throw added;
          expect(await limits(home)).toEqual(before);
          const id = added.people[0]?.id ?? "";
          await changeGateAnswers(home, id, true, keysOf(tenant));
          await removeHouseholdMember(home, id, keysOf(tenant));
          expect(await limits(home)).toEqual(before);
        }),
      ),
    );
    expect(answer).toBe("saved");
  });
});

test("an owner who stops living there loses the household, and can't add to it", async () => {
  const { manager, moveIn, nextHomeId } = await setUp();
  const owner = await moveIn(manager, { kind: "owner", livesHere: true }, someone(), nextHomeId);
  const member = await add(owner);
  await as(manager, async (access) => {
    const { version } = await getHome(access, nextHomeId);
    await changeLivesHere(access, nextHomeId, owner.linkId, { version, livesHere: false });
  });
  expect((await linkOf(member.id)).ends_at).not.toBeNull();
  await expect(add(owner)).rejects.toMatchObject({ code: "not_allowed" });
});
