import {
  addHouseholdBody,
  changeHouseholdBody,
  idParam,
  type MyHome,
  type MyHomeAnswer,
  type MyHomes,
} from "@vento-living/contracts";
import {
  addHouseholdMember,
  changeGateAnswers,
  type Database,
  type HomeAccess,
  listMyHomes,
  Refused,
  readMyHome,
  removeHouseholdMember,
  withHome,
} from "@vento-living/db";
import type { ResidentPermission } from "@vento-living/domain";
import type { Context, Hono, MiddlewareHandler } from "hono";
import type { Env, InEstate } from "./app.ts";
import { readBody, readId } from "./http.ts";
import type { keyedHasher } from "./secrets.ts";

type Deps = {
  db: Database;
  hash: ReturnType<typeof keyedHasher>;
  signedIn: MiddlewareHandler<Env>;
  inEstate: InEstate;
};

/** For residents, in their own home. What they may do comes only from their link to it. */
export function addResidentRoutes(app: Hono<Env>, { db, hash, signedIn, inEstate }: Deps) {
  app.get("/me/homes", signedIn, async (c) =>
    c.json((await listMyHomes(db, c.var.session.userId)) satisfies MyHomes),
  );

  /** No estate permission is asked for, because a role gives nothing here. */
  const inHome = async (
    c: Context<Env>,
    permission: ResidentPermission,
    work: (access: HomeAccess) => Promise<MyHome | Refused>,
  ): Promise<MyHomeAnswer> => {
    const homeId = idParam.safeParse(c.req.param("homeId"));
    const home = await inEstate(c, null, async (access) => {
      if (!homeId.success) throw new Refused("no_home_access");
      return withHome(access, homeId.data, permission, work);
    });
    // Thrown only now that the count of tries is saved.
    if (home instanceof Refused) throw home;
    return { home };
  };

  const keysOf = ({ var: { session } }: Context<Env>) => ({
    tries: hash.householdTries(session.userId),
    switches: hash.householdSwitches(session.userId),
  });
  const path = "/estate/my-homes/:homeId";

  app.get(path, async (c) => c.json(await inHome(c, "home.view", readMyHome)));

  app.post(`${path}/household`, async (c) => {
    const person = await readBody(c, addHouseholdBody);
    return c.json(
      await inHome(c, "household.manage", (access) =>
        addHouseholdMember(access, person, keysOf(c)),
      ),
      201,
    );
  });

  app.post(`${path}/household/:id/remove`, async (c) => {
    const id = readId(c.req.param("id"));
    return c.json(
      await inHome(c, "household.manage", (access) => removeHouseholdMember(access, id, keysOf(c))),
    );
  });

  app.patch(`${path}/household/:id`, async (c) => {
    const id = readId(c.req.param("id"));
    const { answersGate } = await readBody(c, changeHouseholdBody);
    return c.json(
      await inHome(c, "household.manage", (access) =>
        changeGateAnswers(access, id, answersGate, keysOf(c)),
      ),
    );
  });
}
