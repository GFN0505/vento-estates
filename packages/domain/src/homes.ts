/** How someone is linked to a home. Household members are under its owner or main tenant. */
export const occupancyKinds = ["owner", "tenant", "household"] as const;
export type OccupancyKind = (typeof occupancyKinds)[number];
