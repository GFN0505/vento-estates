import { and, eq, ne, sql } from "drizzle-orm";
import { type EstateAccess, setScope } from "./access.ts";
import { actorOf, recordAudit } from "./audit.ts";
import type { Database } from "./client.ts";
import { insertPerson, insertRole } from "./people.ts";
import { estates } from "./schema.ts";

/** Sets up a new estate with its owner contact. Run by platform staff, not by the API. */
export async function createEstate(
  db: Database,
  input: {
    name: string;
    state: string;
    managementType: "association" | "manager";
    principal: { fullName: string; phone: string };
  },
): Promise<{ estateId: string; principalId: string }> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ id: string }>(sql`select uuidv7() as id`);
    const estateId = rows[0]?.id;
    if (!estateId) throw new Error("Could not make an estate id");
    await setScope(tx, { estateId });
    await tx.insert(estates).values({
      id: estateId,
      name: input.name,
      state: input.state,
      managementType: input.managementType,
    });
    await recordAudit(tx, estateId, { kind: "platform" }, { action: "estate.created" });
    const principalId = await insertPerson(tx, estateId, input.principal);
    if (!principalId) throw new Error("Owner contact was not created");
    await insertRole(tx, estateId, { kind: "platform" }, principalId, "principal");
    return { estateId, principalId };
  });
}

/** The estate as the person asking sees it. */
export async function getEstate({ tx, estateId, roles }: EstateAccess) {
  const [estate] = await tx
    .select({ id: estates.id, name: estates.name })
    .from(estates)
    .where(eq(estates.id, estateId));
  if (!estate) throw new Error("Estate disappeared");
  return { ...estate, roles };
}

export async function renameEstate(access: EstateAccess, name: string) {
  const renamed = await access.tx
    .update(estates)
    .set({ name })
    .where(and(eq(estates.id, access.estateId), ne(estates.name, name)))
    .returning({ id: estates.id });
  // Empty when nothing changed, as in the second half of a double tap.
  if (renamed.length > 0) {
    await recordAudit(access.tx, access.estateId, actorOf(access), { action: "estate.renamed" });
  }
  return getEstate(access);
}
