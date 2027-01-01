import {
  type AccessReview,
  addCompanyPersonBody,
  appointCompanyBody,
  type CompanyAnswer,
  type CompanyEstates,
  type CompanyFound,
  type CompanyPeople,
  type CompanyPersonAnswer,
  checkCompanyBody,
  endCompanyBody,
  giveCompanyAccessBody,
  idParam,
} from "@vento-estates/contracts";
import {
  addCompanyPerson,
  appointCompany,
  type CompanyAccess,
  checkCompany,
  type Database,
  endAppointment,
  endCompanyAccess,
  getCurrentCompany,
  giveCompanyAccess,
  listCompanyEstates,
  listCompanyPeople,
  NoCompanyAccess,
  removeCompanyPerson,
  reviewAccess,
  withCompany,
} from "@vento-estates/db";
import type { Context, Hono } from "hono";
import type { Env, InEstate } from "./app.ts";
import { companyNotFound, readBody, readId, tooManyWrongCodes } from "./http.ts";
import type { keyedHasher } from "./secrets.ts";

type Deps = { db: Database; hash: ReturnType<typeof keyedHasher>; inEstate: InEstate };

/** The contact's side, under /estate, and the company admin's side, under /companies. */
export function addCompanyRoutes(app: Hono<Env>, { db, hash, inEstate }: Deps) {
  // For the owner contact -----------------------------------------------------

  const triesKey = (c: Context<Env>) => hash.companyCodeTries(c.var.session.userId);

  /** Call after the work is saved. An error inside it would undo the count of wrong codes. */
  const found = <T>(answer: T | "company_not_found" | "too_many_tries"): T => {
    if (answer === "company_not_found") throw companyNotFound();
    if (answer === "too_many_tries") throw tooManyWrongCodes();
    return answer as T;
  };

  app.get("/estate/company", async (c) =>
    c.json({
      current: await inEstate(c, "company.manage", getCurrentCompany),
    } satisfies CompanyAnswer),
  );

  app.post("/estate/company/check", async (c) => {
    const { code } = await readBody(c, checkCompanyBody);
    const company = found(
      await inEstate(c, "company.manage", (access) =>
        checkCompany(access, { code, triesKey: triesKey(c) }),
      ),
    );
    return c.json({ company } satisfies CompanyFound);
  });

  app.post("/estate/company", async (c) => {
    const body = await readBody(c, appointCompanyBody);
    const current = found(
      await inEstate(
        c,
        "company.manage",
        async (access) => {
          const answer = await appointCompany(access, { ...body, triesKey: triesKey(c) });
          return typeof answer === "string" ? answer : getCurrentCompany(access);
        },
        { exclusive: true },
      ),
    );
    return c.json({ current } satisfies CompanyAnswer, 201);
  });

  app.post("/estate/company/end", async (c) => {
    const { currentId } = await readBody(c, endCompanyBody);
    await inEstate(c, "company.manage", (access) => endAppointment(access, currentId), {
      exclusive: true,
    });
    return c.json({ current: null } satisfies CompanyAnswer);
  });

  app.get("/estate/access-review", async (c) =>
    c.json((await inEstate(c, "company.manage", reviewAccess)) satisfies AccessReview),
  );

  // For a company admin -------------------------------------------------------

  const inCompany = <T>(
    c: Context<Env>,
    work: (access: CompanyAccess) => Promise<T>,
    options?: { change: boolean },
  ): Promise<T> => {
    const companyId = idParam.safeParse(c.req.param("companyId"));
    if (!companyId.success) throw new NoCompanyAccess();
    const claim = { userId: c.var.session.userId, companyId: companyId.data };
    return withCompany(db, claim, work, options);
  };
  const changing = { change: true };

  app.get("/companies/:companyId/estates", async (c) =>
    c.json((await inCompany(c, listCompanyEstates)) satisfies CompanyEstates),
  );

  app.get("/companies/:companyId/people", async (c) =>
    c.json({ people: await inCompany(c, listCompanyPeople) } satisfies CompanyPeople),
  );

  app.post("/companies/:companyId/people", async (c) => {
    const body = await readBody(c, addCompanyPersonBody);
    const person = await inCompany(c, (access) => addCompanyPerson(access, body), changing);
    return c.json({ person } satisfies CompanyPersonAnswer, 201);
  });

  app.post("/companies/:companyId/people/:memberId/remove", async (c) => {
    const memberId = readId(c.req.param("memberId"));
    await inCompany(c, (access) => removeCompanyPerson(access, memberId), changing);
    return c.body(null, 204);
  });

  app.post("/companies/:companyId/people/:memberId/estates", async (c) => {
    const memberId = readId(c.req.param("memberId"));
    const { estateId } = await readBody(c, giveCompanyAccessBody);
    const person = await inCompany(
      c,
      (access) => giveCompanyAccess(access, memberId, estateId),
      changing,
    );
    return c.json({ person } satisfies CompanyPersonAnswer, 201);
  });

  app.delete("/companies/:companyId/access/:accessId", async (c) => {
    const accessId = readId(c.req.param("accessId"));
    await inCompany(c, (access) => endCompanyAccess(access, accessId), changing);
    return c.body(null, 204);
  });
}
