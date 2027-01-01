import type { ApiEnv } from "@vento-estates/config";
import {
  type ApiError,
  addPersonBody,
  type ErrorCode,
  editEstateBody,
  giveRoleBody,
  idParam,
  requestCodeBody,
  verifyCodeBody,
} from "@vento-estates/contracts";
import {
  addPerson,
  currentRolesOf,
  type Database,
  type EstateAccess,
  endAllSessions,
  endRole,
  endSession,
  findCurrentRole,
  findSession,
  getEstate,
  giveRole,
  listMyEstates,
  listPeople,
  NoEstateAccess,
  readAudit,
  redeemLoginCode,
  renameEstate,
  saveLoginCode,
  withEstate,
} from "@vento-estates/db";
import { can, canEndRole, canGiveRole, type Permission } from "@vento-estates/domain";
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

const notFound = () => new Refusal(404, "not_found", "We couldn't find that.");
const notAllowed = () => new Refusal(403, "not_allowed", "You don't have permission to do that.");

async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  // Other websites can send plain text without asking first, but not JSON.
  if (!/^application\/json\b/.test(c.req.header("content-type") ?? "")) {
    throw new Refusal(400, "invalid_input", "Send this as JSON.");
  }
  const body: unknown = await c.req.json().catch(() => undefined);
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const message = result.error.issues[0]?.message ?? "Check what you entered.";
  throw new Refusal(400, "invalid_input", message);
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

  /** Opens the estate the client asked for, after checking the person's link and permission. */
  const inEstate = <T>(
    c: Context<Env>,
    permission: Permission,
    work: (access: EstateAccess) => Promise<T>,
  ): Promise<T> => {
    const estateId = readId(c.req.header("x-estate-id"));
    return withEstate(db, { userId: c.var.session.userId, estateId }, async (access) => {
      if (!can(access.roles, permission)) throw notAllowed();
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

  const errorBody = (c: Context<Env>, code: ErrorCode, message: string) =>
    ({ error: { code, message, requestId: c.var.requestId } }) as ApiError;
  app.notFound((c) => c.json(errorBody(c, "not_found", "We couldn't find that."), 404));
  app.onError((error, c) => {
    const refusal = error instanceof NoEstateAccess ? notFound() : error;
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
    });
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
    if (client === "mobile") return c.json({ token });
    setCookie(c, cookieName, token, {
      prefix: "host",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
      maxAge: sessionDays * 24 * 60 * 60,
    });
    return c.json({ token: null });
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

  app.get("/me/estates", signedIn, async (c) =>
    c.json({ estates: await listMyEstates(db, c.var.session.userId) }),
  );

  app.use("/estate/*", signedIn);

  app.get("/estate", async (c) =>
    c.json(
      await inEstate(c, "estate.view", async (access) => ({
        estate: await getEstate(access),
        roles: access.roles,
      })),
    ),
  );

  app.patch("/estate", async (c) => {
    const { name } = await readBody(c, editEstateBody);
    return c.json({
      estate: await inEstate(c, "estate.edit", (access) => renameEstate(access, name)),
    });
  });

  app.get("/estate/people", async (c) =>
    c.json({ people: await inEstate(c, "people.view", listPeople) }),
  );

  app.post("/estate/people", async (c) => {
    const person = await readBody(c, addPersonBody);
    const added = await inEstate(c, "people.edit", async (access) => {
      if (!canGiveRole(access.roles, person.role)) throw notAllowed();
      return addPerson(access, person);
    });
    if (!added) {
      throw new Refusal(409, "already_has_role", "Someone with that phone number is already here.");
    }
    return c.json(added, 201);
  });

  app.post("/estate/people/:personId/roles", async (c) => {
    const personId = readId(c.req.param("personId"));
    const { role } = await readBody(c, giveRoleBody);
    const given = await inEstate(c, "people.edit", async (access) => {
      // Otherwise a manager could keep a lesser role to fall back on after being replaced.
      if (personId === access.personId || !canGiveRole(access.roles, role)) throw notAllowed();
      return giveRole(access, personId, role);
    });
    if (given === "no-person") throw notFound();
    if (given === "already-has-role") {
      throw new Refusal(409, "already_has_role", "This person already has that role.");
    }
    return c.json(given, 201);
  });

  app.delete("/estate/roles/:roleId", async (c) => {
    const roleId = readId(c.req.param("roleId"));
    await inEstate(c, "people.edit", async (access) => {
      const current = await findCurrentRole(access, roleId);
      if (!current) throw notFound();
      if (!canEndRole(access.roles, current.role)) throw notAllowed();
      if (!(await endRole(access, roleId))) throw notFound();
    });
    return c.body(null, 204);
  });

  /** Ends every role someone holds here, in one go. */
  app.delete("/estate/people/:personId/roles", async (c) => {
    const personId = readId(c.req.param("personId"));
    await inEstate(c, "people.edit", async (access) => {
      const current = await currentRolesOf(access, personId);
      if (current.length === 0) throw notFound();
      if (current.some(({ role }) => !canEndRole(access.roles, role))) throw notAllowed();
      for (const { id } of current) await endRole(access, id);
    });
    return c.body(null, 204);
  });

  app.get("/estate/audit", async (c) => {
    const before = c.req.query("before");
    const cursor = before === undefined ? undefined : readId(before);
    return c.json(await inEstate(c, "audit.view", (access) => readAudit(access, cursor)));
  });

  return app;
}
