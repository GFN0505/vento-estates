import { testPhone } from "@vento-living/db/testing";
import { lagosDate } from "@vento-living/domain";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { addPerson, askForCode, call, newEstate, origin, sent, signIn } from "./helpers.ts";
import {
  activityBy,
  allActivity,
  changeTable,
  estateDetails,
  memberNow,
  newAdmin,
  newStaff,
  owner,
  type Staff,
  setUpEstate,
  staffCall,
} from "./staff-helpers.ts";

// Odd, repeated, huge and simultaneous use of the internal admin, and what it must not disturb in
// the estate admin. Nothing here changes the default trial or the master switch.

let admin: Staff;
let operations: Staff;
beforeAll(async () => {
  admin = await newAdmin();
  operations = await newStaff(admin, "operations");
});
afterEach(() => {
  vi.useRealTimers();
});

const inDays = (days: number) => lagosDate(new Date(Date.now() + days * 86_400_000));
const codes = (results: { code?: string }[]) => results.map((r) => r.code ?? "done").sort();
const send = (path: string, body: unknown, by = operations, method = "POST") =>
  staffCall(method, path, { ...by, body });
const changeTrial = (id: string, body: object, by = operations) =>
  send(`/estates/${id}/trial`, body, by, "PATCH");
const history = async (who: { token: string; estateId: string }) =>
  (await call("GET", "/estate/audit", who)).body.entries as {
    action: string;
    actorId: string | null;
    actorName: string | null;
  }[];

describe("input that makes no sense", () => {
  const id = crypto.randomUUID();
  const routes: [method: string, path: string][] = [
    ["POST", "/auth/setup/start"],
    ["POST", "/auth/setup/finish"],
    ["POST", "/auth/finish"],
    ["POST", "/estates"],
    ["PATCH", `/estates/${id}/trial`],
    ["POST", `/estates/${id}/electricity`],
    ["PATCH", `/estates/${id}/contact-name`],
    ["POST", "/phones/block"],
    ["POST", "/phones/unblock"],
    ["POST", "/settings/trial"],
    ["POST", "/settings/electricity"],
    ["POST", "/staff"],
    ["PATCH", `/staff/${id}`],
    ["POST", `/staff/${id}/new-link`],
    ["POST", `/staff/${id}/remove`],
  ];

  test.each(routes)("%s %s refuses it, and never breaks", async (method, path) => {
    for (const body of [undefined, null, {}, [], "", 1, { id: "1" }, { extra: true }]) {
      const refused = await staffCall(method, path, { ...admin, body });
      expect([body, refused.status, refused.code]).toEqual([body, 400, "invalid_input"]);
    }
    const huge = await staffCall(method, path, { ...admin, body: { x: "x".repeat(70_000) } });
    expect([huge.status, huge.code]).toEqual([413, "too_large"]);
  });

  test("fields we didn't ask for are refused, not ignored", async () => {
    const details = estateDetails();
    for (const extra of [
      { ...details, trialEndsOn: "2100-01-01" },
      { ...details, electricityOn: true },
      { ...details, contact: { ...details.contact, role: "manager" } },
    ]) {
      expect((await send("/estates", extra)).code).toBe("invalid_input");
    }
    const person = { id: details.id, fullName: "Extra", role: "support", invitedBy: admin.id };
    expect((await send("/staff", person, admin)).code).toBe("invalid_input");
  });

  test("names can be 120 letters long and no longer", async () => {
    const details = estateDetails();
    for (const long of [
      { name: "x".repeat(121) },
      { contact: { ...details.contact, fullName: "x".repeat(121) } },
      { name: "A\u0000B" },
      { contact: { ...details.contact, fullName: "\u200b" } },
    ]) {
      expect((await send("/estates", { ...details, ...long })).code).toBe("invalid_input");
    }
    const most = { ...details, name: "Ọ".repeat(120) };
    expect((await send("/estates", most)).body.estate.name).toBe("Ọ".repeat(120));
  });

  test("dates that don't exist or are far away are refused", async () => {
    const estate = await setUpEstate(operations);
    const good = { previousEndsOn: estate.trial.endsOn, reason: "our_mistake" };
    for (const endsOn of [
      "2027-02-30",
      "",
      null,
      "2200-01-01",
      "2100-01-01T00:00:00Z",
      "1/2/2100",
    ]) {
      expect([endsOn, (await changeTrial(estate.id, { ...good, endsOn })).code]).toEqual([
        endsOn,
        "invalid_input",
      ]);
    }
  });
});

describe("one estate's trial", () => {
  test("can end today until midnight in Lagos, and not a moment later", async () => {
    const estate = await setUpEstate(operations);
    const last = inDays(5);
    const body = { endsOn: last, previousEndsOn: estate.trial.endsOn, reason: "agreed_change" };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(`${last}T23:00:00.000Z`);
    expect((await changeTrial(estate.id, body)).code).toBe("date_passed");
    vi.setSystemTime(`${last}T22:59:59.999Z`);
    expect((await changeTrial(estate.id, body)).body.estate.trial.endsOn).toBe(last);
  });

  test("a double tap, or the date it already has, adds nothing to the history", async () => {
    const staff = await newStaff(admin, "operations");
    const estate = await setUpEstate(staff);
    const same = { previousEndsOn: estate.trial.endsOn, reason: "our_mistake" };
    const unchanged = await changeTrial(estate.id, { ...same, endsOn: estate.trial.endsOn }, staff);
    expect(unchanged.status).toBe(200);
    const body = { ...same, endsOn: inDays(70) };
    const both = await Promise.all([1, 2].map(() => changeTrial(estate.id, body, staff)));
    expect(codes(both)).toEqual(["changed", "done"]);
    const entries = (await activityBy(staff)).map(({ action }) => action);
    expect(entries).toEqual(["trial.changed", "estate.created", "staff.passkey_set_up"]);
  });
});

describe("setting up estates at the same moment", () => {
  test("one id with two different contacts: one estate, one contact, one refusal", async () => {
    for (let round = 0; round < 5; round++) {
      const first = estateDetails();
      const second = { ...first, contact: { fullName: "Other Contact", phone: testPhone() } };
      const results = await Promise.all([send("/estates", first), send("/estates", second, admin)]);
      expect(codes(results)).toEqual(["already_set_up", "done"]);
      const [winner, loser] = results[0]?.status === 201 ? [first, second] : [second, first];
      const token = await signIn(winner.contact.phone);
      const { people } = (await call("GET", "/estate/people", { token, estateId: first.id })).body;
      expect(people.map((p: { fullName: string }) => p.fullName)).toEqual([
        winner.contact.fullName,
      ]);
      // The refused one left nothing behind, not even the phone number.
      const { rows } = await owner.query("select 1 from users where phone = $1", [
        loser.contact.phone,
      ]);
      expect(rows).toEqual([]);
    }
  });

  test("several estates for one new contact all work, with one sign-in", async () => {
    const phone = testPhone();
    const results = await Promise.all(
      Array.from({ length: 6 }, () => {
        const details = estateDetails();
        return send("/estates", { ...details, contact: { ...details.contact, phone } });
      }),
    );
    expect(results.map(({ status }) => status)).toEqual(Array(6).fill(201));
    const { body } = await call("GET", "/me/estates", { token: await signIn(phone) });
    expect(body.estates).toHaveLength(6);
  });

  test("a number blocked while it is being set up stays blocked", async () => {
    for (let round = 0; round < 5; round++) {
      const details = estateDetails();
      const { phone } = details.contact;
      const [made, blocked] = await Promise.all([
        send("/estates", details),
        send("/phones/block", { phone, reason: "suspicious_use" }),
      ]);
      expect([made.status, blocked.status]).toEqual([201, 204]);
      await call("POST", "/auth/code", { body: { phone } });
      expect(sent.has(phone)).toBe(false);
    }
  });

  test("a repeat after the trial changed shows the estate as it is, and resets nothing", async () => {
    const details = estateDetails();
    const estate = await setUpEstate(operations, details);
    const body = { endsOn: inDays(80), previousEndsOn: estate.trial.endsOn, reason: "our_mistake" };
    expect((await changeTrial(estate.id, body)).status).toBe(200);
    const again = await send("/estates", details);
    expect(again).toMatchObject({
      status: 201,
      body: { estate: { trial: { endsOn: inDays(80) } } },
    });
  });
});

describe("blocking a phone number", () => {
  const block = (phone: string, by = operations) =>
    send("/phones/block", { phone, reason: "number_changed_hands" }, by);
  const unblock = (phone: string, by = operations) => send("/phones/unblock", { phone }, by);

  test("stops every session of theirs, in the browser too, however it is typed", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const web = await call("POST", "/auth/verify", {
      body: await askForCode(manager.phone, "web"),
      headers: { origin },
    });
    const cookie = web.headers.get("set-cookie")?.split(";")[0] ?? "";
    const tries = () =>
      Promise.all([
        call("GET", "/estate", manager),
        call("GET", "/estate", { estateId: manager.estateId, headers: { cookie } }),
        call("GET", "/estate", contact),
      ]);
    expect((await tries()).map(({ status }) => status)).toEqual([200, 200, 200]);
    const local = ` 0${manager.phone.slice(4, 7)} ${manager.phone.slice(7, 10)}-${manager.phone.slice(10)} `;
    expect((await block(local)).status).toBe(204);
    expect((await tries()).map(({ status }) => status)).toEqual([401, 401, 200]);
  });

  test("a blocked number can still be a contact, who signs in once it is unblocked", async () => {
    const details = estateDetails();
    const { phone } = details.contact;
    await block(phone);
    await setUpEstate(operations, details);
    await call("POST", "/auth/code", { body: { phone } });
    expect(sent.has(phone)).toBe(false);
    await unblock(phone);
    const who = { estateId: details.id, token: await signIn(phone) };
    expect((await call("GET", "/estate", who)).status).toBe(200);
  });

  test("a code sent before the block never works, even if first tried after unblocking", async () => {
    const { phone } = await newEstate();
    const code = await askForCode(phone);
    await block(phone);
    await unblock(phone);
    expect((await call("POST", "/auth/verify", { body: code })).status).toBe(401);
    await signIn(phone);
  });

  test("unblocking is logged once, and not for a number that wasn't blocked", async () => {
    const staff = await newStaff(admin, "operations");
    const phone = testPhone();
    await unblock(phone, staff);
    await block(phone, staff);
    await Promise.all([unblock(phone, staff), unblock(phone, staff), unblock(phone, staff)]);
    expect((await activityBy(staff)).map(({ action }) => action)).toEqual([
      "phone.unblocked",
      "phone.blocked",
      "staff.passkey_set_up",
    ]);
  });

  test("blocks and unblocks all at once never break, and the log takes turns", async () => {
    const staff = await newStaff(admin, "operations");
    const phone = testPhone();
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => (i % 2 ? unblock : block)(phone, staff)),
    );
    expect(results.every(({ status }) => status === 204)).toBe(true);
    const log = (await activityBy(staff)).map(({ action }) => action).slice(0, -1);
    expect(log.filter((action, i) => action === log[i + 1])).toEqual([]);
  });
});

test("two corrections of the contact's name at once: one wins, and each is accounted for", async () => {
  const estate = await setUpEstate(operations);
  const correct = (fullName: string, by: Staff) =>
    send(
      `/estates/${estate.id}/contact-name`,
      { previousName: "Owner Contact", fullName },
      by,
      "PATCH",
    );
  const results = await Promise.all([correct("Ada Obi", operations), correct("Bola Ade", admin)]);
  expect(codes(results)).toEqual(["done", "name_differs"]);
  const about = (await allActivity(admin)).filter((entry) => entry.estate?.id === estate.id);
  expect(about.map(({ action }) => action).sort()).toEqual([
    "estate.created",
    "person.rename_refused",
    "person.renamed",
  ]);
});

test("someone removed while working is refused everywhere, and their work so far is whole", async () => {
  const staff = await newStaff(admin, "operations");
  const { version } = await memberNow(admin, staff.id);
  const all = Array.from({ length: 6 }, () => estateDetails());
  const [removed, ...made] = await Promise.all([
    send(`/staff/${staff.id}/remove`, { version }, admin),
    ...all.map((details) => send("/estates", details, staff)),
  ]);
  expect(removed.status).toBe(200);
  for (const [index, { status }] of made.entries()) {
    expect([201, 401]).toContain(status);
    const found = await staffCall("GET", `/estates/${all[index]?.id}`, admin);
    expect(found.status).toBe(status === 201 ? 200 : 404);
  }
  const done = made.filter(({ status }) => status === 201).length;
  const log = await activityBy(staff);
  expect(log.filter(({ action }) => action === "estate.created")).toHaveLength(done);
  for (const path of ["/me", "/estates", "/settings", "/staff", "/activity"]) {
    expect((await staffCall("GET", path, staff)).status).toBe(401);
  }
});

describe("the estate admin", () => {
  /** An owner who lives in a new home and has no role. */
  async function newResident(by: { estateId: string; token: string }) {
    const homes = await call("POST", "/estate/homes", { ...by, body: { labels: ["House 1"] } });
    const phone = testPhone();
    const added = await call("POST", `/estate/homes/${homes.body.homes[0].id}/occupancies`, {
      ...by,
      body: {
        version: 1,
        kind: "owner",
        livesHere: true,
        person: { fullName: "A Resident", phone },
      },
    });
    expect(added.status).toBe(201);
    return { estateId: by.estateId, token: await signIn(phone) };
  }

  test("a resident opens the estate without its trial, and no staff route", async () => {
    const manager = await addPerson(await newEstate(), "manager");
    const resident = await newResident(manager);
    const { status, body } = await call("GET", "/estate", resident);
    expect([status, body.estate.trialEndsOn, body.estate.roles]).toEqual([200, null, []]);
    for (const path of ["/me", "/estates", "/settings", "/staff", "/activity"]) {
      const cookie = `__Host-vento_staff=${resident.token}`;
      expect((await staffCall("GET", path, { cookie })).status).toBe(401);
    }
  });

  test("renaming the estate still works, and its answer includes the trial", async () => {
    const manager = await addPerson(await newEstate(), "manager");
    // Another file changes the default length for everyone, so compare with what this one got.
    const { trialEndsOn } = (await call("GET", "/estate", manager)).body.estate;
    expect(trialEndsOn > inDays(0)).toBe(true);
    const renamed = await call("PATCH", "/estate", { ...manager, body: { name: "New Court" } });
    expect(renamed.body.estate).toMatchObject({ name: "New Court", trialEndsOn });
  });

  test("history still shows our entries from before staff were named", async () => {
    const contact = await newEstate();
    // As written before migration 0005. The rule against it doesn't touch rows already there.
    await changeTable(async () => {
      await owner.query("alter table audit_log no force row level security");
      await owner.query("alter table audit_log drop constraint audit_log_names_someone");
      await owner.query(
        "insert into audit_log (estate_id, actor_kind, action) values ($1, 'platform', 'estate.created')",
        [contact.estateId],
      );
      await owner.query(`alter table audit_log add constraint audit_log_names_someone
                         check (actor_id is not null) not valid`);
      await owner.query("alter table audit_log force row level security");
    });
    expect((await history(contact))[0]).toMatchObject({
      action: "estate.created",
      actorId: null,
      actorName: null,
    });
  });
});
