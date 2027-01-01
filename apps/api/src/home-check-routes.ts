import { checkHomesBody, type HomesToCheck, homesToCheckLimit } from "@vento-living/contracts";
import { checkHomes, listHomesToCheck } from "@vento-living/db";
import type { Hono } from "hono";
import type { Env, InEstate } from "./app.ts";
import { Refusal, readBody } from "./http.ts";

/** For the owner contact and managers. */
export function addHomeCheckRoutes(app: Hono<Env>, inEstate: InEstate) {
  app.get("/estate/homes-to-check", async (c) => {
    const limit = homesToCheckLimit.safeParse(c.req.query("limit"));
    if (!limit.success) {
      throw new Refusal(400, "invalid_input", "Ask for 1,000 homes or fewer.");
    }
    const list = await inEstate(c, "homes.check", (access) => listHomesToCheck(access, limit.data));
    return c.json(list satisfies HomesToCheck);
  });

  app.post("/estate/homes-to-check/check", async (c) => {
    const { homes } = await readBody(c, checkHomesBody);
    await inEstate(c, "homes.check", (access) => checkHomes(access, homes));
    return c.body(null, 204);
  });
}
