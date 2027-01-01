import { randomBytes } from "node:crypto";
import {
  type ActivityPage,
  addCompanyBody,
  blockPhoneBody,
  type CompanyAccountAnswer,
  type CompanyAccounts,
  changeStaffRoleBody,
  changeTrialBody,
  changeTrialLengthBody,
  correctContactNameBody,
  type EstateAccountAnswer,
  type EstateAccounts,
  finishSetUpBody,
  finishStaffSignInBody,
  inviteStaffBody,
  type MeAnswer,
  removeStaffBody,
  renewStaffLinkBody,
  type SettingsAnswer,
  type SetUpStarted,
  type StaffLinkAnswer,
  type StaffList,
  type StaffMemberAnswer,
  type StaffSignInStarted,
  setUpEstateBody,
  startSetUpBody,
  switchElectricityBody,
  unblockPhoneBody,
} from "@vento-estates/contracts";
import {
  type AccountAccess,
  blockPhone,
  changeStaffRole,
  changeTrialEnd,
  changeTrialLength,
  correctContactName,
  type Database,
  endStaffSession,
  findInvited,
  findPasskey,
  getAccount,
  getSettings,
  hasStaffSession,
  inviteStaff,
  listAccounts,
  listCompanies,
  listStaff,
  passkeyLimits,
  Refused,
  readActivity,
  removeStaff,
  renewStaffLink,
  saveChallenge,
  savePasskey,
  setUpCompany,
  setUpEstate,
  startStaffSession,
  switchEstateElectricity,
  switchMasterElectricity,
  takeChallenge,
  unblockPhone,
  withStaff,
} from "@vento-estates/db";
import type { StaffPermission } from "@vento-estates/domain";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { RequestIdVariables } from "hono/request-id";
import { Refusal, readBody, readId, signedOut, sizeLimit, startApp } from "./http.ts";
import { passkeysFor } from "./passkeys.ts";
import { hashToken, keyedHasher, newCompanyCode, newSessionToken } from "./secrets.ts";
import { newStaffLink } from "./staff-link.ts";

const cookieName = "vento_staff";
const cookie = { prefix: "host", secure: true, path: "/" } as const;

type Env = { Variables: RequestIdVariables & { tokenHash: Buffer } };

export type StaffAppOptions = {
  db: Database;
  /** The address of the internal admin site. */
  origin: string;
  clientAddress: (c: Context) => string;
};

export function createStaffApp({ db, origin, clientAddress }: StaffAppOptions) {
  const passkeys = passkeysFor(origin);
  // Addresses are only compared for a few minutes, so a key that is lost on restart will do.
  const hash = keyedHasher(randomBytes(32).toString("hex"));

  const app = startApp<Env>();
  // Our site is the only one that uses this server, so every change must come from its pages.
  app.use(async (c, next) => {
    if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("origin") !== origin) {
      throw new Refusal(403, "wrong_origin", "This request didn't come from our website.");
    }
    await next();
  });
  app.use(sizeLimit);

  app.get("/health", (c) => c.json({ ok: true }));

  // Passkeys ------------------------------------------------------------------

  const startChallenge = async (c: Context, challenge: string, setUpFor?: string) => {
    const ipHash = hash.address(clientAddress(c));
    const id = await saveChallenge(db, { challenge, ipHash, ...(setUpFor && { setUpFor }) });
    if (!id) throw new Refusal(429, "too_many_tries", "Too many tries. Please wait five minutes.");
    return id;
  };

  const readInvite = async (token: string) => {
    const inviteHash = hashToken(token);
    const member = await findInvited(db, inviteHash);
    if (!member) throw new Refused("link_not_valid");
    return { inviteHash, member };
  };

  app.post("/auth/setup/start", async (c) => {
    const { member } = await readInvite((await readBody(c, startSetUpBody)).token);
    const options = await passkeys.setUpOptions(member);
    const challengeId = await startChallenge(c, options.challenge, member.id);
    return c.json({ challengeId, fullName: member.fullName, options } satisfies SetUpStarted);
  });

  app.post("/auth/setup/finish", async (c) => {
    const { token, challengeId, answer } = await readBody(c, finishSetUpBody);
    const { inviteHash, member } = await readInvite(token);
    const challenge = await takeChallenge(db, { id: challengeId, setUpFor: member.id });
    const passkey = challenge ? await passkeys.checkSetUp(answer, challenge) : null;
    if (!passkey) throw new Refused("wrong_passkey");
    await savePasskey(db, { ...passkey, staffId: member.id, inviteHash });
    return c.body(null, 204);
  });

  app.post("/auth/start", async (c) => {
    const options = await passkeys.signInOptions();
    const challengeId = await startChallenge(c, options.challenge);
    return c.json({ challengeId, options } satisfies StaffSignInStarted);
  });

  app.post("/auth/finish", async (c) => {
    const { challengeId, answer } = await readBody(c, finishStaffSignInBody);
    const challenge = await takeChallenge(db, { id: challengeId });
    const passkey = challenge ? await findPasskey(db, answer.id) : null;
    if (!challenge || !passkey) throw new Refused("wrong_passkey");
    const counter = await passkeys.checkSignIn(answer, challenge, passkey);
    if (counter === null) throw new Refused("wrong_passkey");
    const token = newSessionToken();
    const me = await startStaffSession(db, {
      credentialId: passkey.credentialId,
      counter,
      tokenHash: hashToken(token),
    });
    setCookie(c, cookieName, token, {
      ...cookie,
      httpOnly: true,
      sameSite: "Strict",
      maxAge: passkeyLimits.sessionHours * 60 * 60,
    });
    return c.json({ me } satisfies MeAnswer);
  });

  // Everything below needs a session ------------------------------------------

  app.use(async (c, next) => {
    const token = getCookie(c, cookieName, "host");
    const tokenHash = token && hashToken(token);
    if (!tokenHash || !(await hasStaffSession(db, tokenHash))) throw signedOut();
    c.set("tokenHash", tokenHash);
    await next();
  });

  app.post("/auth/sign-out", async (c) => {
    await withStaff(db, c.var.tokenHash, null, endStaffSession);
    deleteCookie(c, cookieName, cookie);
    return c.body(null, 204);
  });

  app.get("/me", async (c) => {
    const me = await withStaff(db, c.var.tokenHash, null, async ({ staffId, fullName, role }) => ({
      id: staffId,
      fullName,
      role,
    }));
    return c.json({ me } satisfies MeAnswer);
  });

  // Estates -------------------------------------------------------------------

  /** Opens the one estate that a request is about. */
  const inAccount = <T>(
    c: Context<Env>,
    permission: StaffPermission,
    estateId: string,
    work: (access: AccountAccess) => Promise<T>,
  ) => withStaff(db, c.var.tokenHash, permission, work, { estateId });

  app.get("/estates", async (c) =>
    c.json({
      estates: await withStaff(db, c.var.tokenHash, "accounts.view", listAccounts),
    } satisfies EstateAccounts),
  );

  app.get("/estates/:id", async (c) => {
    const estate = await inAccount(c, "accounts.view", readId(c.req.param("id")), getAccount);
    return c.json({ estate } satisfies EstateAccountAnswer);
  });

  app.post("/estates", async (c) => {
    const { id, ...details } = await readBody(c, setUpEstateBody);
    const estate = await inAccount(c, "accounts.edit", id, async (access) => {
      await setUpEstate(access, details);
      return getAccount(access);
    });
    return c.json({ estate } satisfies EstateAccountAnswer, 201);
  });

  app.patch("/estates/:id/trial", async (c) => {
    const id = readId(c.req.param("id"));
    const body = await readBody(c, changeTrialBody);
    const estate = await inAccount(c, "accounts.edit", id, (access) =>
      changeTrialEnd(access, body),
    );
    return c.json({ estate } satisfies EstateAccountAnswer);
  });

  app.post("/estates/:id/electricity", async (c) => {
    const id = readId(c.req.param("id"));
    const { on } = await readBody(c, switchElectricityBody);
    const estate = await inAccount(c, "accounts.edit", id, (access) =>
      switchEstateElectricity(access, on),
    );
    return c.json({ estate } satisfies EstateAccountAnswer);
  });

  app.patch("/estates/:id/contact-name", async (c) => {
    const id = readId(c.req.param("id"));
    const names = await readBody(c, correctContactNameBody);
    const result = await inAccount(c, "accounts.edit", id, (access) =>
      correctContactName(access, names),
    );
    if (result === "too_many_tries") {
      throw new Refusal(429, "too_many_tries", "Too many wrong names. Please wait an hour.");
    }
    if (result === "name_differs") {
      const message = "That isn't the contact's name as it is now. Nothing was changed.";
      throw new Refusal(409, "name_differs", message);
    }
    return c.body(null, 204);
  });

  // Companies -----------------------------------------------------------------

  app.get("/companies", async (c) =>
    c.json({
      companies: await withStaff(db, c.var.tokenHash, "accounts.view", listCompanies),
    } satisfies CompanyAccounts),
  );

  app.post("/companies", async (c) => {
    const body = await readBody(c, addCompanyBody);
    const company = await withStaff(
      db,
      c.var.tokenHash,
      "accounts.edit",
      (access) => setUpCompany(access, { ...body, code: newCompanyCode() }),
      { companyId: body.id },
    );
    return c.json({ company } satisfies CompanyAccountAnswer, 201);
  });

  // Phone numbers -------------------------------------------------------------

  app.post("/phones/block", async (c) => {
    const body = await readBody(c, blockPhoneBody);
    await withStaff(db, c.var.tokenHash, "phones.block", (access) => blockPhone(access, body));
    return c.body(null, 204);
  });

  app.post("/phones/unblock", async (c) => {
    const { phone } = await readBody(c, unblockPhoneBody);
    await withStaff(db, c.var.tokenHash, "phones.block", (access) => unblockPhone(access, phone));
    return c.body(null, 204);
  });

  // Settings ------------------------------------------------------------------

  app.get("/settings", async (c) => {
    const settings = await withStaff(db, c.var.tokenHash, "accounts.view", getSettings);
    return c.json({ settings } satisfies SettingsAnswer);
  });

  app.post("/settings/trial", async (c) => {
    const body = await readBody(c, changeTrialLengthBody);
    const settings = await withStaff(
      db,
      c.var.tokenHash,
      "settings.edit",
      (access) => changeTrialLength(access, body),
      { lock: "settings" },
    );
    return c.json({ settings } satisfies SettingsAnswer);
  });

  app.post("/settings/electricity", async (c) => {
    const { on } = await readBody(c, switchElectricityBody);
    const settings = await withStaff(
      db,
      c.var.tokenHash,
      "settings.edit",
      (access) => switchMasterElectricity(access, on),
      { lock: "settings" },
    );
    return c.json({ settings } satisfies SettingsAnswer);
  });

  // Platform staff ------------------------------------------------------------

  app.get("/staff", async (c) =>
    c.json({
      staff: await withStaff(db, c.var.tokenHash, "staff.manage", listStaff),
    } satisfies StaffList),
  );

  app.post("/staff", async (c) => {
    const body = await readBody(c, inviteStaffBody);
    const { link, inviteHash } = newStaffLink(origin);
    const member = await withStaff(
      db,
      c.var.tokenHash,
      "staff.manage",
      (access) => inviteStaff(access, { ...body, inviteHash }),
      { lock: "staff" },
    );
    return c.json({ member, link } satisfies StaffLinkAnswer, 201);
  });

  app.patch("/staff/:id", async (c) => {
    const id = readId(c.req.param("id"));
    const body = await readBody(c, changeStaffRoleBody);
    const member = await withStaff(
      db,
      c.var.tokenHash,
      "staff.manage",
      (access) => changeStaffRole(access, { id, ...body }),
      { lock: "staff" },
    );
    return c.json({ member } satisfies StaffMemberAnswer);
  });

  app.post("/staff/:id/new-link", async (c) => {
    const id = readId(c.req.param("id"));
    const { version } = await readBody(c, renewStaffLinkBody);
    const { link, inviteHash } = newStaffLink(origin);
    const member = await withStaff(
      db,
      c.var.tokenHash,
      "staff.manage",
      (access) => renewStaffLink(access, { id, version, inviteHash }),
      { lock: "staff" },
    );
    return c.json({ member, link } satisfies StaffLinkAnswer);
  });

  app.post("/staff/:id/remove", async (c) => {
    const id = readId(c.req.param("id"));
    const { version } = await readBody(c, removeStaffBody);
    const member = await withStaff(
      db,
      c.var.tokenHash,
      "staff.manage",
      (access) => removeStaff(access, { id, version }),
      { lock: "staff" },
    );
    return c.json({ member } satisfies StaffMemberAnswer);
  });

  app.get("/activity", async (c) => {
    const before = c.req.query("before");
    const cursor = before === undefined ? undefined : readId(before);
    const page = await withStaff(db, c.var.tokenHash, "staff.manage", (access) =>
      readActivity(access, cursor),
    );
    return c.json(page satisfies ActivityPage);
  });

  return app;
}
