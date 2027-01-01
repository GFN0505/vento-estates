import type { ApiEnv } from "@vento-living/config";
import {
  addHomesBody,
  addOccupancyBody,
  addRoleBody,
  archiveHomeBody,
  type CodeSent,
  cancelEndBody,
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
} from "@vento-living/contracts";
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
  listMyCompanies,
  listMyEstates,
  listPeople,
  NoEstateAccess,
  Refused,
  readAudit,
  redeemLoginCode,
  renameEstate,
  renameHome,
  renamePerson,
  rolesEverHeld,
  saveLoginCode,
  withEstate,
} from "@vento-living/db";
import {
  can,
  canEndRole,
  canGiveRole,
  canGiveSelf,
  canRename,
  type Permission,
} from "@vento-living/domain";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import type { RequestIdVariables } from "hono/request-id";
import type { z } from "zod";
import { addCompanyRoutes } from "./company-routes.ts";
import { fewAtOnce } from "./few-at-once.ts";
import { addHomeCheckRoutes } from "./home-check-routes.ts";
import {
  notAllowed,
  notFound,
  Refusal,
  readBody,
  readId,
  signedOut,
  sizeLimit,
  startApp,
} from "./http.ts";
import { addResidentRoutes } from "./resident-routes.ts";
import { hashToken, keyedHasher, newLoginCode, newSessionToken } from "./secrets.ts";
import type { SmsSender } from "./sms.ts";

const sessionDays = 30;
const cookieName = "vento_session";
/**
 * For each session, and again for each person, in this server process. Otherwise one person could
 * use every database connection. A screen that loads several things at once stays well under it.
 */
const requestsAtOnce = { running: 6, waiting: 20 };

type Session = { sessionId: string; userId: string };
export type Env = { Variables: RequestIdVariables & { session: Session } };

/** Opens the estate the client asked for, after checking the person's link and permission. */
export type InEstate = <T>(
  c: Context<Env>,
  permission: Permission | null,
  work: (access: EstateAccess) => Promise<T>,
  options?: { exclusive?: boolean },
) => Promise<T>;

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

  const perSession = fewAtOnce(requestsAtOnce);
  const perPerson = fewAtOnce(requestsAtOnce);

  /** Enough for signing out, which works even if someone else is using up this person's requests. */
  const hasSession = createMiddleware<Env>(async (c, next) => {
    const bearer = /^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "")?.[1];
    const token = bearer ?? getCookie(c, cookieName, "host");
    if (token && !bearer && !["GET", "HEAD"].includes(c.req.method)) requireOurOrigin(c);
    if (!token) throw signedOut();
    const tokenHash = hashToken(token);
    // All of it has to arrive first. Otherwise half-sent requests could hold this person's places,
    // and one finished after its session ended would still count. `readBody` answers any problem.
    if (!["GET", "HEAD"].includes(c.req.method)) await c.req.text().catch(() => {});
    // Before the session is looked up, because that takes a database connection too.
    await perSession.run(tokenHash.toString("base64"), c.req.raw.signal, async () => {
      const session = await findSession(db, tokenHash);
      if (!session) throw signedOut();
      c.set("session", session);
      await next();
    });
  });
  const signedIn = createMiddleware<Env>((c, next) =>
    hasSession(c, () => perPerson.run(c.var.session.userId, c.req.raw.signal, next)),
  );

  /** `null` means any current link will do, for the one page every resident and guard can open. */
  const inEstate: InEstate = (c, permission, work, options) => {
    const estateId = idParam.safeParse(c.req.header("x-estate-id"));
    if (!estateId.success) throw new NoEstateAccess();
    const claim = { userId: c.var.session.userId, estateId: estateId.data };
    const check = ({ roles }: EstateAccess) => {
      if (permission && !can(roles, permission)) throw notAllowed();
    };
    return withEstate(db, claim, work, { ...options, check });
  };

  const app = startApp<Env>();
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
  app.use(sizeLimit);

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

  app.post("/auth/sign-out", hasSession, async (c) => {
    await endSession(db, c.var.session.sessionId);
    deleteCookie(c, cookieName, { prefix: "host", secure: true, path: "/" });
    return c.body(null, 204);
  });

  /** For a lost phone. */
  app.post("/auth/sign-out-everywhere", hasSession, async (c) => {
    await endAllSessions(db, c.var.session.userId);
    deleteCookie(c, cookieName, { prefix: "host", secure: true, path: "/" });
    return c.body(null, 204);
  });

  app.get("/me/estates", signedIn, async (c) => {
    const estates = await listMyEstates(db, c.var.session.userId);
    const companies = await listMyCompanies(db, c.var.session.userId);
    return c.json({ estates, companies } satisfies MyEstates);
  });

  app.use("/estate/*", signedIn);
  app.use("/companies/*", signedIn);
  addCompanyRoutes(app, { db, hash, inEstate });
  addHomeCheckRoutes(app, inEstate);
  addResidentRoutes(app, { db, hash, signedIn, inEstate });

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
