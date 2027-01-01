import { isIPv4, isIPv6 } from "node:net";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

/**
 * One internet customer can use billions of IPv6 addresses, all sharing the first four
 * groups, so limits count those four. IPv4 addresses are used whole.
 */
export function limitKey(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped && isIPv4(mapped)) return mapped;
  const plain = address.split("%")[0] ?? "";
  if (!isIPv6(plain)) return address;
  const [start = "", end] = plain.toLowerCase().split("::");
  const groups = start === "" ? [] : start.split(":");
  if (end !== undefined) {
    // An IPv4 ending, such as 64:ff9b::192.0.2.1, fills two groups.
    const tail = end === "" ? 0 : end.split(":").length + (end.includes(".") ? 1 : 0);
    while (groups.length + tail < 8) groups.push("0");
    groups.push(...end.split(":"));
  }
  const firstFour = groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16));
  return `${firstFour.join(":")}::/64`;
}

/**
 * Each trusted proxy adds one address to the end of x-forwarded-for. Anything before
 * those was sent by the client and could be made up, so it is never used.
 */
export function chooseAddress(direct: string, forwarded: string, trustedProxies: number): string {
  if (trustedProxies === 0) return limitKey(direct);
  const sent = forwarded.split(",").map((address) => address.trim());
  return limitKey(sent.at(-trustedProxies) || direct);
}

export function clientAddressFrom(trustedProxies: number) {
  return (c: Context): string =>
    chooseAddress(
      getConnInfo(c).remote.address ?? "unknown",
      c.req.header("x-forwarded-for") ?? "",
      trustedProxies,
    );
}
