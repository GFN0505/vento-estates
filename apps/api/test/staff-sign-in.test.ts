import type { SetUpStarted, StaffSignInStarted } from "@vento-estates/contracts";
import { estateRoles, type StaffPermission, staffCan, staffRoles } from "@vento-estates/domain";
import { beforeAll, describe, expect, test } from "vitest";
import { addPerson, app, call, newEstate } from "./helpers.ts";
import { type Faults, newDevice } from "./passkey.ts";
import {
  activityBy,
  estateDetails,
  invite,
  memberNow,
  newAdmin,
  newStaff,
  owner,
  type Staff,
  setUpPasskey,
  signInWith,
  staffApp,
  staffCall,
  staffOrigin,
  tokenOf,
} from "./staff-helpers.ts";

let admin: Staff;
beforeAll(async () => {
  admin = await newAdmin();
});
const me = (cookie: string) => staffCall("GET", "/me", { cookie });
const device = () => newDevice(staffOrigin);

describe("set-up links", () => {
  test("work once, and keep the token out of what reaches the server", async () => {
    const { link, member } = await invite(admin, "support", "Once Only");
    expect(link).toMatch(/^http:\/\/localhost:5175\/set-up-passkey#[\w-]{43}$/);
    expect(member).toMatchObject({ status: "invited", version: 1, role: "support" });
    const token = tokenOf(link);
    const [first, second] = [device(), device()];
    const started = await staffCall("POST", "/auth/setup/start", { body: { token } });
    expect(started.body).toMatchObject({
      fullName: "Once Only",
      options: {
        rp: { id: "localhost" },
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      },
    });
    const algorithms = (started.body as SetUpStarted).options.pubKeyCredParams.map((p) => p.alg);
    expect(algorithms).toEqual([-8, -7, -257]);
    expect((await setUpPasskey(token, first)).status).toBe(204);
    expect(await setUpPasskey(token, second)).toMatchObject({
      status: 410,
      code: "link_not_valid",
    });
    expect((await signInWith(first)).status).toBe(200);
    expect((await signInWith(second)).code).toBe("wrong_passkey");
    expect(await memberNow(admin, member.id)).toMatchObject({
      status: "active",
      linkExpiresAt: null,
    });
    expect(await activityBy(member)).toMatchObject([
      { action: "staff.passkey_set_up", target: member.id },
    ]);
  });

  test("used twice at the same moment, work once", async () => {
    const { link, member } = await invite(admin, "support");
    const token = tokenOf(link);
    const devices = [device(), device(), device()];
    // Everyone has started before anyone finishes.
    const ready = await Promise.all(
      devices.map(async (one) => {
        const { body } = await staffCall("POST", "/auth/setup/start", { body: { token } });
        const answer = one.create(body.options);
        return { token, challengeId: body.challengeId, answer };
      }),
    );
    const results = await Promise.all(
      ready.map((body) => staffCall("POST", "/auth/setup/finish", { body })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([204, 410, 410]);
    const signedIn = await Promise.all(devices.map((one) => signInWith(one)));
    expect(signedIn.map((r) => r.status)).toEqual(
      results.map((r) => (r.status === 204 ? 200 : 401)),
    );
    expect(await activityBy(member)).toHaveLength(1);
  });

  test("stop after 24 hours, even half way through", async () => {
    const { link, member } = await invite(admin, "support");
    const token = tokenOf(link);
    const hours = (Date.parse(member.linkExpiresAt ?? "") - Date.now()) / 3_600_000;
    expect(hours).toBeCloseTo(24, 1);
    const { body } = await staffCall("POST", "/auth/setup/start", { body: { token } });
    await owner.query("update platform_staff set invite_expires_at = now() where id = $1", [
      member.id,
    ]);
    const answer = device().create(body.options);
    const late = { token, challengeId: body.challengeId, answer };
    expect((await staffCall("POST", "/auth/setup/finish", { body: late })).code).toBe(
      "link_not_valid",
    );
    expect((await setUpPasskey(token, device())).code).toBe("link_not_valid");
    expect((await memberNow(admin, member.id)).status).toBe("needs_link");
  });

  test("a made-up or damaged link is refused", async () => {
    for (const token of ["", "x", "é", "x".repeat(200)]) {
      const started = await staffCall("POST", "/auth/setup/start", { body: { token } });
      expect(started.code).toBe("link_not_valid");
    }
  });

  test("one person's link can't finish what another's started", async () => {
    const [one, two] = [await invite(admin, "support"), await invite(admin, "support")];
    const body = { token: tokenOf(one.link) };
    const { options, challengeId } = (await staffCall("POST", "/auth/setup/start", { body })).body;
    const mixed = { token: tokenOf(two.link), challengeId, answer: device().create(options) };
    expect((await staffCall("POST", "/auth/setup/finish", { body: mixed })).code).toBe(
      "wrong_passkey",
    );
  });

  test("one device can't be two people", async () => {
    const [one, two] = [await invite(admin, "support"), await invite(admin, "admin")];
    const shared = device();
    expect((await setUpPasskey(tokenOf(one.link), shared)).status).toBe(204);
    expect((await setUpPasskey(tokenOf(two.link), shared)).code).toBe("wrong_passkey");
  });
});

const faults: [string, Faults][] = [
  ["another website", { origin: "https://evil.example" }],
  ["another host", { host: "evil.example" }],
  ["another challenge", { challenge: "AAAA" }],
  ["a device that wasn't unlocked", { notVerified: true }],
];

describe("passkeys", () => {
  test.each(faults)("setting one up is refused from %s", async (_name, fault) => {
    const token = tokenOf((await invite(admin, "support")).link);
    expect(await setUpPasskey(token, device(), fault)).toMatchObject({
      status: 401,
      code: "wrong_passkey",
    });
    // The link still works for a proper try.
    expect((await setUpPasskey(token, device())).status).toBe(204);
  });

  test.each([...faults, ["another key", { otherKey: true }] as [string, Faults]])(
    "signing in is refused from %s",
    async (_name, fault) => {
      const refused = await signInWith(admin.device, fault);
      expect(refused).toMatchObject({ status: 401, code: "wrong_passkey", cookie: "" });
      expect((await signInWith(admin.device)).status).toBe(200);
    },
  );

  test("a challenge works once, even after a failed try", async () => {
    const start = async () => (await staffCall("POST", "/auth/start")).body as StaffSignInStarted;
    const finish = (challengeId: string, answer: object) =>
      staffCall("POST", "/auth/finish", { body: { challengeId, answer } });

    const first = await start();
    const answer = admin.device.get(first.options);
    const both = await Promise.all([1, 2].map(() => finish(first.challengeId, answer)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);

    const second = await start();
    const bad = admin.device.get(second.options, { otherKey: true });
    expect((await finish(second.challengeId, bad)).status).toBe(401);
    const good = admin.device.get(second.options);
    expect((await finish(second.challengeId, good)).status).toBe(401);
  });

  test("a challenge stops after five minutes, and one for set-up can't sign in", async () => {
    const { body } = await staffCall("POST", "/auth/start");
    const { rowCount } = await owner.query(
      `update platform_challenges set expires_at = expires_at - interval '5 minutes' where id = $1`,
      [body.challengeId],
    );
    expect(rowCount).toBe(1);
    const late = { challengeId: body.challengeId, answer: admin.device.get(body.options) };
    expect((await staffCall("POST", "/auth/finish", { body: late })).code).toBe("wrong_passkey");

    const token = tokenOf((await invite(admin, "support")).link);
    const setUp = (await staffCall("POST", "/auth/setup/start", { body: { token } })).body;
    const mixed = { challengeId: setUp.challengeId, answer: admin.device.get(setUp.options) };
    expect((await staffCall("POST", "/auth/finish", { body: mixed })).code).toBe("wrong_passkey");
  });

  test("starting names no passkeys, and one address can leave only 300 unfinished", async () => {
    const headers = { "x-test-address": "192.0.2.50" };
    const { body } = await staffCall("POST", "/auth/start", { headers });
    expect(body.options).toMatchObject({ userVerification: "required" });
    expect(body.options.allowCredentials ?? []).toEqual([]);
    await owner.query(
      `insert into platform_challenges (purpose, challenge, ip_hash, expires_at)
       select purpose, challenge, ip_hash, expires_at
       from platform_challenges, generate_series(1, 297) where id = $1`,
      [body.challengeId],
    );
    const all = await Promise.all(
      Array.from({ length: 6 }, () => staffCall("POST", "/auth/start", { headers })),
    );
    expect(all.filter((r) => r.status === 200)).toHaveLength(2);
    expect(all.filter((r) => r.code === "too_many_tries")).toHaveLength(4);
    expect((await staffCall("POST", "/auth/start")).status).toBe(200);
  });

  test("a device that counts can't go backwards", async () => {
    const staff = await newStaff(admin, "support");
    await owner.query("update platform_staff set counter = 1000 where id = $1", [staff.id]);
    expect((await signInWith(staff.device)).code).toBe("wrong_passkey");
  });
});

describe("staff sessions", () => {
  test("use a protected cookie that lasts 8 hours and isn't extended", async () => {
    const signedIn = await signInWith(admin.device);
    expect(signedIn.body).toEqual({
      me: { id: admin.id, fullName: admin.fullName, role: "admin" },
    });
    const header = signedIn.headers.get("set-cookie") ?? "";
    for (const part of [
      "__Host-vento_staff=",
      "HttpOnly",
      "Secure",
      "SameSite=Strict",
      "Path=/",
      "Max-Age=28800",
    ]) {
      expect(header).toContain(part);
    }
    expect((await me(signedIn.cookie)).headers.get("set-cookie")).toBeNull();
    const { rows } = await owner.query(
      `select id, extract(epoch from expires_at - created_at) / 3600 as hours
       from platform_sessions where staff_id = $1 order by id desc limit 1`,
      [admin.id],
    );
    expect(Number(rows[0].hours)).toBeCloseTo(8, 3);
    await owner.query("update platform_sessions set expires_at = now() where id = $1", [
      rows[0].id,
    ]);
    expect(await me(signedIn.cookie)).toMatchObject({ status: 401, code: "signed_out" });
  });

  test("end at once on signing out, and only that one", async () => {
    const { cookie } = await signInWith(admin.device);
    const other = await signInWith(admin.device);
    expect((await staffCall("POST", "/auth/sign-out", { cookie })).status).toBe(204);
    expect((await me(cookie)).status).toBe(401);
    expect((await staffCall("POST", "/auth/sign-out", { cookie })).status).toBe(401);
    expect((await me(other.cookie)).status).toBe(200);
  });

  test("a token sent any other way is ignored", async () => {
    const token = admin.cookie.split("=")[1];
    const headers = { authorization: `Bearer ${token}` };
    expect((await staffCall("GET", "/me", { headers })).status).toBe(401);
    expect((await me(`vento_staff=${token}`)).status).toBe(401);
  });

  test("every change must come from our own site", async () => {
    const send = (origin: string | undefined, path: string) =>
      staffApp.request(path, {
        method: "POST",
        headers: { cookie: admin.cookie, ...(origin && { origin }) },
      });
    for (const origin of [
      undefined,
      "null",
      "https://evil.example",
      `${staffOrigin}.evil.example`,
    ]) {
      for (const path of ["/auth/start", "/auth/sign-out", "/phones/block"]) {
        const refused = await send(origin, path);
        expect(refused.status).toBe(403);
        expect(refused.headers.get("access-control-allow-origin")).toBeNull();
      }
    }
    expect((await me(admin.cookie)).status).toBe(200);
  });
});

// Every route on the staff server, with something valid to send.
const id = () => crypto.randomUUID();
const routes: [method: string, path: string, permission: StaffPermission | null, body?: unknown][] =
  [
    ["POST", "/auth/sign-out", null],
    ["GET", "/me", null],
    ["GET", "/estates", "accounts.view"],
    ["GET", "/estates/:id", "accounts.view"],
    ["POST", "/estates", "accounts.edit", estateDetails()],
    [
      "PATCH",
      "/estates/:id/trial",
      "accounts.edit",
      { endsOn: "2100-01-01", previousEndsOn: "2100-01-02", reason: "our_mistake" },
    ],
    ["POST", "/estates/:id/electricity", "accounts.edit", { on: true }],
    ["PATCH", "/estates/:id/contact-name", "accounts.edit", { previousName: "A", fullName: "B" }],
    ["GET", "/companies", "accounts.view"],
    [
      "POST",
      "/companies",
      "accounts.edit",
      { id: id(), name: "A Company", admin: { fullName: "A", phone: "08035559998" } },
    ],
    ["POST", "/phones/block", "phones.block", { phone: "08035559999", reason: "lost_phone" }],
    ["POST", "/phones/unblock", "phones.block", { phone: "08035559999" }],
    ["GET", "/settings", "accounts.view"],
    // Out of date on purpose, so the default trial stays as it is for other tests.
    [
      "POST",
      "/settings/trial",
      "settings.edit",
      { days: 9, startsOn: "2100-01-01", latestId: id() },
    ],
    ["POST", "/settings/electricity", "settings.edit", { on: false }],
    ["GET", "/staff", "staff.manage"],
    ["POST", "/staff", "staff.manage", { id: id(), fullName: "New Colleague", role: "support" }],
    ["PATCH", "/staff/:id", "staff.manage", { version: 1, role: "support" }],
    ["POST", "/staff/:id/new-link", "staff.manage", { version: 1 }],
    ["POST", "/staff/:id/remove", "staff.manage", { version: 1 }],
    ["GET", "/activity", "staff.manage"],
  ];
const open = ["/health", "/auth/setup/start", "/auth/setup/finish", "/auth/start", "/auth/finish"];

const routesOf = (server: { routes: { method: string; path: string }[] }) =>
  server.routes.filter(({ method }) => method !== "ALL");
const fill = (path: string) => path.replaceAll(/:\w+/g, id);

describe("who can reach what", () => {
  test("no staff route is missing from these tests", () => {
    const tested = routes.map(([method, path]) => `${method} ${path}`);
    const real = routesOf(staffApp)
      .filter(({ path }) => !open.includes(path))
      .map(({ method, path }) => `${method} ${path}`);
    expect(tested.sort()).toEqual([...new Set(real)].sort());
  });

  test("each staff role can do only what it should", async () => {
    for (const role of staffRoles) {
      const staff = role === "admin" ? admin : await newStaff(admin, role);
      for (const [method, path, permission, body] of routes) {
        if (path === "/auth/sign-out") continue;
        const { code } = await staffCall(method, fill(path), { ...staff, body });
        const allowed = permission === null || staffCan(role, permission);
        expect([role, method, path, code === "not_allowed"]).toEqual([
          role,
          method,
          path,
          !allowed,
        ]);
        expect(code).not.toBe("signed_out");
      }
    }
  });

  test("nobody signed in to an estate can reach any staff route", async () => {
    const contact = await newEstate();
    const tokens = [contact.token];
    for (const role of estateRoles.filter((one) => one !== "principal")) {
      const by = role === "manager" || role === "committee" ? contact : await manager(contact);
      tokens.push((await addPerson(by, role)).token);
    }
    for (const token of tokens) {
      for (const [method, path, , body] of routes) {
        for (const options of [
          { body, cookie: `__Host-vento_staff=${token}` },
          { body, cookie: `__Host-vento_session=${token}` },
          { body, headers: { authorization: `Bearer ${token}` } },
        ]) {
          const refused = await staffCall(method, fill(path), options);
          expect([method, path, refused.status]).toEqual([method, path, 401]);
        }
      }
    }
  });

  test("nobody signed in as staff can reach any estate route", async () => {
    const { estateId } = await newEstate();
    const token = admin.cookie.split("=")[1] ?? "";
    const estateOpen = ["/health", "/auth/code", "/auth/verify"];
    const all = routesOf(app).filter(({ path }) => !estateOpen.includes(path));
    expect(all.length).toBeGreaterThan(15);
    for (const { method, path } of all) {
      const origin = "http://localhost:5173";
      for (const options of [
        { token },
        { headers: { cookie: admin.cookie, origin } },
        { headers: { cookie: `__Host-vento_session=${token}`, origin } },
      ]) {
        const refused = await call(method, fill(path), { estateId, ...options });
        expect([method, path, refused.status]).toEqual([method, path, 401]);
      }
    }
  });
});

const manager = (contact: Awaited<ReturnType<typeof newEstate>>) => addPerson(contact, "manager");
