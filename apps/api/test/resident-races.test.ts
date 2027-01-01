import type { HomesToCheck } from "@vento-living/contracts";
import { describe, expect, test, vi } from "vitest";
import { codes, history } from "./company-helpers.ts";
import { addPerson, call } from "./helpers.ts";
import {
  add,
  addMember,
  database,
  errorOf,
  homeOf,
  letAnswer,
  moveIn,
  newHome,
  type Resident,
  removeMember,
  type Signed,
  seen,
  someone,
  untilNotBusy,
  useSwitches,
  withTenant,
} from "./resident-helpers.ts";

const rounds = 6;

const actionsOf = async (who: Signed, action: string) =>
  (await history(who, action)).filter(({ actorName }) => actorName === "The Tenant");
/** Everyone ever linked to this home, whether or not they still are. */
const linksOf = async (homeId: string) =>
  (
    await database.query(
      `select o.id, p.phone, o.under_id, o.answers_gate, o.added_by, o.checked_by,
              o.ends_at is null as current
       from occupancies o join estate_people p on p.id = o.person_id
       where o.home_id = $1 order by o.id`,
      [homeId],
    )
  ).rows;
/** Ends the tenant's link, or changes where an owner lives, as it was when this was called. */
async function prepareChange(manager: Signed, homeId: string, linkId: string, change: object) {
  const { version } = await homeOf(manager, homeId);
  const path = `/estate/homes/${homeId}/occupancies/${linkId}`;
  const action = "livesHere" in change ? "lives-here" : "end";
  return () => call("POST", `${path}/${action}`, { ...manager, body: { version, ...change } });
}

/** Runs `first` up to its own wait, then `second`, and lets go once both are in the queue. */
async function inOrder<A, B>(
  homeId: string,
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  const { rows } = await database.query("select pg_backend_pid() as pid");
  const waiting = (count: number) =>
    vi.waitFor(
      async () => {
        const { rows: found } = await database.query(
          `with recursive behind as (
             select pid from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))
             union select l.pid from pg_locks l join behind b on b.pid = any(pg_blocking_pids(l.pid))
             where not l.granted)
           select count(*)::int as n from behind`,
          [rows[0].pid],
        );
        expect(found[0].n).toBe(count);
      },
      { interval: 5, timeout: 400 },
    );
  await database.query("begin");
  let one: Promise<A>;
  let two: Promise<B>;
  try {
    await database.query("select 1 from homes where id = $1 for update", [homeId]);
    one = first();
    await waiting(1);
    two = second();
    await waiting(2);
  } finally {
    await database.query("rollback");
  }
  return Promise.all([one, two]);
}

/** A slow computer can make one of them wait too long. Then nothing was saved, so start again. */
async function untilInOrder<T>(attempt: () => Promise<T | "busy">): Promise<T> {
  for (let tries = 0; tries < 10; tries++) {
    const result = await attempt().catch((error: Error) => {
      if (error.name === "AssertionError" && /to be [12]\b/.test(error.message)) return "busy";
      throw error;
    });
    if (result !== "busy") return result as T;
  }
  throw new Error("This computer is too slow to try this in order");
}

describe("adding", () => {
  test("a lost answer or a double tap makes one link and one entry", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, homeId, tenant } = await withTenant();
      const person = someone("Typed Name");
      const answers = await Promise.all(
        [1, 2, 3].map(() => untilNotBusy(() => add(tenant, homeId, person))),
      );
      expect(codes(answers)).toEqual([201, 201, 201]);
      for (const { body } of answers) expect(body).toEqual(answers[0]?.body);
      expect((await linksOf(homeId)).map(({ phone }) => phone)).toEqual([
        tenant.person.phone,
        person.phone,
      ]);
      expect(await actionsOf(contact, "occupancy.added")).toHaveLength(1);
    }
  });

  test("two tries when one is left: one goes ahead", async () => {
    for (let round = 0; round < rounds; round++) {
      const { homeId, tenant } = await withTenant();
      for (let n = 0; n < 9; n++) await add(tenant, homeId, tenant.person);
      const answers = await Promise.all(
        [1, 2, 3].map(() => {
          const person = someone();
          return untilNotBusy(() => add(tenant, homeId, person));
        }),
      );
      expect(codes(answers)).toEqual([201, "too_many_tries", "too_many_tries"]);
      expect(await linksOf(homeId)).toHaveLength(2);
    }
  });

  test("an owner and a tenant both add the tenth: one works", async () => {
    for (let round = 0; round < 3; round++) {
      const { manager, homeId, tenant } = await withTenant();
      const owner = await moveIn(manager, homeId, { kind: "owner", livesHere: true });
      for (let n = 0; n < 9; n++) {
        expect((await add(n % 2 ? owner : tenant, homeId)).status).toBe(201);
      }
      const answers = await Promise.all(
        [owner, tenant].map((who) => {
          const person = someone();
          return untilNotBusy(() => add(who, homeId, person));
        }),
      );
      expect(codes(answers)).toEqual([201, "household_full"]);
      expect((await seen(owner)).placesLeft).toBe(0);
      expect(await linksOf(homeId)).toHaveLength(12);
    }
  }, 60_000);

  test("the same new number in two homes: both get the same answer, and one record", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, manager, homeId, tenant } = await withTenant();
      const neighbour = await moveIn(manager, await newHome(manager), { kind: "tenant" });
      const { phone } = someone();
      const answers = await Promise.all([
        untilNotBusy(() => add(tenant, homeId, { fullName: "One Name", phone })),
        untilNotBusy(() => add(neighbour, neighbour.homeId, { fullName: "Two Names", phone })),
      ]);
      expect(codes(answers)).toEqual([201, 201]);
      expect(answers.map(({ body }) => body.home.people[0].name)).toEqual([
        "One Name",
        "Two Names",
      ]);
      const { rows } = await database.query(
        "select 1 from estate_people where estate_id = $1 and phone = $2",
        [contact.estateId, phone],
      );
      expect(rows).toHaveLength(1);
    }
  });
});

describe("the home changes while someone is being added", () => {
  const saved = async (homeId: string, phone: string) =>
    (await linksOf(homeId)).filter((link) => link.phone === phone);

  test("added first, then moved out: the new person goes with them", async () => {
    await untilInOrder(async () => {
      const { manager, homeId, tenant } = await withTenant();
      const person = someone();
      const end = await prepareChange(manager, homeId, tenant.linkId, { lastDay: null });
      const [added, ended] = await inOrder(homeId, () => add(tenant, homeId, person), end);
      if ([added.status, ended.status].includes(503)) return "busy";
      expect(added.status).toBe(201);
      // The manager saw the home without the new person, so they must look again.
      expect(errorOf(ended)).toEqual([409, "changed"]);
      const again = await prepareChange(manager, homeId, tenant.linkId, { lastDay: null });
      expect((await again()).status).toBe(200);
      expect(await saved(homeId, person.phone)).toMatchObject([{ current: false }]);
      return "done";
    });
  });

  test.each([
    ["moved out", { kind: "tenant" }, { lastDay: null }, [404, "no_home_access"]],
    [
      "changed to living elsewhere",
      { kind: "owner", livesHere: true },
      { livesHere: false },
      [403, "not_allowed"],
    ],
  ])("%s first: the add is refused and nobody is added", async (_name, link, change, refused) => {
    await untilInOrder(async () => {
      const { contact, manager } = await withTenant();
      const homeId = await newHome(manager);
      const main = await moveIn(manager, homeId, link);
      const person = someone();
      const end = await prepareChange(manager, homeId, main.linkId, change);
      const [ended, added] = await inOrder(homeId, end, () => add(main, homeId, person));
      if ([added.status, ended.status].includes(503)) return "busy";
      expect(ended.status).toBe(200);
      // Losing the last home closes the estate too, but they were already inside.
      expect(errorOf(added)).toEqual(refused);
      expect(await saved(homeId, person.phone)).toEqual([]);
      const { rows } = await database.query("select 1 from users where phone = $1", [person.phone]);
      expect(rows).toEqual([]);
      expect(await history(contact, "occupancy.added")).toHaveLength(2);
      return "done";
    });
  });

  test.each([
    ["remove", removeMember],
    ["switch", letAnswer],
  ])("moved out first: a %s is refused too", async (_name, change) => {
    await untilInOrder(async () => {
      const { manager, homeId, tenant } = await withTenant();
      const member = await addMember(tenant);
      const end = await prepareChange(manager, homeId, tenant.linkId, { lastDay: null });
      const [ended, answer] = await inOrder(homeId, end, () =>
        change(tenant, homeId, member.linkId),
      );
      if ([ended.status, answer.status].includes(503)) return "busy";
      expect(ended.status).toBe(200);
      expect(errorOf(answer)).toEqual([404, "no_home_access"]);
      return "done";
    });
  });

  test("in any order, nobody is left in the home of someone who has gone", async () => {
    for (let round = 0; round < rounds; round++) {
      const { manager, homeId, tenant } = await withTenant();
      const person = someone();
      const end = await prepareChange(manager, homeId, tenant.linkId, { lastDay: null });
      const [added, ended] = await Promise.all([
        untilNotBusy(() => add(tenant, homeId, person)),
        untilNotBusy(end),
      ]);
      const current = (await linksOf(homeId)).filter((one) => one.current).length;
      if (ended.status === 200) {
        // The add may have been refused before it opened the estate, or while it waited.
        expect(["no_home_access", "no_estate_access"]).toContain(codes([added])[0]);
        expect(current).toBe(0);
      } else {
        expect(codes([added, ended])).toEqual([201, "changed"]);
        expect(current).toBe(2);
      }
    }
  });

  test("the home is being checked: the check covers what was shown or is refused", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, manager, homeId, tenant } = await withTenant();
      const other = await addPerson(contact, "manager");
      await call("DELETE", `/estate/roles/${manager.roleId}`, contact);
      const { homes } = (await call("GET", "/estate/homes-to-check", contact)).body as HomesToCheck;
      const body = { homes: homes.map(({ homeId, seen }) => ({ homeId, seen })) };
      expect(body.homes).toHaveLength(1);
      const person = someone();
      const [checked, added] = await Promise.all([
        untilNotBusy(() => call("POST", "/estate/homes-to-check/check", { ...other, body })),
        untilNotBusy(() => add(tenant, homeId, person)),
      ]);
      expect(added.status).toBe(201);
      expect([204, "changed"]).toContain(codes([checked])[0]);
      const { total } = (await call("GET", "/estate/homes-to-check", contact)).body as HomesToCheck;
      const [main, member] = await linksOf(homeId);
      // Nobody who wasn't shown is saved as checked.
      expect(member.checked_by).toBeNull();
      if (checked.status === 204) {
        expect(total).toBe(0);
        expect(main.checked_by).toBe(other.personId);
        expect(member.added_by).toBe(other.personId);
      } else {
        expect(total).toBe(1);
        expect(main.checked_by).toBeNull();
        expect(member.added_by).toBe(manager.personId);
      }
    }
  });
});

describe("repeats", () => {
  test("removing someone twice at once: one entry", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, homeId, tenant } = await withTenant();
      const { linkId } = await addMember(tenant);
      const answers = await Promise.all(
        [1, 2, 3].map(() => untilNotBusy(() => removeMember(tenant, homeId, linkId))),
      );
      expect(codes(answers)).toEqual([200, 200, 200]);
      for (const { body } of answers) expect(body.home.people).toEqual([]);
      expect(await actionsOf(contact, "occupancy.ended")).toHaveLength(1);
    }
  });

  test("the switch turned on twice at once: one entry", async () => {
    for (let round = 0; round < rounds; round++) {
      const { contact, homeId, tenant } = await withTenant();
      const { linkId } = await addMember(tenant);
      const answers = await Promise.all(
        [1, 2, 3].map(() => untilNotBusy(() => letAnswer(tenant, homeId, linkId))),
      );
      expect(codes(answers)).toEqual([200, 200, 200]);
      for (const { body } of answers) expect(body.home.people[0].mine.answersGate).toBe(true);
      expect(await actionsOf(contact, "occupancy.gate_answers_changed")).toHaveLength(1);
    }
  });
});

describe("a home that someone else is changing", () => {
  test("a wait of over half a second is busy, and saves nothing, not even the try", async () => {
    const { contact, homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    for (let n = 0; n < 8; n++) await add(tenant, homeId, tenant.person);
    const before = await linksOf(homeId);
    const person = someone();
    await database.query("begin");
    try {
      await database.query("select id from homes where id = $1 for update", [homeId]);
      const answers = [
        await add(tenant, homeId, person),
        await removeMember(tenant, homeId, member.linkId),
        await letAnswer(tenant, homeId, member.linkId),
      ];
      expect(answers.map(errorOf)).toEqual(Array(3).fill([503, "busy"]));
    } finally {
      await database.query("rollback");
    }
    expect(await linksOf(homeId)).toEqual(before);
    expect(await actionsOf(contact, "occupancy.")).toHaveLength(1);
    // That was the ninth try, so the tenth is still there.
    expect((await add(tenant, homeId, person)).status).toBe(201);
    expect(errorOf(await add(tenant, homeId))).toEqual([429, "too_many_tries"]);
  });

  test("nobody without the home, or who can't change it, waits for it or holds it", async () => {
    const { contact, manager, homeId, tenant } = await withTenant();
    const member = await addMember(tenant);
    await database.query("begin");
    try {
      await database.query("select id from homes where id = $1 for update", [homeId]);
      for (const [who, refused] of [
        [contact, [404, "no_home_access"]],
        [manager, [404, "no_home_access"]],
        [member, [403, "not_allowed"]],
      ] as const) {
        expect(errorOf(await add(who, homeId))).toEqual(refused);
        expect(errorOf(await removeMember(who, homeId, member.linkId))).toEqual(refused);
        expect(errorOf(await letAnswer(who, homeId, member.linkId))).toEqual(refused);
      }
    } finally {
      await database.query("rollback");
    }
  });
});

describe("one resident asking many times at once", () => {
  test.each([
    ["adds", (who: Resident) => add(who, who.homeId), 201],
    ["removals", (who: Resident, id: string) => removeMember(who, who.homeId, id), 200],
    ["switches", (who: Resident, id: string) => letAnswer(who, who.homeId, id), 200],
  ] as const)("only one of their %s is in the home's queue", async (_name, change, status) => {
    const { homeId, tenant } = await withTenant();
    const { linkId } = await addMember(tenant);
    const { rows } = await database.query("select pg_backend_pid() as pid");
    let changes: ReturnType<typeof call>[] = [];
    await database.query("begin");
    try {
      await database.query("select id from homes where id = $1 for update", [homeId]);
      changes = [1, 2, 3].map(() => change(tenant, linkId));
      await vi.waitFor(
        async () => {
          const { rows: waiting } = await database.query(
            `with recursive behind as (
               select pid, locktype from pg_locks
               where not granted and $1 = any(pg_blocking_pids(pid))
               union select l.pid, l.locktype from pg_locks l
               join behind b on b.pid = any(pg_blocking_pids(l.pid)) where not l.granted)
             select locktype from behind order by 1`,
            [rows[0].pid],
          );
          // The others wait for that person's own turn, where nobody else is held up.
          expect(waiting.map(({ locktype }) => locktype)).toEqual([
            "advisory",
            "advisory",
            "transactionid",
          ]);
        },
        { interval: 5, timeout: 400 },
      );
    } finally {
      await database.query("rollback");
    }
    for (const answer of await Promise.all(changes)) expect([status, 503]).toContain(answer.status);
  });

  test("two switches when one is left: one goes ahead", async () => {
    for (let round = 0; round < rounds; round++) {
      const { homeId, tenant } = await withTenant();
      const members = [await addMember(tenant), await addMember(tenant)];
      await useSwitches(tenant, 29);
      const answers = await Promise.all(
        members.map(({ linkId }) => untilNotBusy(() => letAnswer(tenant, homeId, linkId))),
      );
      expect(codes(answers)).toEqual([200, "too_many_tries"]);
    }
  });
});
