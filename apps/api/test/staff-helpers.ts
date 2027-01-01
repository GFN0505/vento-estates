import type {
  ActivityEntry,
  EstateAccount,
  SetUpEstateBody,
  SetUpStarted,
  StaffLinkAnswer,
  StaffMember,
  StaffSignInStarted,
} from "@vento-living/contracts";
import { testPhone, testUrls } from "@vento-living/db/testing";
import type { StaffRole } from "@vento-living/domain";
import pg from "pg";
import { afterAll, beforeAll, expect } from "vitest";
import { createStaffApp } from "../src/staff-app.ts";
import { newStaffLink } from "../src/staff-link.ts";
import { platform } from "./helpers.ts";
import { type Device, type Faults, newDevice } from "./passkey.ts";

export const staffOrigin = "http://localhost:5175";
let address = 0;
export const staffApp = createStaffApp({
  db: platform.db,
  origin: staffOrigin,
  clientAddress: (c) =>
    c.req.header("x-test-address") ?? `10.1.${Math.floor(address / 250)}.${address++ % 250}`,
});

/** For moving time and looking behind the scenes. */
export const owner = new pg.Client({ connectionString: testUrls("api").owner });

/**
 * For a test that changes a table and not only its rows, in a transaction. That locks out every
 * other test. While it waits for its turn they all queue behind it, and some of them are refused
 * after half a second. So it gives up quickly and tries again.
 */
export async function changeTable<T>(
  work: () => Promise<T>,
  end: "commit" | "rollback" = "commit",
): Promise<T> {
  const until = performance.now() + 10_000;
  for (;;) {
    await owner.query("begin; set local lock_timeout = '50ms'");
    try {
      const result = await work();
      await owner.query(end);
      return result;
    } catch (error) {
      await owner.query("rollback");
      const couldNotLock = (error as { code?: string }).code === "55P03";
      if (!couldNotLock || performance.now() > until) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Makes matching rows impossible to save while `work` runs. */
export async function whileBroken(table: string, when: string, work: () => Promise<unknown>) {
  const name = `break_${crypto.randomUUID().replaceAll("-", "")}`;
  await changeTable(() =>
    owner.query(`
      create function ${name}() returns trigger language plpgsql as $$
      begin raise exception 'broken on purpose'; end $$;
      create trigger zz_${name} before insert on ${table} for each row
      when (${when}) execute function ${name}()`),
  );
  try {
    await work();
  } finally {
    await changeTable(() =>
      owner.query(`drop trigger zz_${name} on ${table}; drop function ${name}()`),
    );
  }
}
beforeAll(() => owner.connect());
afterAll(() => owner.end());

type Options = { body?: unknown; cookie?: string; headers?: Record<string, string> };
export async function staffCall(method: string, path: string, options: Options = {}) {
  const headers: Record<string, string> = { origin: staffOrigin, ...options.headers };
  if (options.cookie) headers.cookie = options.cookie;
  const init: RequestInit = { method, headers };
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  const response = await staffApp.request(path, init);
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: text ? JSON.parse(text) : null,
    code: text ? JSON.parse(text).error?.code : undefined,
  };
}

export const tokenOf = (link: string) => link.split("#")[1] ?? "";

/** Opens a set-up link and answers with a device. */
export async function setUpPasskey(token: string, device: Device, faults?: Faults) {
  const started = await staffCall("POST", "/auth/setup/start", { body: { token } });
  if (started.status !== 200) return started;
  const { challengeId, options } = started.body as SetUpStarted;
  const answer = device.create(options, faults);
  return staffCall("POST", "/auth/setup/finish", { body: { token, challengeId, answer } });
}

export async function signInWith(device: Device, faults?: Faults) {
  const started = await staffCall("POST", "/auth/start");
  const { challengeId, options } = started.body as StaffSignInStarted;
  const answer = device.get(options, faults);
  const finished = await staffCall("POST", "/auth/finish", { body: { challengeId, answer } });
  return { ...finished, cookie: finished.headers.get("set-cookie")?.split(";")[0] ?? "" };
}

export type Staff = { id: string; cookie: string; device: Device; fullName: string };

async function enter(id: string, fullName: string, link: string): Promise<Staff> {
  const device = newDevice(staffOrigin);
  expect((await setUpPasskey(tokenOf(link), device)).status).toBe(204);
  const { status, cookie } = await signInWith(device);
  expect(status).toBe(200);
  return { id, cookie, device, fullName };
}

// The command works only when no admin can sign in, so tests here start from an admin added this
// way. The database tests cover the command.
let people = 0;
export async function newAdmin(): Promise<Staff> {
  const { link, inviteHash } = newStaffLink(staffOrigin);
  const fullName = `Admin ${process.env.VITEST_WORKER_ID}-${people++}`;
  const { rows } = await owner.query(
    `insert into platform_staff (full_name, role, invite_hash, invite_expires_at)
     values ($1, 'admin', $2, now() + interval '1 hour') returning id`,
    [fullName, inviteHash],
  );
  return enter(rows[0].id, fullName, link);
}

export async function invite(by: Staff, role: StaffRole, fullName = `Colleague ${people++}`) {
  const id = crypto.randomUUID();
  const made = await staffCall("POST", "/staff", { ...by, body: { id, fullName, role } });
  expect(made.status).toBe(201);
  return { ...(made.body as StaffLinkAnswer), fullName };
}

export async function newStaff(by: Staff, role: StaffRole): Promise<Staff> {
  const { member, link, fullName } = await invite(by, role);
  return enter(member.id, fullName, link);
}

export async function memberNow(by: Staff, id: string): Promise<StaffMember> {
  const { staff } = (await staffCall("GET", "/staff", by)).body as { staff: StaffMember[] };
  const found = staff.find((member) => member.id === id);
  if (!found) throw new Error("No such member of staff");
  return found;
}

export const estateDetails = (): SetUpEstateBody => ({
  id: crypto.randomUUID(),
  name: "Palm Court",
  state: "Lagos",
  managementType: "association",
  contact: { fullName: "Owner Contact", phone: testPhone() },
});

export async function setUpEstate(by: Staff, details = estateDetails()) {
  const made = await staffCall("POST", "/estates", { ...by, body: details });
  expect(made.status).toBe(201);
  return { ...(made.body.estate as EstateAccount), contact: details.contact };
}

/** What one member of staff did, newest first. Read as the owner, across pages. */
export async function activityBy(staff: { id: string }) {
  const { rows } = await owner.query(
    `select action, about_estate_id as estate, target_id as target, details
     from platform_activity where staff_id = $1 order by id desc`,
    [staff.id],
  );
  return rows as {
    action: string;
    estate: string | null;
    target: string | null;
    details: object;
  }[];
}

/** Every page of Activity. Other test files add entries meanwhile, so one page isn't enough. */
export async function allActivity(by: Staff): Promise<ActivityEntry[]> {
  const entries: ActivityEntry[] = [];
  let before: string | null = null;
  do {
    const path: string = before ? `/activity?before=${before}` : "/activity";
    const page = await staffCall("GET", path, by);
    expect(page.status).toBe(200);
    entries.push(...page.body.entries);
    before = page.body.next;
  } while (before);
  return entries;
}
