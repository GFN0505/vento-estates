import type { LagosDate } from "@vento-estates/domain";
import { and, eq, ne } from "drizzle-orm";
import type { EstateAccess } from "./access.ts";
import { actorOf, recordAudit } from "./audit.ts";
import { estates } from "./schema.ts";

/** The estate as the person asking sees it. */
export async function getEstate({ tx, estateId, roles }: EstateAccess) {
  const [estate] = await tx
    .select({ id: estates.id, name: estates.name })
    .from(estates)
    .where(eq(estates.id, estateId));
  if (!estate) throw new Error("Estate disappeared");
  // The trial's columns come with the next migration. Until then there is no date to show.
  const trialEndsOn: LagosDate | null = null;
  return { ...estate, roles, trialEndsOn };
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
