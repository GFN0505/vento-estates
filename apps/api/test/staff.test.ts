import { beforeAll, describe, expect, test } from "vitest";
import { newDevice } from "./passkey.ts";
import {
  activityBy,
  activityPage,
  invite,
  memberNow,
  newAdmin,
  newStaff,
  type Staff,
  setUpPasskey,
  signInWith,
  staffCall,
  staffOrigin,
  tokenOf,
} from "./staff-helpers.ts";

let admin: Staff;
beforeAll(async () => {
  admin = await newAdmin();
});
const change = async (
  by: Staff,
  staff: { id: string },
  action: "role" | "new-link" | "remove",
  extra: { id?: string; version?: number; role?: string } = {},
) => {
  const version = extra.version ?? (await memberNow(admin, staff.id)).version;
  const path = `/staff/${extra.id ?? staff.id}`;
  return action === "role"
    ? staffCall("PATCH", path, { ...by, body: { version, role: extra.role ?? "finance" } })
    : staffCall("POST", `${path}/${action}`, { ...by, body: { version } });
};
const status = async ({ cookie }: Staff) => (await staffCall("GET", "/me", { cookie })).status;

test("a removed member of staff is refused at their next request, and can't come back", async () => {
  const staff = await newStaff(admin, "operations");
  expect(await status(staff)).toBe(200);
  const removed = await change(admin, staff, "remove");
  expect(removed).toMatchObject({ status: 200, body: { member: { status: "removed" } } });
  expect(await status(staff)).toBe(401);
  expect((await signInWith(staff.device)).code).toBe("wrong_passkey");
  for (const action of ["role", "new-link", "remove"] as const) {
    expect((await change(admin, staff, action)).code).toBe("changed");
  }
});

test("removing someone cancels a link they haven't used", async () => {
  const { link, member } = await invite(admin, "support");
  expect((await change(admin, member, "remove")).status).toBe(200);
  const late = await setUpPasskey(tokenOf(link), newDevice(staffOrigin));
  expect(late.code).toBe("link_not_valid");
});

test("a new link stops the old passkey, its sessions and the older link", async () => {
  const staff = await newStaff(admin, "operations");
  const first = await change(admin, staff, "new-link");
  expect(first.body.member).toMatchObject({ status: "invited" });
  expect(await status(staff)).toBe(401);
  expect((await signInWith(staff.device)).code).toBe("wrong_passkey");

  const second = await change(admin, staff, "new-link");
  const device = newDevice(staffOrigin);
  expect((await setUpPasskey(tokenOf(first.body.link), device)).code).toBe("link_not_valid");
  expect((await setUpPasskey(tokenOf(second.body.link), device)).status).toBe(204);
  const again = await signInWith(device);
  expect(again.status).toBe(200);
  // The old session stays dead now that there is a passkey again.
  expect(await status(staff)).toBe(401);
  expect((await activityBy(staff)).map(({ action }) => action)).toEqual([
    "staff.passkey_set_up",
    "staff.passkey_set_up",
  ]);
});

test("setting up the same passkey again doesn't bring an old session back", async () => {
  const staff = await newStaff(admin, "operations");
  const { link } = (await change(admin, staff, "new-link")).body;
  expect((await setUpPasskey(tokenOf(link), staff.device)).status).toBe(204);
  expect(await status(staff)).toBe(401);
  const again = await signInWith(staff.device);
  expect((await staffCall("GET", "/me", { cookie: again.cookie })).status).toBe(200);
});

test.each(["remove", "role", "new-link"] as const)(
  "after an admin's %s, links they made stop, even with ids in capitals",
  async (action) => {
    const other = await newAdmin();
    const made = await invite(other, "admin");
    const renewed = await newStaff(admin, "support");
    const { link } = (await change(other, renewed, "new-link")).body;
    const mine = await invite(admin, "support");
    const ended = await change(admin, other, action, { id: other.id.toUpperCase() });
    expect(ended.status).toBe(200);
    for (const dead of [made.link, link]) {
      const late = await setUpPasskey(tokenOf(dead), newDevice(staffOrigin));
      expect(late.code).toBe("link_not_valid");
    }
    for (const id of [made.member.id, renewed.id]) {
      expect(await memberNow(admin, id)).toMatchObject({ status: "needs_link" });
    }
    expect((await setUpPasskey(tokenOf(mine.link), newDevice(staffOrigin))).status).toBe(204);
    if (action === "new-link") {
      // The link just made for them still works, and using it cancels nothing.
      const waiting = await invite(admin, "support");
      const device = newDevice(staffOrigin);
      expect((await setUpPasskey(tokenOf(ended.body.link), device)).status).toBe(204);
      expect((await signInWith(device)).status).toBe(200);
      expect(await memberNow(admin, waiting.member.id)).toMatchObject({ status: "invited" });
    }
  },
);

test.each(["remove", "new-link"] as const)(
  "an admin's %s while someone finishes their link: never half done",
  async (action) => {
    for (let round = 0; round < 5; round++) {
      const other = await newAdmin();
      const { link, member } = await invite(other, "admin");
      const device = newDevice(staffOrigin);
      const body = { token: tokenOf(link) };
      const started = (await staffCall("POST", "/auth/setup/start", { body })).body;
      const answer = device.create(started.options);
      const { version } = await memberNow(admin, other.id);
      const [removed, finished] = await Promise.all([
        change(admin, other, action, { version }),
        staffCall("POST", "/auth/setup/finish", {
          body: { ...body, challengeId: started.challengeId, answer },
        }),
      ]);
      expect(removed.status).toBe(200);
      expect([204, 410]).toContain(finished.status);
      expect((await memberNow(admin, member.id)).status).toBe(
        finished.status === 204 ? "active" : "needs_link",
      );
    }
  },
);

test("a new role applies to the next request", async () => {
  const staff = await newStaff(admin, "operations");
  const block = () =>
    staffCall("POST", "/phones/unblock", { ...staff, body: { phone: "08035558888" } });
  expect((await block()).status).toBe(204);
  const changed = await change(admin, staff, "role", { role: "finance" });
  expect(changed.body.member).toMatchObject({ role: "finance" });
  expect((await block()).code).toBe("not_allowed");
  expect((await staffCall("GET", "/me", staff)).body.me.role).toBe("finance");
});

test("nobody can change their own access, even with their id in capitals", async () => {
  const staff = await newAdmin();
  const { version } = await memberNow(admin, staff.id);
  for (const id of [staff.id, staff.id.toUpperCase()]) {
    for (const action of ["role", "new-link", "remove"] as const) {
      for (const role of ["support", "admin"]) {
        const refused = await change(staff, staff, action, { id, version, role });
        expect(refused).toMatchObject({ status: 403, code: "not_yourself" });
      }
    }
    const body = { id, fullName: "Myself Again", role: "admin" };
    expect((await staffCall("POST", "/staff", { ...staff, body })).code).toBe("changed");
  }
  expect(await memberNow(admin, staff.id)).toMatchObject({ version, role: "admin" });
  expect(await status(staff)).toBe(200);
  expect(await activityBy(staff)).toHaveLength(1);
});

test("someone else's id in capitals works the same", async () => {
  const staff = await newStaff(admin, "support");
  const changed = await change(admin, staff, "role", { id: staff.id.toUpperCase() });
  expect(changed.body.member).toMatchObject({ id: staff.id, role: "finance" });
  const again = { id: staff.id.toUpperCase(), fullName: "Twin", role: "support" };
  expect((await staffCall("POST", "/staff", { ...admin, body: again })).code).toBe("changed");
});

test("two admins who remove each other at once: one always remains", async () => {
  for (let round = 0; round < 5; round++) {
    const [one, two] = [await newAdmin(), await newAdmin()];
    const versions = [await memberNow(admin, one.id), await memberNow(admin, two.id)] as const;
    const results = await Promise.all([
      change(one, two, "remove", { version: versions[1].version }),
      change(two, one, "remove", { version: versions[0].version }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    expect([await status(one), await status(two)].sort()).toEqual([200, 401]);
  }
});

test("of two different changes at once, the second is told to look again", async () => {
  const other = await newAdmin();
  const staff = await newStaff(admin, "support");
  const { version } = await memberNow(admin, staff.id);
  const results = await Promise.all([
    change(admin, staff, "role", { version, role: "finance" }),
    change(other, staff, "role", { version, role: "operations" }),
  ]);
  expect(results.map((r) => r.code ?? "done").sort()).toEqual(["changed", "done"]);
});

test("repeats and double taps make one change and one entry each", async () => {
  const boss = await newAdmin();
  const twice = (method: string, path: string, body: unknown) =>
    Promise.all([1, 2].map(() => staffCall(method, path, { ...boss, body })));
  const id = crypto.randomUUID();
  const codes = (results: { code?: string }[]) => results.map((r) => r.code ?? "done").sort();

  const person = { id, fullName: "Tapped Twice", role: "support" };
  expect(codes(await twice("POST", "/staff", person))).toEqual(["changed", "done"]);
  const role = { version: 1, role: "finance" };
  expect(codes(await twice("PATCH", `/staff/${id}`, role))).toEqual(["changed", "done"]);
  // The role they have already: nothing to do and nothing to record.
  const same = await staffCall("PATCH", `/staff/${id}`, { ...boss, body: { ...role, version: 2 } });
  expect(same.body.member).toMatchObject({ version: 2, role: "finance" });
  const links = await twice("POST", `/staff/${id}/new-link`, { version: 2 });
  expect(codes(links)).toEqual(["changed", "done"]);
  expect(codes(await twice("POST", `/staff/${id}/remove`, { version: 3 }))).toEqual([
    "changed",
    "done",
  ]);

  // Newest first, and the same seen on the Activity screen, with names.
  const mine = (await activityPage(admin)).filter(({ staffId }) => staffId === boss.id);
  const about = {
    staffName: boss.fullName,
    estate: null,
    member: { id, fullName: "Tapped Twice" },
  };
  expect(mine).toMatchObject([
    { ...about, action: "staff.removed", details: {} },
    { ...about, action: "staff.link_renewed", details: {} },
    {
      ...about,
      action: "staff.role_changed",
      details: { previousRole: "support", role: "finance" },
    },
    { ...about, action: "staff.invited", details: { role: "support" } },
    { action: "staff.passkey_set_up", member: { id: boss.id, fullName: boss.fullName } },
  ]);
});

test("an id that isn't staff is not found", async () => {
  for (const id of [crypto.randomUUID(), "1", "' or 1=1"]) {
    for (const action of ["role", "new-link", "remove"] as const) {
      const path = encodeURIComponent(id);
      expect((await change(admin, { id }, action, { id: path, version: 1 })).code).toBe(
        "not_found",
      );
    }
  }
});

test("the staff list shows removed people last, and never a hash or key", async () => {
  const gone = await newStaff(admin, "support");
  await change(admin, gone, "remove");
  const { staff } = (await staffCall("GET", "/staff", admin)).body;
  const firstRemoved = staff.findIndex((m: { removedAt: string | null }) => m.removedAt);
  expect(staff.slice(firstRemoved).every((m: { removedAt: string | null }) => m.removedAt)).toBe(
    true,
  );
  expect(Object.keys(staff[0]).sort()).toEqual([
    "createdAt",
    "fullName",
    "id",
    "linkExpiresAt",
    "removedAt",
    "role",
    "status",
    "version",
  ]);
});

describe("Activity", () => {
  test("pages without gaps or repeats", async () => {
    const staff = await newAdmin();
    for (let i = 0; i < 30; i++) {
      for (const path of ["/phones/block", "/phones/unblock"]) {
        const reason = path === "/phones/block" ? { reason: "suspicious_use" } : {};
        const body = { phone: `0809${String(i).padStart(7, "0")}`, ...reason };
        expect((await staffCall("POST", path, { ...staff, body })).status).toBe(204);
      }
    }
    const first = (await staffCall("GET", "/activity", staff)).body;
    expect(first.entries).toHaveLength(50);
    const second = (await staffCall("GET", `/activity?before=${first.next}`, staff)).body;
    const mine = [...first.entries, ...second.entries].filter((e) => e.staffId === staff.id);
    expect(mine).toHaveLength(61);
    expect(new Set(mine.map((e) => e.id)).size).toBe(61);
    expect((await staffCall("GET", "/activity?before=x", staff)).status).toBe(404);
  });
});
