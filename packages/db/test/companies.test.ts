import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { type Scope, setScope } from "../src/access.ts";
import {
  addCompanyPerson,
  appointCompany,
  connect,
  endAppointment,
  endCompanyAccess,
  getCurrentCompany,
  giveCompanyAccess,
  listHomes,
  listMyEstates,
  listPeople,
  NoCompanyAccess,
  NoEstateAccess,
  readAudit,
  removeCompanyPerson,
  reviewAccess,
  withCompany,
  withEstate,
} from "../src/index.ts";
import { createCompany, createEstate, testPhone, testUrls } from "../src/testing.ts";

// What the database refuses by itself, whatever the server sends. The API's tests cover the rest.

const urls = testUrls("db");
const app = connect(urls.app, { max: 4 });
const platform = connect(urls.platform, { max: 2 });
const owner = new pg.Client({ connectionString: urls.owner });
beforeAll(() => owner.connect());
afterAll(() => Promise.all([app.close(), platform.close(), owner.end()]));

const userWith = async (phone: string): Promise<string> =>
  (await owner.query("select id from users where phone = $1", [phone])).rows[0].id;

async function newEstate() {
  const phone = testPhone();
  const { estateId, principalId } = await createEstate(platform.db, {
    name: "Test Estate",
    state: "Lagos",
    managementType: "association",
    principal: { fullName: "Test Contact", phone },
  });
  return { estateId, principalId, userId: await userWith(phone) };
}
type Estate = Awaited<ReturnType<typeof newEstate>>;

async function newCompany(name = "Test Company") {
  const phone = testPhone();
  const admin = { fullName: "First Admin", phone };
  const made = await createCompany(platform.db, { name, admin });
  const userId = await userWith(phone);
  const claim = { userId, companyId: made.companyId };
  const memberId = await withCompany(app.db, claim, async (access) => access.memberId);
  return { ...made, userId, memberId };
}
type Company = Awaited<ReturnType<typeof newCompany>>;

const appoint = (estate: Estate, company: Company, currentId: string | null = null) =>
  withEstate(
    app.db,
    estate,
    async (access) => {
      const { code, companyId } = company;
      await appointCompany(access, { code, companyId, currentId, triesKey: Buffer.alloc(32) });
      return (await getCurrentCompany(access))?.id ?? "";
    },
    { exclusive: true },
  );
const end = (estate: Estate, id: string) =>
  withEstate(app.db, estate, (access) => endAppointment(access, id), { exclusive: true });
const change = <T>(company: Company, work: Parameters<typeof withCompany<T>>[2]) =>
  withCompany(app.db, company, work, { change: true });
const addPerson = (company: Company, isAdmin = false) =>
  change(company, async (access) => {
    const phone = testPhone();
    const { id } = await addCompanyPerson(access, { fullName: "Colleague", phone, isAdmin });
    return { id, phone };
  });
const choose = (company: Company, memberId: string, { estateId }: Estate) =>
  change(company, async (access) => {
    const person = await giveCompanyAccess(access, memberId, estateId);
    return person.estates.find((e) => e.estateId === estateId)?.accessId ?? "";
  });

/** An estate run by a company, whose admin and one colleague can open it. */
async function setUp() {
  const estate = await newEstate();
  const company = await newCompany();
  const appointmentId = await appoint(estate, company);
  const colleague = await addPerson(company);
  const adminAccess = await choose(company, company.memberId, estate);
  const accessId = await choose(company, colleague.id, estate);
  return { estate, company, appointmentId, colleague, adminAccess, accessId };
}

/** Runs one statement as the API's role, and reports what happened. */
async function run(scope: Scope, query: ReturnType<typeof sql>) {
  try {
    return await app.db.transaction(async (tx) => {
      await setScope(tx, scope);
      const { rows, rowCount } = await tx.execute(query);
      return { rows, count: rowCount, refused: null };
    });
  } catch (error) {
    const cause = (error as { cause?: { constraint?: string; message?: string } }).cause;
    return { rows: [], count: 0, refused: cause?.constraint ?? cause?.message ?? String(error) };
  }
}
const asCompany = (
  { companyId, memberId }: Company,
  estate?: Estate,
  chosenUserId?: string,
): Scope => ({
  companyId,
  memberId,
  ...(estate && { estateId: estate.estateId }),
  ...(chosenUserId && { chosenUserId }),
});

describe("an estate from before this migration", () => {
  test("keeps its people, home, history and access", async () => {
    const [contact, manager] = [await userWith("+2348099000003"), await userWith("+2348099000004")];
    const [mine] = await listMyEstates(app.db, manager);
    expect(mine).toMatchObject({ name: "Estate Before Companies", roles: ["manager"] });
    const estateId = mine?.id ?? "";
    await withEstate(app.db, { userId: manager, estateId }, async (access) => {
      expect(access.roles).toEqual(["manager"]);
      expect(await listHomes(access)).toMatchObject([{ label: "Old House", owner: "Old Contact" }]);
      expect(await listPeople(access)).toMatchObject([
        { fullName: "Old Contact", roles: [{ role: "principal" }], company: null },
        { fullName: "Old Manager", roles: [{ role: "manager" }], company: null },
      ]);
      expect((await readAudit(access)).entries).toMatchObject([
        { action: "role.given", actorName: "Old Manager", personName: "Old Manager" },
      ]);
    });
    const opened = await withEstate(app.db, { userId: contact, estateId }, async (access) => [
      access.roles,
      await getCurrentCompany(access),
    ]);
    expect(opened).toEqual([["principal"], null]);
  });
});

describe("appointments", () => {
  test("a company can't appoint itself, or end an appointment", async () => {
    const { estate, company, appointmentId } = await setUp();
    const other = await newEstate();
    const add = sql`insert into management_appointments (estate_id, company_id)
                    values (${other.estateId}, ${company.companyId})`;
    expect((await run(asCompany(company, other), add)).refused).toContain('"estate_appoints"');
    expect((await run(asCompany(company), add)).refused).toContain("row-level security");
    const finish = sql`update management_appointments set ended_at = now()
                       where id = ${appointmentId}`;
    for (const scope of [asCompany(company, estate), asCompany(company)]) {
      expect(await run(scope, finish)).toMatchObject({ count: 0, refused: null });
    }
  });

  test("one at a time, and an ended one stays ended", async () => {
    const { estate, appointmentId } = await setUp();
    const scope = { estateId: estate.estateId };
    const other = await newCompany();
    const second = sql`insert into management_appointments (estate_id, company_id)
                       values (${estate.estateId}, ${other.companyId})`;
    expect((await run(scope, second)).refused).toBe("management_appointments_one_current");
    await end(estate, appointmentId);
    for (const value of [sql`null`, sql`now()`]) {
      const again = sql`update management_appointments set ended_at = ${value}`;
      expect((await run(scope, again)).refused).toBe("management_appointments_ended");
    }
  });

  test("ends now, whatever time the server sends", async () => {
    const { estate } = await setUp();
    const { rows } = await run(
      { estateId: estate.estateId },
      sql`update management_appointments set ended_at = '2020-01-01'
          returning ended_at > now() - interval '1 minute' as now`,
    );
    expect(rows).toEqual([{ now: true }]);
  });

  test("the server can't choose when one started", async () => {
    const { estate, company } = await setUp();
    const result = await run(
      { estateId: estate.estateId },
      sql`insert into management_appointments (estate_id, company_id, started_at)
          values (${estate.estateId}, ${company.companyId}, '2020-01-01')`,
    );
    expect(result.refused).toContain("permission denied");
  });
});

describe("a company's people", () => {
  const insert = (companyId: string, userId: string) =>
    sql`insert into company_members (company_id, user_id, full_name, is_admin)
        values (${companyId}, ${userId}, 'Intruder', true)`;

  test("only a current admin of that company adds or removes them", async () => {
    const { estate, company, colleague } = await setUp();
    const other = await newCompany();
    const second = await addPerson(company, true);
    await change(company, (access) => removeCompanyPerson(access, second.id));
    const { companyId } = company;
    for (const memberId of [colleague.id, second.id, other.memberId, crypto.randomUUID()]) {
      const scope = { companyId, memberId };
      expect((await run(scope, insert(companyId, other.userId))).refused).toBe(
        "company_members_by_admin",
      );
      const remove = sql`update company_members set ended_at = now()
                         where id = ${company.memberId}`;
      expect((await run(scope, remove)).refused).toBe("company_members_by_admin");
    }
    // Another company, a contact, or a person: the policy refuses.
    for (const scope of [
      asCompany(other),
      { estateId: estate.estateId },
      { userId: other.userId },
    ]) {
      expect((await run(scope, insert(companyId, other.userId))).refused).toContain(
        "row-level security",
      );
      const remove = sql`update company_members set ended_at = now()
                         where company_id = ${companyId}`;
      expect(await run(scope, remove)).toMatchObject({ count: 0, refused: null });
    }
  });

  test("nobody removes themselves, and nobody removed comes back", async () => {
    const { company, colleague } = await setUp();
    const set = (id: string, value: ReturnType<typeof sql>) =>
      run(asCompany(company), sql`update company_members set ended_at = ${value} where id = ${id}`);
    expect((await set(company.memberId, sql`now()`)).refused).toBe("company_members_not_self");
    await change(company, (access) => removeCompanyPerson(access, colleague.id));
    expect((await set(colleague.id, sql`null`)).refused).toBe("company_members_ended");
  });

  test("the database fills in who added and ended them, and when", async () => {
    const { company } = await setUp();
    const person = await addPerson(company);
    await run(
      asCompany(company),
      sql`update company_members set ended_at = '2020-01-01' where id = ${person.id}`,
    );
    const { rows } = await run(
      asCompany(company),
      sql`select added_by, ended_by, ended_at > now() - interval '1 minute' as now
          from company_members where id = ${person.id}`,
    );
    expect(rows).toEqual([{ added_by: company.memberId, ended_by: company.memberId, now: true }]);
    for (const column of ["added_by", "ended_by", "is_admin", "full_name", "user_id"]) {
      const name = sql.identifier(column);
      const edit = sql`update company_members set ${name} = ${name}`;
      expect((await run(asCompany(company), edit)).refused).toContain("permission denied");
    }
  });

  test("our staff can't see them, or add one to a company that exists", async () => {
    const company = await newCompany();
    const intruder = testPhone();
    await owner.query("insert into users (phone) values ($1)", [intruder]);
    const asStaff = (query: ReturnType<typeof sql>) =>
      platform.db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.company_id', ${company.companyId}, true)`);
        return tx.execute(query);
      });
    for (const query of [
      sql`select 1 from company_members`,
      sql`insert into company_members (company_id, user_id, full_name, is_admin)
          select ${company.companyId}, id, 'X', true from users limit 1`,
      sql`update management_companies set code = 'AAAA2222'`,
      sql`insert into management_companies (name, code) values ('X', 'AAAA2222')`,
    ]) {
      await expect(asStaff(query)).rejects.toMatchObject({ cause: { code: "42501" } });
    }
    const again = sql`select set_up_company('Test Company', ${company.code}, 'X', ${intruder})`;
    await expect(asStaff(again)).rejects.toMatchObject({
      cause: { constraint: "management_companies_already_set_up" },
    });
  });
});

describe("access to an estate", () => {
  const insert = (values: {
    estate: Estate;
    appointmentId: string;
    company: Company;
    memberId: string;
    personId: string;
  }) => sql`
    insert into company_estate_access (estate_id, appointment_id, company_id, member_id, person_id)
    values (${values.estate.estateId}, ${values.appointmentId}, ${values.company.companyId},
            ${values.memberId}, ${values.personId})`;
  const personOf = async ({ estateId }: Estate, accessId: string) =>
    (
      await run(
        { estateId },
        sql`select person_id as id from company_estate_access where id = ${accessId}`,
      )
    ).rows[0]?.id as string;

  test("the estate can't give or end it", async () => {
    const { estate, company, appointmentId, colleague, accessId } = await setUp();
    const scope = { estateId: estate.estateId };
    const personId = await personOf(estate, accessId);
    const add = insert({ estate, appointmentId, company, memberId: colleague.id, personId });
    expect((await run(scope, add)).refused).toContain('"company_chooses"');
    const finish = sql`update company_estate_access set ended_at = now()`;
    expect(await run(scope, finish)).toMatchObject({ count: 0, refused: null });
  });

  test("nobody is chosen under an ended appointment, or for someone else's estate", async () => {
    const { estate, company, appointmentId, colleague, accessId } = await setUp();
    const personId = await personOf(estate, accessId);
    const row = { estate, appointmentId, company, memberId: colleague.id, personId };
    const other = await setUp();
    // Another company's appointment in the same call.
    const mixed = insert({ ...row, appointmentId: other.appointmentId });
    expect((await run(asCompany(company, estate), mixed)).refused).toBe(
      "company_estate_access_is_current",
    );
    // Another company, working in this estate, for its own person or for ours.
    for (const memberId of [other.company.memberId, colleague.id]) {
      const own = insert({ ...row, company: other.company, memberId });
      expect((await run(asCompany(other.company, estate), own)).refused).toBe(
        "company_estate_access_is_current",
      );
      const ours = insert({ ...row, memberId });
      expect((await run(asCompany(other.company, estate), ours)).refused).toContain(
        '"company_chooses"',
      );
    }
    await end(estate, appointmentId);
    expect((await run(asCompany(company, estate), insert(row))).refused).toBe(
      "company_estate_access_is_current",
    );
  });

  test("needs a current company person, the same user in the estate, and an admin", async () => {
    const { estate, company, appointmentId, colleague, accessId } = await setUp();
    const personId = await personOf(estate, accessId);
    const fresh = await addPerson(company);
    const row = { estate, appointmentId, company, memberId: fresh.id, personId };
    // Whether or not the company is allowed to see that person.
    for (const phone of [fresh.phone, colleague.phone]) {
      const scope = asCompany(company, estate, await userWith(phone));
      expect((await run(scope, insert(row))).refused).toBe("company_estate_access_same_user");
    }
    const notAdmin = {
      estateId: estate.estateId,
      companyId: company.companyId,
      memberId: fresh.id,
    };
    expect((await run(notAdmin, insert(row))).refused).toBe("company_estate_access_by_admin");
    await change(company, (access) => removeCompanyPerson(access, colleague.id));
    const removed = insert({ ...row, memberId: colleague.id });
    expect((await run(asCompany(company, estate), removed)).refused).toBe(
      "company_estate_access_is_current",
    );
  });

  test("ended access stays ended, and nobody is chosen twice", async () => {
    const { estate, company, appointmentId, colleague, accessId } = await setUp();
    const personId = await personOf(estate, accessId);
    const row = { estate, appointmentId, company, memberId: colleague.id, personId };
    const scope = asCompany(company, estate, await userWith(colleague.phone));
    expect((await run(scope, insert(row))).refused).toBe("company_estate_access_one_current");
    await change(company, (access) => endCompanyAccess(access, accessId));
    const back = sql`update company_estate_access set ended_at = null where id = ${accessId}`;
    expect((await run(asCompany(company, estate), back)).refused).toBe(
      "company_estate_access_ended",
    );
  });

  test("a company with no estate chosen can't change any access", async () => {
    const { company, accessId } = await setUp();
    const finish = sql`update company_estate_access set ended_at = now() where id = ${accessId}`;
    expect(await run(asCompany(company), finish)).toMatchObject({ count: 0, refused: null });
  });

  test("works only while all three records are current", async () => {
    const roles = async (estate: Estate, phone: string) =>
      withEstate(
        app.db,
        { ...estate, userId: await userWith(phone) },
        async (access) => access.roles,
      );
    const enders = [
      (s: Awaited<ReturnType<typeof setUp>>) =>
        change(s.company, (access) => endCompanyAccess(access, s.accessId)),
      (s: Awaited<ReturnType<typeof setUp>>) => end(s.estate, s.appointmentId),
      // Straight to the row, so the access row itself stays open.
      (s: Awaited<ReturnType<typeof setUp>>) =>
        run(
          asCompany(s.company),
          sql`update company_members set ended_at = now() where id = ${s.colleague.id}`,
        ),
    ];
    for (const finish of enders) {
      const all = await setUp();
      const { phone } = all.colleague;
      const userId = await userWith(phone);
      expect(await roles(all.estate, phone)).toEqual(["manager"]);
      expect(await listMyEstates(app.db, userId)).toMatchObject([{ roles: ["manager"] }]);
      await finish(all);
      await expect(roles(all.estate, phone)).rejects.toThrow(NoEstateAccess);
      expect(await listMyEstates(app.db, userId)).toEqual([]);
      const seen = await run({ userId }, sql`select 1 from estates`);
      expect(seen.count).toBe(0);
    }
  });
});

describe("history", () => {
  const writeFor =
    (companyId: string) =>
    ({ estateId }: Estate, kind: string, actorId: string) =>
      sql`insert into audit_log (estate_id, actor_kind, actor_id, action, details)
          values (${estateId}, ${kind}, ${actorId}, 'company_access.given',
                  jsonb_build_object('companyId', ${companyId}::text))`;

  test("a company writes only as the admin who is acting", async () => {
    const { estate, company, colleague } = await setUp();
    const scope = asCompany(company, estate);
    const { companyId } = company;
    const write = writeFor(companyId);
    expect((await run(scope, write(estate, "company", company.memberId))).refused).toBeNull();
    for (const [kind, id] of [
      ["company", colleague.id],
      ["person", estate.principalId],
      ["platform", company.memberId],
    ] as const) {
      expect((await run(scope, write(estate, kind, id))).refused).toContain('"app_acts_as_people"');
    }
    // Someone else's id as the acting member.
    const other = await newCompany();
    const mixed = {
      companyId,
      memberId: other.memberId,
      estateId: estate.estateId,
    };
    expect((await run(mixed, write(estate, "company", other.memberId))).refused).toContain(
      '"app_acts_as_people"',
    );
  });

  test("nobody in the estate writes as a company", async () => {
    const { estate, company } = await setUp();
    const scope = { estateId: estate.estateId };
    const write = writeFor(company.companyId);
    expect((await run(scope, write(estate, "company", company.memberId))).refused).toContain(
      '"app_acts_as_people"',
    );
    expect((await run(scope, write(estate, "person", estate.principalId))).refused).toBeNull();
  });
});

describe("a company working inside an estate", () => {
  const open = async () => {
    const all = await setUp();
    const { estateId, principalId, userId } = all.estate;
    const scope = { estateId };
    const home = await run(
      scope,
      sql`insert into homes (estate_id, label) values (${estateId}, 'House 1') returning id`,
    );
    const homeId = home.rows[0]?.id as string;
    const lives = sql`insert into occupancies (estate_id, home_id, person_id, kind, lives_here)
                      values (${estateId}, ${homeId}, ${principalId}, 'owner', true)`;
    expect((await run(scope, lives)).refused).toBeNull();
    const chosenUserId = await userWith(all.colleague.phone);
    const working = asCompany(all.company, all.estate, chosenUserId);
    return { ...all, homeId, contactUser: userId, principalId, working };
  };

  test("reads no homes, roles or history, and only the person it is choosing", async () => {
    const { working, colleague } = await open();
    for (const table of ["homes", "occupancies", "estate_roles", "audit_log"]) {
      expect((await run(working, sql`select 1 from ${sql.identifier(table)}`)).count, table).toBe(
        0,
      );
    }
    const people = await run(working, sql`select phone from estate_people`);
    expect(people.rows).toEqual([{ phone: colleague.phone }]);
  });

  test("gives no role, adds no home or resident, and changes no name", async () => {
    const { working, estate, homeId, principalId, company } = await open();
    const { estateId } = estate;
    const { rows } = await run(working, sql`select id from estate_people`);
    const personId = rows[0]?.id as string;
    for (const add of [
      sql`insert into estate_roles (estate_id, person_id, role)
          values (${estateId}, ${personId}, 'manager')`,
      sql`insert into homes (estate_id, label) values (${estateId}, 'House 2')`,
      sql`insert into occupancies (estate_id, home_id, person_id, kind, lives_here)
          values (${estateId}, ${homeId}, ${personId}, 'tenant', true)`,
      // Someone other than the person being chosen.
      sql`insert into estate_people (estate_id, user_id, full_name, phone)
          values (${estateId}, ${company.userId}, 'X', '+2348011111111')`,
    ]) {
      expect((await run(working, add)).refused).toContain("row-level security");
    }
    for (const edit of [
      sql`update estate_roles set ended_at = now() where person_id = ${principalId}`,
      sql`update homes set label = 'X'`,
      sql`update occupancies set own_ends_at = now()`,
      sql`update estate_people set full_name = 'X'`,
      sql`update estates set name = 'X'`,
    ]) {
      expect(await run(working, edit)).toMatchObject({ count: 0, refused: null });
    }
  });

  test("writes history only about itself, and only where it is appointed", async () => {
    const { working, company, estate, appointmentId } = await open();
    const other = await setUp();
    const write = (estateId: string, companyId: string | null) =>
      sql`insert into audit_log (estate_id, actor_kind, actor_id, action, details)
          values (${estateId}, 'company', ${company.memberId}, 'company_access.given',
                  jsonb_build_object('companyId', ${companyId}::text))`;
    expect((await run(working, write(estate.estateId, company.companyId))).refused).toBeNull();
    for (const about of [other.company.companyId, null]) {
      expect((await run(working, write(estate.estateId, about))).refused).toContain(
        '"app_acts_as_people"',
      );
    }
    const elsewhere = asCompany(company, other.estate);
    expect(
      (await run(elsewhere, write(other.estate.estateId, company.companyId))).refused,
    ).toContain('"app_acts_as_people"');
    await end(estate, appointmentId);
    expect((await run(working, write(estate.estateId, company.companyId))).refused).toContain(
      '"app_acts_as_people"',
    );
  });
});

describe("when a role starts and ends", () => {
  const give = (estate: Estate) => sql`
    insert into estate_roles (estate_id, person_id, role)
    values (${estate.estateId}, ${estate.principalId}, 'committee') returning id`;

  test("given and ended in one transaction, and its start is never the transaction's", async () => {
    const estate = await newEstate();
    await app.db.transaction(async (tx) => {
      await setScope(tx, estate);
      const { rows } = await tx.execute(give(estate));
      const id = rows[0]?.id;
      const ended = await tx.execute(sql`
        update estate_roles set ended_at = now() where id = ${id}
        returning started_at > now() as later, ended_at >= started_at as ordered`);
      expect(ended.rows).toEqual([{ later: true, ordered: true }]);
    });
  });

  test("ended by a request that began before the role was given", async () => {
    const estate = await newEstate();
    await app.db.transaction(async (tx) => {
      await setScope(tx, estate);
      await tx.execute(sql`select now()`);
      const given = await run({ estateId: estate.estateId }, give(estate));
      const ended = await tx.execute(
        sql`update estate_roles set ended_at = now() where id = ${given.rows[0]?.id}`,
      );
      expect(ended.rowCount).toBe(1);
    });
  });

  test("a role given by a request that waited for a replacement belongs to the new company", async () => {
    const { estate, company } = await setUp();
    const later = await newCompany("Later Company");
    await app.db.transaction(async (tx) => {
      // This request starts first and gets its turn second.
      await setScope(tx, estate);
      await tx.execute(sql`select now()`);
      const { rows } = await run(
        { estateId: estate.estateId },
        sql`select id from management_appointments where ended_at is null`,
      );
      await appoint(estate, later, rows[0]?.id as string);
      await tx.execute(give(estate));
    });
    const { roles } = await withEstate(app.db, estate, reviewAccess);
    expect(company.companyId).not.toBe(later.companyId);
    expect(roles).toMatchObject([{ role: "committee", givenUnder: { name: "Later Company" } }]);
  });
});

describe("finding a company by code", () => {
  test("shows only the one whose code is set, and only until the next scope", async () => {
    const company = await newCompany();
    const estate = await newEstate();
    await app.db.transaction(async (tx) => {
      const seen = async () =>
        (await tx.execute(sql`select id from management_companies`)).rows.map(({ id }) => id);
      await setScope(tx, { estateId: estate.estateId });
      expect(await seen()).toEqual([]);
      await tx.execute(sql`select set_config('app.company_code', ${company.code}, true)`);
      expect(await seen()).toEqual([company.companyId]);
      await setScope(tx, { estateId: estate.estateId });
      expect(await seen()).toEqual([]);
    });
  });
});

describe("waiting for a lock", () => {
  /** How many hold this lock, or wait for it. */
  const locks = async (key: "estate_lock_key" | "company_lock_key", id: string, held: boolean) =>
    (
      await owner.query(
        `select count(*)::int as n from pg_locks
         where locktype = 'advisory' and granted = $2
           and ((classid::bigint << 32) | objid::bigint) = ${key}($1)`,
        [id, held],
      )
    ).rows[0].n as number;
  const waitUntil = (key: Parameters<typeof locks>[0], id: string, held: boolean) =>
    vi.waitFor(async () => expect(await locks(key, id, held)).toBeGreaterThan(0));

  test("a request that waited for a replacement sees it, even with the id in capitals", async () => {
    const { estate, appointmentId, colleague } = await setUp();
    const company = await newCompany();
    const userId = await userWith(colleague.phone);
    let save = () => {};
    const saved = new Promise<void>((resolve) => {
      save = resolve;
    });
    const replacing = withEstate(
      app.db,
      estate,
      async (access) => {
        const { code, companyId } = company;
        const input = { code, companyId, currentId: appointmentId, triesKey: Buffer.alloc(32) };
        await appointCompany(access, input);
        await saved;
      },
      { exclusive: true },
    );
    await waitUntil("estate_lock_key", estate.estateId, true);
    const opened = withEstate(
      app.db,
      { userId, estateId: estate.estateId.toUpperCase() },
      async () => "opened",
    ).catch((error) => error);
    await waitUntil("estate_lock_key", estate.estateId, false);
    save();
    await replacing;
    expect(await opened).toBeInstanceOf(NoEstateAccess);
  });

  test("an admin removed while waiting is refused, and nothing is saved", async () => {
    const { company } = await setUp();
    const second = await addPerson(company, true);
    const secondUser = await userWith(second.phone);
    let save = () => {};
    const saved = new Promise<void>((resolve) => {
      save = resolve;
    });
    let removed = () => {};
    const isRemoved = new Promise<void>((resolve) => {
      removed = resolve;
    });
    const removing = change(company, async (access) => {
      await removeCompanyPerson(access, second.id);
      removed();
      await saved;
    });
    await isRemoved;
    const late = withCompany(
      app.db,
      { userId: secondUser, companyId: company.companyId.toUpperCase() },
      (access) => removeCompanyPerson(access, company.memberId),
      { change: true },
    ).catch((error) => error);
    await waitUntil("company_lock_key", company.companyId, false);
    save();
    await removing;
    expect(await late).toBeInstanceOf(NoCompanyAccess);
    await expect(change(company, async () => "still here")).resolves.toBe("still here");
  });
});

test("a company change waits only briefly for a row, from its first look at the person", async () => {
  const company = await newCompany();
  const claim = { userId: company.userId, companyId: company.companyId };
  const limits: unknown[] = [];
  const watched = {
    transaction: (work: Parameters<typeof app.db.transaction>[0]) =>
      app.db.transaction(async (tx) => {
        const answer = await work(tx);
        limits.push((await tx.execute("show lock_timeout")).rows[0]);
        return answer;
      }),
  } as typeof app.db;
  await withCompany(watched, claim, async () => {}, { change: true });
  expect(limits).toEqual([{ lock_timeout: "500ms" }, { lock_timeout: "500ms" }]);
});
