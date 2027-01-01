import type { SettingsAnswer } from "@vento-living/contracts";
import { testPhone } from "@vento-living/db/testing";
import { lagosDate, type StaffRole, staffRoles, tidyText } from "@vento-living/domain";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { addPerson, askForCode, call, newEstate, sent, signIn } from "./helpers.ts";
import {
  activityBy,
  allActivity,
  changeTable,
  estateDetails,
  newAdmin,
  newStaff,
  owner,
  type Staff,
  setUpEstate,
  staffCall,
} from "./staff-helpers.ts";

// Changes to the default trial and the master switch are seen by every test, so they all live in
// this file, where tests run one after the other.

let admin: Staff;
let operations: Staff;
beforeAll(async () => {
  admin = await newAdmin();
  operations = await newStaff(admin, "operations");
});

const inDays = (days: number) => lagosDate(new Date(Date.now() + days * 86_400_000));
const account = async (id: string) =>
  (await staffCall("GET", `/estates/${id}`, operations)).body.estate;
const history = async (who: { token: string; estateId: string }) => {
  const { status, body } = await call("GET", "/estate/audit", who);
  expect(status).toBe(200);
  return body.entries as { action: string; details: object }[];
};
const actions = (entries: { action: string }[]) => entries.map(({ action }) => action);
const codes = (results: { code?: string }[]) => results.map((r) => r.code ?? "done").sort();
const contactOf = async (estate: Awaited<ReturnType<typeof setUpEstate>>) => ({
  estateId: estate.id,
  phone: estate.contact.phone,
  token: await signIn(estate.contact.phone),
});

describe("setting up an estate", () => {
  test("its contact can then sign in and add a manager", async () => {
    const estate = await setUpEstate(operations);
    expect(estate).toMatchObject({
      name: "Palm Court",
      state: "Lagos",
      managementType: "association",
      trial: { startsOn: inDays(0), endsOn: inDays(29) },
      electricity: { switchedOn: false, isOn: false },
    });
    const contact = await contactOf(estate);
    const manager = await addPerson(contact, "manager");
    expect((await call("GET", "/estate", manager)).body.estate).toMatchObject({
      name: "Palm Court",
      trialEndsOn: inDays(29),
    });
    const entries = await history(contact);
    expect(entries.slice(1)).toMatchObject([
      { action: "role.given", actorId: null, actorName: null, personName: "Owner Contact" },
      { action: "estate.created", actorId: null, actorName: null },
    ]);
    expect(JSON.stringify(entries)).not.toContain(operations.id);
    expect((await allActivity(admin)).find((e) => e.estate?.id === estate.id)).toMatchObject({
      action: "estate.created",
      staffId: operations.id,
      staffName: operations.fullName,
      estate: { id: estate.id, name: "Palm Court" },
      member: null,
      details: {},
    });
  });

  test("double taps and repeats, even in capitals, make one estate", async () => {
    const staff = await newStaff(admin, "operations");
    const details = estateDetails();
    const send = (id: string) =>
      staffCall("POST", "/estates", { ...staff, body: { ...details, id } });
    const both = await Promise.all([send(details.id), send(details.id.toUpperCase())]);
    const later = await send(details.id);
    for (const result of [...both, later]) {
      expect(result.status).toBe(201);
      expect(result.body).toEqual(both[0]?.body);
    }
    const contact = { estateId: details.id, token: await signIn(details.contact.phone) };
    expect(actions(await history(contact))).toEqual(["role.given", "estate.created"]);
    expect(actions(await activityBy(staff))).toEqual(["estate.created", "staff.passkey_set_up"]);
  });

  test("a repeat with anything different is refused, so a wrong phone can't look fixed", async () => {
    const details = estateDetails();
    await setUpEstate(operations, details);
    const { contact } = details;
    for (const other of [
      { contact: { ...contact, phone: testPhone() } },
      { contact: { ...contact, fullName: "Someone Else" } },
      { name: "Other Court" },
      { state: "Ogun" },
      { managementType: "manager" },
    ]) {
      const again = await staffCall("POST", "/estates", {
        ...operations,
        body: { ...details, ...other },
      });
      expect(again).toMatchObject({ status: 409, code: "already_set_up" });
    }
  });

  test("only whoever set it up can repeat it, so others can't check guesses", async () => {
    const details = estateDetails();
    await setUpEstate(operations, details);
    const wrong = { ...details, contact: { ...details.contact, phone: testPhone() } };
    const answers = [];
    for (const body of [details, wrong]) {
      const {
        status,
        code,
        body: answer,
      } = await staffCall("POST", "/estates", {
        ...admin,
        body,
      });
      answers.push([status, code, answer.error.message]);
    }
    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]?.slice(0, 2)).toEqual([409, "already_set_up"]);
    expect((await staffCall("POST", "/estates", { ...operations, body: details })).status).toBe(
      201,
    );
  });

  /** As if this estate had been set up that long ago. */
  const setUpEarlier = async (id: string, ago: string) => {
    // Activity can't change, even for its owner, so lift that for one transaction.
    const { rowCount } = await changeTable(async () => {
      await owner.query(
        "alter table platform_activity disable trigger platform_activity_append_only",
      );
      const changed = await owner.query(
        `update platform_activity set created_at = created_at - $2::interval
       where about_estate_id = $1`,
        [id, ago],
      );
      await owner.query(
        "alter table platform_activity enable trigger platform_activity_append_only",
      );
      return changed;
    });
    expect(rowCount).toBe(1);
  };
  const answersTo = async (bodies: object[]) => {
    const answers = [];
    for (const body of bodies) {
      const {
        status,
        code,
        body: answer,
      } = await staffCall("POST", "/estates", {
        ...operations,
        body,
      });
      answers.push([status, code, answer.error?.message]);
    }
    return answers;
  };

  test("a repeat works for an hour, and after that says nothing about the contact", async () => {
    const details = estateDetails();
    await setUpEstate(operations, details);
    await setUpEarlier(details.id, "59 minutes");
    expect((await answersTo([details]))[0]?.[0]).toBe(201);
    await setUpEarlier(details.id, "2 minutes");
    const wrong = { ...details, contact: { ...details.contact, fullName: "Ada Obi" } };
    const [right, guess] = await answersTo([details, wrong]);
    expect(right).toEqual(guess);
    expect(right?.slice(0, 2)).toEqual([409, "already_set_up"]);
  });

  test("once the contact's name is corrected, a repeat can't check the new one", async () => {
    const details = estateDetails();
    await setUpEstate(operations, details);
    const corrected = await staffCall("PATCH", `/estates/${details.id}/contact-name`, {
      ...admin,
      body: { previousName: "Owner Contact", fullName: "Ada Obi" },
    });
    expect(corrected.status).toBe(204);
    const named = (fullName: string) => ({ ...details, contact: { ...details.contact, fullName } });
    const answers = await answersTo([details, named("Ada Obi"), named("Someone Else")]);
    expect(new Set(answers.map((answer) => answer.join())).size).toBe(1);
    expect(answers[0]?.slice(0, 2)).toEqual([409, "already_set_up"]);
  });

  test("the contact may already belong to another estate, and nobody is told", async () => {
    const phone = testPhone();
    const details = () => {
      const made = estateDetails();
      return { ...made, contact: { ...made.contact, phone } };
    };
    const [first, second] = [
      await setUpEstate(operations, details()),
      await setUpEstate(operations, details()),
    ];
    expect(Object.keys(first)).toEqual(Object.keys(second));
    const { body } = await call("GET", "/me/estates", { token: await signIn(phone) });
    expect(body.estates).toHaveLength(2);
  });

  test("bad details are refused with a clear message", async () => {
    const details = estateDetails();
    const messageFor = async (change: object) => {
      const body = { ...details, ...change };
      return (await staffCall("POST", "/estates", { ...operations, body })).body.error.message;
    };
    expect(await messageFor({ state: "Nowhere" })).toBe("Choose a state.");
    expect(await messageFor({ contact: { fullName: "Ada", phone: "12" } })).toBe(
      "Enter a valid phone number.",
    );
    expect(await messageFor({ name: " " })).toBe("Enter a name.");
    expect((await staffCall("GET", `/estates/${details.id}`, operations)).code).toBe("not_found");
  });

  test("the list shows account status and nothing about people", async () => {
    const estate = await setUpEstate(operations);
    const { body } = await staffCall("GET", "/estates", operations);
    const { contact, ...expected } = estate;
    const found = body.estates.find((e: { id: string }) => e.id === estate.id);
    expect(found).toEqual(expected);
    expect(JSON.stringify(body)).not.toContain(contact.phone);
  });
});

describe("one estate's trial", () => {
  const changeTrial = (id: string, body: object, by = operations) =>
    staffCall("PATCH", `/estates/${id}/trial`, { ...by, body });

  test("changes with a reason, which the estate sees from Platform staff", async () => {
    const estate = await setUpEstate(operations);
    const body = { endsOn: inDays(60), previousEndsOn: inDays(29), reason: "estate_asked" };
    const changed = await changeTrial(estate.id.toUpperCase(), body);
    expect(changed.body.estate.trial).toEqual({ startsOn: inDays(0), endsOn: inDays(60) });
    const contact = await contactOf(estate);
    expect((await call("GET", "/estate", contact)).body.estate.trialEndsOn).toBe(inDays(60));
    const answer = await call("GET", "/estate/audit", contact);
    const details = { from: inDays(29), to: inDays(60), reason: "estate_asked" };
    expect(answer.body.entries[0]).toMatchObject({
      action: "trial.changed",
      actorId: null,
      actorName: null,
      details,
    });
    for (const secret of [operations.id, operations.fullName]) {
      expect(JSON.stringify(answer.body)).not.toContain(secret);
    }
    expect((await allActivity(admin)).find((e) => e.estate?.id === estate.id)).toMatchObject({
      action: "trial.changed",
      staffName: operations.fullName,
      details,
    });
  });

  test("is refused without a listed reason, for a day that has passed, or when out of date", async () => {
    const estate = await setUpEstate(operations);
    const good = { endsOn: inDays(60), previousEndsOn: inDays(29), reason: "our_mistake" };
    const { reason: _reason, ...unexplained } = good;
    expect((await changeTrial(estate.id, unexplained)).code).toBe("invalid_input");
    expect((await changeTrial(estate.id, { ...good, reason: "Ada asked" })).code).toBe(
      "invalid_input",
    );
    expect((await changeTrial(estate.id, { ...good, endsOn: inDays(-1) })).code).toBe(
      "date_passed",
    );
    expect((await changeTrial(estate.id, { ...good, previousEndsOn: inDays(5) })).code).toBe(
      "changed",
    );
    expect((await changeTrial(crypto.randomUUID(), good)).code).toBe("not_found");
    expect((await account(estate.id)).trial.endsOn).toBe(inDays(29));
    expect(await changeTrial(estate.id, { ...good, endsOn: inDays(0) })).toMatchObject({
      status: 200,
    });
  });

  test("two changes at once: the second is told to look again", async () => {
    const estate = await setUpEstate(operations);
    const body = { previousEndsOn: inDays(29), reason: "agreed_change" };
    const results = await Promise.all([
      changeTrial(estate.id, { ...body, endsOn: inDays(40) }),
      changeTrial(estate.id, { ...body, endsOn: inDays(50) }, admin),
    ]);
    expect(codes(results)).toEqual(["changed", "done"]);
    expect(actions(await history(await contactOf(estate)))).toEqual([
      "trial.changed",
      "role.given",
      "estate.created",
    ]);
  });

  test("its end shows to the contact, managers and committee, and to nobody else", async () => {
    const contact = await newEstate();
    const manager = await addPerson(contact, "manager");
    const shown = [];
    for (const who of [
      contact,
      manager,
      await addPerson(contact, "committee"),
      await addPerson(manager, "staff"),
      await addPerson(manager, "guard"),
    ]) {
      shown.push((await call("GET", "/estate", who)).body.estate.trialEndsOn !== null);
    }
    expect(shown).toEqual([true, true, true, false, false]);
  });
});

describe("the contact's name", () => {
  const correct = (id: string, previousName: string, fullName: string, by = operations) =>
    staffCall("PATCH", `/estates/${id}/contact-name`, {
      ...by,
      body: { previousName, fullName },
    });

  test("changes only when given as it is now, and both histories show it", async () => {
    const estate = await setUpEstate(operations);
    const contact = await contactOf(estate);
    const manager = await addPerson(contact, "manager");
    for (const wrong of ["owner contact", "A manager", ""]) {
      expect((await correct(estate.id, wrong, "Ada Obi")).code).toBe("name_differs");
    }
    expect((await correct(estate.id, "Owner Contact", "Ada Obi")).status).toBe(204);
    expect((await correct(estate.id, "Owner Contact", "Ada Obi")).code).toBe("name_differs");
    const entries = await history(manager);
    expect(actions(entries).filter((action) => action === "person.renamed")).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actorName: null, actorId: null, personName: "Ada Obi" });
    const mine = (await allActivity(admin)).filter((e) => e.estate?.id === estate.id);
    expect(new Set(mine.map(({ staffName }) => staffName))).toEqual(new Set([operations.fullName]));
    expect(actions(mine)).toEqual([
      "person.rename_refused",
      "person.renamed",
      ...Array(3).fill("person.rename_refused"),
      "estate.created",
    ]);
    const { people } = (await call("GET", "/estate/people", contact)).body;
    expect(people.map((p: { fullName: string }) => p.fullName).sort()).toEqual([
      "A manager",
      "Ada Obi",
    ]);
  });

  test("twice at once is recorded once", async () => {
    const estate = await setUpEstate(operations);
    const results = await Promise.all(
      [1, 2].map(() => correct(estate.id, "Owner Contact", "Ada Obi")),
    );
    expect(codes(results)).toEqual(["done", "name_differs"]);
    expect(actions(await history(await contactOf(estate)))).toEqual([
      "person.renamed",
      "role.given",
      "estate.created",
    ]);
  });

  test("the same name again is refused, right or wrong, so it can't check a guess", async () => {
    const staff = await newStaff(admin, "operations");
    const estate = await setUpEstate(staff);
    const answers = [];
    for (const name of ["Owner Contact", " Owner\u200b  Contact ", "Someone Else"]) {
      const { status, body } = await correct(estate.id, name, tidyText(name), staff);
      answers.push([status, body.error.code, body.error.message]);
    }
    expect(answers).toEqual(
      Array(3).fill([400, "invalid_input", "The new name is the same as the old one."]),
    );
    expect(actions(await activityBy(staff))).toEqual(["estate.created", "staff.passkey_set_up"]);
  });

  test("spaces, accents and invisible characters don't matter, and capitals do", async () => {
    const details = estateDetails();
    details.contact.fullName = "Zoë Ọ̀ṣun".normalize("NFC");
    const estate = await setUpEstate(operations, details);
    expect((await correct(estate.id, "zoë Ọ̀ṣun", "Ada Obi")).code).toBe("name_differs");
    const typed = ` Zo\u200be\u0308   ${"Ọ̀ṣun".normalize("NFD")}\u2060`;
    expect((await correct(estate.id, typed, "Ada Obi")).status).toBe(204);

    // As saved before names were tidied.
    await owner.query("begin");
    await owner.query("select set_config('app.estate_id', $1, true)", [estate.id]);
    const { rowCount } = await owner.query("update estate_people set full_name = $1", [
      `Ada\u200b  ${"Ọbí".normalize("NFD")} `,
    ]);
    await owner.query("commit");
    expect(rowCount).toBe(1);
    expect((await correct(estate.id, "Ada Ọbí", "Bola Ade")).status).toBe(204);
    const { people } = (await call("GET", "/estate/people", await contactOf(estate))).body;
    expect(people[0].fullName).toBe("Bola Ade");
  });

  test("a wrong name is recorded for us, and ten in an hour is the limit for one person", async () => {
    const [staff, other] = [
      await newStaff(admin, "operations"),
      await newStaff(admin, "operations"),
    ];
    const estate = await setUpEstate(operations);
    const guesses = await Promise.all(
      Array.from({ length: 14 }, (_, i) => correct(estate.id, `Guess ${i}`, "Ada Obi", staff)),
    );
    expect(guesses.filter((r) => r.status === 409 && r.code === "name_differs")).toHaveLength(10);
    expect(guesses.filter((r) => r.status === 429 && r.code === "too_many_tries")).toHaveLength(4);
    // Even the right name has to wait, or the limit would only slow down the last guess.
    expect((await correct(estate.id, "Owner Contact", "Ada Obi", staff)).code).toBe(
      "too_many_tries",
    );
    const mine = (await allActivity(admin)).filter(({ staffId }) => staffId === staff.id);
    expect(mine.filter(({ action }) => action === "person.rename_refused")).toHaveLength(10);
    expect(mine[0]).toMatchObject({
      action: "person.rename_refused",
      staffName: staff.fullName,
      estate: { id: estate.id, name: "Palm Court" },
      member: null,
      details: {},
    });
    expect(JSON.stringify(mine)).not.toContain("Guess");
    expect((await correct(estate.id, "Owner Contact", "Ada Obi", other)).status).toBe(204);
    expect(actions(await history(await contactOf(estate)))).toEqual([
      "person.renamed",
      "role.given",
      "estate.created",
    ]);
  });

  test("an estate that doesn't exist is not found", async () => {
    expect((await correct(crypto.randomUUID(), "A", "B")).code).toBe("not_found");
  });
});

describe("blocking a phone number", () => {
  const block = (phone: string, by = operations) =>
    staffCall("POST", "/phones/block", { ...by, body: { phone, reason: "lost_phone" } });
  const unblock = (phone: string) =>
    staffCall("POST", "/phones/unblock", { ...operations, body: { phone } });

  test("ends its sessions, sends no more codes, and unblocking brings nothing back", async () => {
    const { token, phone, estateId } = await newEstate();
    const code = await askForCode(phone);
    expect((await block(phone)).status).toBe(204);
    expect((await call("GET", "/estate", { token, estateId })).status).toBe(401);
    sent.delete(phone);
    const asked = await call("POST", "/auth/code", { body: { phone } });
    expect([asked.status, sent.has(phone)]).toEqual([200, false]);
    const verify = () => call("POST", "/auth/verify", { body: code });
    expect((await verify()).status).toBe(401);

    expect((await unblock(phone)).status).toBe(204);
    expect((await call("GET", "/estate", { token, estateId })).status).toBe(401);
    expect((await verify()).status).toBe(401);
    expect((await call("GET", "/me/estates", { token: await signIn(phone) })).status).toBe(200);
  });

  test("gives the same answer whether or not the number has an account", async () => {
    const { phone } = await newEstate();
    for (const change of [block, block, unblock, unblock]) {
      const [known, unknown] = [await change(phone), await change(testPhone())];
      expect([known.status, known.body]).toEqual([204, null]);
      expect([unknown.status, unknown.body]).toEqual([204, null]);
      const names = (result: typeof known) => [...result.headers.keys()].sort();
      expect(names(known)).toEqual(names(unknown));
    }
  });

  test("many sign-ins racing a block leave nobody signed in", async () => {
    for (let round = 0; round < 5; round++) {
      const { phone } = await newEstate();
      const ready = await Promise.all([1, 2, 3, 4].map(() => askForCode(phone)));
      const [blocked, ...tried] = await Promise.all([
        block(phone),
        ...ready.map((body) => call("POST", "/auth/verify", { body })),
      ]);
      expect(blocked.status).toBe(204);
      await unblock(phone);
      for (const { body } of tried.filter(({ status }) => status === 200)) {
        expect((await call("GET", "/me/estates", { token: body.token })).status).toBe(401);
      }
    }
  });

  test("is logged once with its reason, and Activity never hints at the account", async () => {
    const staff = await newStaff(admin, "operations");
    const phone = testPhone();
    await Promise.all([block(phone, staff), block(phone, staff)]);
    expect(await activityBy(staff)).toMatchObject([
      { action: "phone.blocked", details: { reason: "lost_phone" } },
      { action: "staff.passkey_set_up" },
    ]);
    const { rows } = await owner.query("select id from users where phone = $1", [phone]);
    const page = JSON.stringify(await allActivity(admin));
    expect(page).toContain("phone.blocked");
    expect(page).not.toContain(rows[0].id);
    expect(page).not.toContain(phone);
  });
});

describe("the default trial length", () => {
  const read = async () =>
    ((await staffCall("GET", "/settings", operations)).body as SettingsAnswer).settings;
  const change = (body: object, by = admin) =>
    staffCall("POST", "/settings/trial", { ...by, body });

  test("a change applies from its start date and never to existing trials", async () => {
    const before = await read();
    expect(before.trial).toMatchObject({ current: { days: 30 }, upcoming: [] });
    const existing = await setUpEstate(operations);

    const later = { days: 45, startsOn: inDays(10), latestId: before.trial.latestId };
    const planned = await change(later);
    expect(planned.body.settings.trial).toMatchObject({
      current: { days: 30 },
      upcoming: [{ days: 45, startsOn: inDays(10) }],
    });
    expect((await setUpEstate(operations)).trial.endsOn).toBe(inDays(29));

    const { latestId } = planned.body.settings.trial;
    const now = await change({ days: 45, startsOn: inDays(0), latestId: latestId.toUpperCase() });
    expect(now.body.settings.trial.current).toMatchObject({ days: 45, startsOn: inDays(0) });
    expect((await setUpEstate(operations)).trial.endsOn).toBe(inDays(44));
    expect((await account(existing.id)).trial.endsOn).toBe(inDays(29));
    const { rows } = await owner.query(
      "select value from platform_settings where name = 'trial_days' order by id",
    );
    expect(rows.map(({ value }) => value)).toEqual([30, 45, 45]);
    expect((await activityBy(admin))[0]).toMatchObject({
      action: "settings.trial_changed",
      details: { days: 45, startsOn: inDays(0) },
    });
  });

  test("a planned change takes over at midnight in Lagos", async () => {
    const start = inDays(20);
    const { latestId } = (await read()).trial;
    expect((await change({ days: 60, startsOn: start, latestId })).status).toBe(200);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.parse(`${start}T00:00:00+01:00`) - 1);
      const before = (await read()).trial;
      vi.setSystemTime(`${start}T00:00:00+01:00`);
      const after = (await read()).trial;
      expect(before.upcoming.map(({ startsOn }) => startsOn)).toEqual([start]);
      expect(before.current.days).not.toBe(60);
      expect(after).toMatchObject({ current: { days: 60, startsOn: start }, upcoming: [] });
    } finally {
      vi.useRealTimers();
    }
  });

  test("two changes at once, an old view or a past date are refused", async () => {
    const { latestId } = (await read()).trial;
    const body = { days: 30, startsOn: inDays(0), latestId };
    expect((await change({ ...body, startsOn: inDays(-1) })).code).toBe("date_passed");
    expect(codes(await Promise.all([change(body), change(body)]))).toEqual(["changed", "done"]);
    expect((await change(body)).code).toBe("changed");
    for (const days of [0, 366, 1.5, "30"]) {
      expect((await change({ ...body, days })).code).toBe("invalid_input");
    }
  });
});

describe("electricity", () => {
  const master = (on: boolean, by = admin) =>
    staffCall("POST", "/settings/electricity", { ...by, body: { on } });
  const estateSwitch = (id: string, on: boolean, by = operations) =>
    staffCall("POST", `/estates/${id}/electricity`, { ...by, body: { on } });

  test("is on only when both switches are on", async () => {
    const estate = await setUpEstate(operations);
    for (const [ours, theirs] of [
      [false, false],
      [false, true],
      [true, true],
      [true, false],
    ] as const) {
      expect((await master(ours)).body.settings.electricity).toEqual({ on: ours });
      await estateSwitch(estate.id, theirs);
      expect((await account(estate.id)).electricity).toEqual({
        switchedOn: theirs,
        isOn: ours && theirs,
      });
    }
    await master(false);
  });

  test("each switch belongs to the right roles", async () => {
    const estate = await setUpEstate(operations);
    const allowed: Record<StaffRole, number[]> = {
      admin: [200, 200],
      operations: [403, 200],
      support: [403, 403],
      finance: [403, 403],
    };
    for (const role of staffRoles) {
      const staff = role === "admin" ? admin : await newStaff(admin, role);
      const statuses = [await master(false, staff), await estateSwitch(estate.id, false, staff)];
      expect([role, statuses.map(({ status }) => status)]).toEqual([role, allowed[role]]);
    }
  });

  test("double taps are recorded once, in the right places", async () => {
    const boss = await newAdmin();
    const estate = await setUpEstate(operations);
    for (const on of [true, false]) {
      const [first, second] = await Promise.all([master(on, boss), master(on, boss)]);
      expect(first.body).toEqual(second.body);
      const both = [estateSwitch(estate.id, on, boss), estateSwitch(estate.id, on, boss)];
      const [one, two] = await Promise.all(both);
      expect(one?.body).toEqual(two?.body);
    }
    const mine = await activityBy(boss);
    expect(mine).toMatchObject([
      { action: "electricity.changed", estate: estate.id, details: { on: false } },
      { action: "settings.electricity_changed", estate: null, details: { on: false } },
      { action: "electricity.changed", details: { on: true } },
      { action: "settings.electricity_changed", details: { on: true } },
      { action: "staff.passkey_set_up" },
    ]);
    expect(await history(await contactOf(estate))).toMatchObject([
      { action: "electricity.changed", details: { on: false } },
      { action: "electricity.changed", details: { on: true } },
      { action: "role.given" },
      { action: "estate.created" },
    ]);
  });
});

test("neither history ever holds a name or a phone number", async () => {
  // Row security hides estate history from the owner too, so lift it in a transaction we undo.
  const { rows: estates } = await changeTable(async () => {
    await owner.query("alter table audit_log no force row level security");
    return owner.query("select details::text as text from audit_log");
  }, "rollback");
  const { rows: ours } = await owner.query("select details::text as text from platform_activity");
  expect(estates.length).toBeGreaterThan(0);
  expect(ours.length).toBeGreaterThan(0);
  const { rows: words } = await owner.query(`
    select full_name as word from platform_staff
    union select phone from users
    union select unnest(array['Owner Contact', 'Ada Obi', 'Palm Court'])`);
  const all = [...estates, ...ours].map(({ text }) => text).join("\n");
  expect(words.filter(({ word }) => all.includes(word))).toEqual([]);
});
