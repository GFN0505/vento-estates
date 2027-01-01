import type { ApiEnv } from "@vento-estates/config";
import {
  type ApiError,
  addHomesBody,
  addOccupancyBody,
  addRoleBody,
  archiveHomeBody,
  type CodeSent,
  cancelEndBody,
  type ErrorCode,
  type EstateAnswer,
  editEstateBody,
  endOccupancyBody,
  type HistoryPage,
  type Home,
  type HomeAnswer,
  type HomeList,
  type HomesAdded,
  idParam,
  livesHereBody,
  type MyEstates,
  type PersonRenamed,
  type RoleGiven,
  type RoleHolders,
  renameHomeBody,
  renamePersonBody,
  requestCodeBody,
  type SignedIn,
  verifyCodeBody,
} from "@vento-estates/contracts";
import {
  addHomes,
  addOccupancy,
  archiveHome,
  cancelEnd,
  changeLivesHere,
  currentRolesOf,
  type Database,
  type EstateAccess,
  endAllSessions,
  endOccupancy,
  endRole,
  endSession,
  findPerson,
  findRole,
  findSession,
  getEstate,
  getHome,
  giveRole,
  listHomes,
  listMyEstates,
  listPeople,
  NoEstateAccess,
  Refused,
  type RefusedCode,
  readAudit,
  redeemLoginCode,
  renameEstate,
  renameHome,
  renamePerson,
  rolesEverHeld,
  saveLoginCode,
  withEstate,
} from "@vento-estates/db";
import {
  can,
  canEndRole,
  canGiveRole,
  canGiveSelf,
  canRename,
  type Permission,
} from "@vento-estates/domain";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import { type RequestIdVariables, requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import type { z } from "zod";
import { hashToken, keyedHasher, newLoginCode, newSessionToken } from "./secrets.ts";
import type { SmsSender } from "./sms.ts";

const sessionDays = 30;
const cookieName = "vento_session";

type Session = { sessionId: string; userId: string };
type Env = { Variables: RequestIdVariables & { session: Session } };

type Status = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500;
class Refusal extends Error {
  status: Status;
  code: ErrorCode;
  constructor(status: Status, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** What to say when a rule in the database package says no. */
const refusals: Record<RefusedCode, [status: Status, message: string]> = {
  changed: [409, "Someone else changed this first. Here is the latest."],
  not_found: [404, "We couldn't find that."],
  duplicate_homes: [409, "Some of these homes are repeated or already here."],
  home_occupied: [409, "People still have this home. Move them out first."],
  owner_exists: [409, "This home already has an owner."],
  tenant_exists: [409, "This home already has a main tenant."],
  already_in_home: [409, "This person is already in this home."],
  person_exists: [409, "This phone number is saved under a different name."],
  date_passed: [409, "That day has passed. Choose today or later."],
  ends_with_main: [409, "They stop with the person they live under. Cancel that move-out instead."],
  move_out_pending: [409, "Cancel their move-out first."],
  only_owners_live_elsewhere: [400, "Only an owner can live somewhere else."],
  already_has_role: [409, "This person already has that role."],
};

const notFound = () => new Refusal(404, "not_found", "We couldn't find that.");
const noEstateAccess = () =>
  new Refusal(404, "no_estate_access", "You don't have access to this estate.");
const notAllowed = () => new Refusal(403, "not_allowed", "You don't have permission to do that.");

/** For "either this or that" input, the message from the one the person was trying to send. */
function messageOf(issue: z.core.$ZodIssue | undefined): string {
  if (issue?.code !== "invalid_union") return issue?.message ?? "Check what you entered.";
  const meant = issue.errors.find((list) => !list.some((i) => i.code === "unrecognized_keys"));
  return meant ? messageOf(meant[0]) : "Check what you entered.";
}

async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  // Other websites can send plain text without asking first, but not JSON.
  if (!/^application\/json\b/.test(c.req.header("content-type") ?? "")) {
    throw new Refusal(400, "invalid_input", "Send this as JSON.");
  }
  const body: unknown = await c.req.json().catch(() => undefined);
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  throw new Refusal(400, "invalid_input", messageOf(result.error.issues[0]));
}

function readId(value: string | undefined): string {
  const result = idParam.safeParse(value);
  if (!result.success) throw notFound();
  return result.data;
}

export type AppOptions = {
  db: Database;
  env: Pick<ApiEnv, "AUTH_SECRET" | "WEB_ORIGINS">;
  sms: SmsSender;
  clientAddress: (c: Context) => string;
};

export function createApp({ db, env, sms, clientAddress }: AppOptions) {
  const hash = keyedHasher(env.AUTH_SECRET);

  /** Browsers send cookies by themselves, so a cookie request must come from our own pages. */
  const requireOurOrigin = (c: Context) => {
    if (!env.WEB_ORIGINS.includes(c.req.header("origin") ?? "")) {
      throw new Refusal(403, "wrong_origin", "This request didn't come from our website.");
    }
  };

  const signedIn = createMiddleware<Env>(async (c, next) => {
    const bearer = /^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "")?.[1];
    const token = bearer ?? getCookie(c, cookieName, "host");
    if (token && !bearer && !["GET", "HEAD"].includes(c.req.method)) requireOurOrigin(c);
    const session = token ? await findSession(db, hashToken(token)) : null;
    if (!session) throw new Refusal(401, "signed_out", "Please sign in.");
    c.set("session", session);
    await next();
  });

  /**
   * Opens the estate the client asked for, after checking the person's link and permission.
   * `null` means any current link will do, for the one page every resident and guard can open.
   */
  const inEstate = <T>(
    c: Context<Env>,
    permission: Permission | null,
    work: (access: EstateAccess) => Promise<T>,
  ): Promise<T> => {
    const estateId = idParam.safeParse(c.req.header("x-estate-id"));
    if (!estateId.success) throw new NoEstateAccess();
    const claim = { userId: c.var.session.userId, estateId: estateId.data };
    return withEstate(db, claim, async (access) => {
      if (permission && !can(access.roles, permission)) throw notAllowed();
      return work(access);
    });
  };

  const app = new Hono<Env>();

  app.use(requestId({ headerName: "" }));
  app.use(async (c, next) => {
    await next();
    c.header("x-request-id", c.var.requestId);
    c.header("cache-control", "no-store");
  });
  app.use(secureHeaders());
  app.use(
    cors({
      origin: env.WEB_ORIGINS,
      credentials: true,
      allowMethods: ["GET", "POST", "PATCH", "DELETE"],
      allowHeaders: ["content-type", "x-estate-id"],
    }),
  );
  // Our apps send our address or none. Anything else is another website using a visitor's browser.
  app.use(async (c, next) => {
    if (c.req.header("origin") && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
      requireOurOrigin(c);
    }
    await next();
  });
  app.use(
    bodyLimit({
      maxSize: 64 * 1024,
      onError: () => {
        throw new Refusal(413, "too_large", "That is too large to send.");
      },
    }),
  );

  const errorBody = (c: Context<Env>, code: ErrorCode, message: string, details?: object) =>
    ({
      error: { code, message, requestId: c.var.requestId, ...(details && { details }) },
    }) as ApiError;
  app.notFound((c) => c.json(errorBody(c, "not_found", "We couldn't find that."), 404));
  app.onError((error, c) => {
    if (error instanceof Refused) {
      const reason: RefusedCode = error.code;
      const [status, message] = refusals[reason];
      const code = reason === "only_owners_live_elsewhere" ? "invalid_input" : reason;
      return c.json(errorBody(c, code, message, error.details), status);
    }
    const refusal = error instanceof NoEstateAccess ? noEstateAccess() : error;
    if (refusal instanceof Refusal) {
      return c.json(errorBody(c, refusal.code, refusal.message), refusal.status);
    }
    // Database errors can contain the values sent, so log only safe parts.
    const cause = (error.cause ?? error) as { code?: string };
    console.error(
      JSON.stringify({ requestId: c.var.requestId, error: error.name, code: cause.code }),
    );
    return c.json(errorBody(c, "server_error", "Something went wrong. Please try again."), 500);
  });

  app.get("/health", (c) => c.json({ ok: true }));

  app.post("/auth/code", async (c) => {
    const { phone } = await readBody(c, requestCodeBody);
    const code = newLoginCode();
    const result = await saveLoginCode(db, {
      phone,
      phoneHash: hash.phone(phone),
      ipHash: hash.address(clientAddress(c)),
      codeHash: hash.code(phone, code),
    });
    if (!result.saved) {
      throw new Refusal(429, "too_many_codes", "Please wait before asking for another code.");
    }
    if (result.known) {
      // Not awaited: a slower reply would reveal which numbers have an account.
      sms.sendLoginCode(phone, code).catch(() => {
        console.error(JSON.stringify({ requestId: c.var.requestId, error: "sms_failed" }));
      });
    }
    return c.json({
      requestId: result.requestId,
      message: "If this number has an account, we have sent a code.",
    } satisfies CodeSent);
  });

  app.post("/auth/verify", async (c) => {
    const { requestId, phone, code, client } = await readBody(c, verifyCodeBody);
    if (client === "web") requireOurOrigin(c);
    const token = newSessionToken();
    const outcome = await redeemLoginCode(db, {
      requestId,
      ipHash: hash.address(clientAddress(c)),
      phone,
      phoneHash: hash.phone(phone),
      codeHash: hash.code(phone, code),
      tokenHash: hashToken(token),
      client,
      sessionDays,
    });
    if (outcome === "too-many") {
      throw new Refusal(429, "too_many_tries", "Too many tries. Please wait an hour.");
    }
    if (outcome === "wrong") {
      throw new Refusal(401, "wrong_code", "That code is wrong or has expired.");
    }
    if (client === "mobile") return c.json({ token } satisfies SignedIn);
    setCookie(c, cookieName, token, {
      prefix: "host",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
      maxAge: sessionDays * 24 * 60 * 60,
    });
    return c.json({ token: null } satisfies SignedIn);
  });

  app.post("/auth/sign-out", signedIn, async (c) => {
    await endSession(db, c.var.session.sessionId);
    deleteCookie(c, cookieName, { prefix: "host", secure: true, path: "/" });
    return c.body(null, 204);
  });

  /** For a lost phone. */
  app.post("/auth/sign-out-everywhere", signedIn, async (c) => {
    await endAllSessions(db, c.var.session.userId);
    deleteCookie(c, cookieName, { prefix: "host", secure: true, path: "/" });
    return c.body(null, 204);
  });

  app.get("/me/estates", signedIn, async (c) => {
    const estates = await listMyEstates(db, c.var.session.userId);
    return c.json({ estates } satisfies MyEstates);
  });

  app.use("/estate/*", signedIn);

  app.get("/estate", async (c) =>
    c.json({ estate: await inEstate(c, null, getEstate) } satisfies EstateAnswer),
  );

  app.patch("/estate", async (c) => {
    const { name } = await readBody(c, editEstateBody);
    const estate = await inEstate(c, "estate.edit", (access) => renameEstate(access, name));
    return c.json({ estate } satisfies EstateAnswer);
  });

  // Homes ---------------------------------------------------------------------

  app.get("/estate/homes", async (c) =>
    c.json({ homes: await inEstate(c, "homes.view", listHomes) } satisfies HomeList),
  );

  app.post("/estate/homes", async (c) => {
    const { labels } = await readBody(c, addHomesBody);
    const homes = await inEstate(c, "homes.edit", (access) => addHomes(access, labels));
    return c.json({ homes } satisfies HomesAdded, 201);
  });

  app.get("/estate/homes/:homeId", async (c) => {
    const homeId = readId(c.req.param("homeId"));
    const home = await inEstate(c, "homes.view", (access) => getHome(access, homeId));
    return c.json({ home } satisfies HomeAnswer);
  });

  /** Changes one home, and answers with how it looks now. */
  const changeHome = async <T extends z.ZodType>(
    c: Context<Env>,
    schema: T,
    change: (access: EstateAccess, homeId: string, body: z.output<T>) => Promise<Home>,
  ): Promise<HomeAnswer> => {
    const homeId = readId(c.req.param("homeId"));
    const body = await readBody(c, schema);
    return { home: await inEstate(c, "homes.edit", (access) => change(access, homeId, body)) };
  };

  app.patch("/estate/homes/:homeId", async (c) =>
    c.json(await changeHome(c, renameHomeBody, renameHome)),
  );

  app.post("/estate/homes/:homeId/archive", async (c) =>
    c.json(await changeHome(c, archiveHomeBody, archiveHome)),
  );

  app.post("/estate/homes/:homeId/occupancies", async (c) =>
    c.json(await changeHome(c, addOccupancyBody, addOccupancy), 201),
  );

  const occupancyPath = "/estate/homes/:homeId/occupancies/:occupancyId";

  app.post(`${occupancyPath}/end`, async (c) => {
    const id = readId(c.req.param("occupancyId"));
    return c.json(
      await changeHome(c, endOccupancyBody, (access, homeId, body) =>
        endOccupancy(access, homeId, id, body),
      ),
    );
  });

  app.post(`${occupancyPath}/cancel-end`, async (c) => {
    const id = readId(c.req.param("occupancyId"));
    return c.json(
      await changeHome(c, cancelEndBody, (access, homeId, body) =>
        cancelEnd(access, homeId, id, body),
      ),
    );
  });

  app.post(`${occupancyPath}/lives-here`, async (c) => {
    const id = readId(c.req.param("occupancyId"));
    return c.json(
      await changeHome(c, livesHereBody, (access, homeId, body) =>
        changeLivesHere(access, homeId, id, body),
      ),
    );
  });

  // People and roles ----------------------------------------------------------

  app.get("/estate/people", async (c) =>
    c.json({ people: await inEstate(c, "people.view", listPeople) } satisfies RoleHolders),
  );

  app.patch("/estate/people/:personId", async (c) => {
    const personId = readId(c.req.param("personId"));
    const names = await readBody(c, renamePersonBody);
    const person = await inEstate(c, "people.edit", async (access) => {
      if (!(await findPerson(access, { personId }))) throw notFound();
      const everHeld = await rolesEverHeld(access, personId);
      const isSelf = personId === access.personId;
      if (!canRename(access.roles, { isSelf, everHeld })) throw notAllowed();
      return renamePerson(access, personId, names);
    });
    return c.json({ person } satisfies PersonRenamed);
  });

  app.post("/estate/roles", async (c) => {
    const { role, person } = await readBody(c, addRoleBody);
    const given = await inEstate(c, "people.edit", async (access) => {
      if (!canGiveRole(access.roles, role)) throw notAllowed();
      // Looked up first, or typing your own phone number would get round this.
      const existing = await findPerson(access, person);
      if (existing?.id === access.personId && !canGiveSelf(access.roles, role)) throw notAllowed();
      return giveRole(access, person, role);
    });
    return c.json(given satisfies RoleGiven, 201);
  });

  app.delete("/estate/roles/:roleId", async (c) => {
    const roleId = readId(c.req.param("roleId"));
    await inEstate(c, "people.edit", async (access) => {
      const found = await findRole(access, roleId);
      if (!found) throw notFound();
      if (!canEndRole(access.roles, found.role)) throw notAllowed();
      await endRole(access, roleId);
    });
    return c.body(null, 204);
  });

  /** Ends every role someone holds here, in one go. */
  app.delete("/estate/people/:personId/roles", async (c) => {
    const personId = readId(c.req.param("personId"));
    await inEstate(c, "people.edit", async (access) => {
      if (!(await findPerson(access, { personId }))) throw notFound();
      const current = await currentRolesOf(access, personId);
      if (current.some(({ role }) => !canEndRole(access.roles, role))) throw notAllowed();
      if (current.length === 0) throw new Refused("changed");
      for (const { id } of current) await endRole(access, id);
    });
    return c.body(null, 204);
  });

  app.get("/estate/audit", async (c) => {
    const before = c.req.query("before");
    const cursor = before === undefined ? undefined : readId(before);
    const page = await inEstate(c, "audit.view", (access) => readAudit(access, cursor));
    return c.json(page satisfies HistoryPage);
  });

  return app;
}
