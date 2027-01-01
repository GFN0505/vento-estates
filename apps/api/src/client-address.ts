import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

/**
 * Each trusted proxy adds one address to the end of x-forwarded-for. Anything before
 * those was sent by the client and could be made up, so it is never used.
 */
export function clientAddressFrom(trustedProxies: number) {
  return (c: Context): string => {
    const direct = getConnInfo(c).remote.address ?? "unknown";
    if (trustedProxies === 0) return direct;
    const forwarded = (c.req.header("x-forwarded-for") ?? "").split(",").map((a) => a.trim());
    return forwarded.at(-trustedProxies) || direct;
  };
}
