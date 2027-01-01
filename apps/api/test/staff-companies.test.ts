import type { AddCompanyBody, CompanyAccount } from "@vento-living/contracts";
import { testPhone } from "@vento-living/db/testing";
import { normaliseCompanyCode, staffRoles } from "@vento-living/domain";
import { beforeAll, describe, expect, test } from "vitest";
import { newCompanyCode } from "../src/secrets.ts";
import { mine, newCompany, peopleOf } from "./company-helpers.ts";
import { call, signIn } from "./helpers.ts";
import {
  activityBy,
  allActivity,
  changeTable,
  newAdmin,
  newStaff,
  owner,
  type Staff,
  staffCall,
} from "./staff-helpers.ts";

let admin: Staff;
let operations: Staff;
beforeAll(async () => {
  admin = await newAdmin();
  operations = await newStaff(admin, "operations");
});

const details = (): AddCompanyBody => ({
  id: crypto.randomUUID(),
  name: "Prime Managers",
  admin: { fullName: "First Company Admin", phone: testPhone() },
});
const add = (by: Staff, body: object) => staffCall("POST", "/companies", { ...by, body });

describe("adding a company", () => {
  test("gives a code, and its first admin can sign in", async () => {
    const body = details();
    const added = await add(operations, body);
    expect(added.status).toBe(201);
    const company = added.body.company as CompanyAccount;
    expect(company).toEqual({
      id: body.id,
      name: body.name,
      code: expect.any(String),
      createdAt: expect.any(String),
    });
    expect(normaliseCompanyCode(company.code)).toBe(company.code);
    const token = await signIn(body.admin.phone);
    expect(await mine({ token })).toEqual({
      estates: [],
      companies: [{ id: body.id, name: body.name }],
    });
    const people = (await call("GET", `/companies/${body.id}/people`, { token })).body.people;
    expect(people).toMatchObject([{ fullName: "First Company Admin", isAdmin: true }]);
    expect((await allActivity(admin)).find((e) => e.company?.id === body.id)).toMatchObject({
      action: "company.created",
      staffId: operations.id,
      company: { id: body.id, name: body.name },
      estate: null,
      member: null,
      details: {},
    });
  });

  test("double taps and repeats, even in capitals, make one company with one code", async () => {
    const staff = await newStaff(admin, "operations");
    const body = details();
    const both = await Promise.all([
      add(staff, body),
      add(staff, { ...body, id: body.id.toUpperCase() }),
    ]);
    for (const result of [...both, await add(staff, body)]) {
      expect(result.status).toBe(201);
      expect(result.body).toEqual(both[0]?.body);
    }
    const entries = await activityBy(staff);
    expect(entries.filter(({ action }) => action === "company.created")).toHaveLength(1);
  });

  test("a repeat with other details, by someone else, or after an hour is refused alike", async () => {
    const body = details();
    await add(operations, body);
    const answers = [];
    for (const other of [
      { admin: { ...body.admin, phone: testPhone() } },
      { admin: { ...body.admin, fullName: "Someone Else" } },
      { name: "Other Managers" },
    ]) {
      answers.push(await add(operations, { ...body, ...other }));
    }
    answers.push(await add(admin, body));
    await changeTable(async () => {
      await owner.query(
        "alter table platform_activity disable trigger platform_activity_append_only",
      );
      await owner.query(
        "update platform_activity set created_at = created_at - interval '61 minutes' where target_id = $1",
        [body.id],
      );
      await owner.query(
        "alter table platform_activity enable trigger platform_activity_append_only",
      );
    });
    answers.push(await add(operations, body));
    for (const { status, code, body: answer } of answers) {
      expect([status, code, answer.error.message]).toEqual([
        409,
        "already_set_up",
        "This is already set up, with different details.",
      ]);
    }
  });

  test("can't add an admin to a company that is already there", async () => {
    const company = await newCompany();
    const body = { ...details(), id: company.id, name: company.name };
    expect(await add(operations, body)).toMatchObject({ status: 409, code: "already_set_up" });
    expect(await peopleOf(company)).toHaveLength(1);
  });

  test("bad details are refused, and support and finance can't add one", async () => {
    for (const other of [{ name: "" }, { id: "x" }, { code: "ABCD2345" }, { admin: {} }]) {
      const refused = await add(operations, { ...details(), ...other });
      expect(refused).toMatchObject({ status: 400, code: "invalid_input" });
    }
    for (const role of staffRoles.filter((one) => one === "support" || one === "finance")) {
      const staff = await newStaff(admin, role);
      expect(await add(staff, details())).toMatchObject({ status: 403, code: "not_allowed" });
      expect((await staffCall("GET", "/companies", staff)).status).toBe(200);
    }
  });
});

test("the list shows names and codes, in name order, and nothing about people or estates", async () => {
  for (const name of ["zebra managers", "Apple Managers"]) {
    await add(operations, { ...details(), name });
  }
  const { companies } = (await staffCall("GET", "/companies", operations)).body as {
    companies: CompanyAccount[];
  };
  const names = companies.map(({ name }) => name.toLowerCase());
  expect(names.indexOf("apple managers")).toBeLessThan(names.indexOf("zebra managers"));
  for (const company of companies) {
    expect(Object.keys(company).sort()).toEqual(["code", "createdAt", "id", "name"]);
  }
});

test("Activity and its records never hold a name, phone number or code", async () => {
  const body = details();
  const { code } = (await add(operations, body)).body.company;
  const { rows } = await owner.query("select * from platform_activity where target_id = $1", [
    body.id,
  ]);
  expect(rows).toHaveLength(1);
  for (const secret of [body.name, body.admin.fullName, body.admin.phone, code]) {
    expect(JSON.stringify(rows)).not.toContain(secret);
  }
});

test("codes are well formed and don't repeat", () => {
  const made = Array.from({ length: 2000 }, newCompanyCode);
  expect(new Set(made).size).toBe(made.length);
  for (const code of made) expect(normaliseCompanyCode(code)).toBe(code);
});
