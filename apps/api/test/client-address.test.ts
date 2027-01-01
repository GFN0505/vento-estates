import { expect, test } from "vitest";
import { chooseAddress, limitKey } from "../src/client-address.ts";

test.each([
  ["203.0.113.9", "203.0.113.9"],
  ["::ffff:203.0.113.9", "203.0.113.9"],
  ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
  ["2001:0DB8:1:2::1", "2001:db8:1:2::/64"],
  ["2001:db8::1", "2001:db8:0:0::/64"],
  ["::1", "0:0:0:0::/64"],
  ["fe80::1%en0", "fe80:0:0:0::/64"],
  ["64:ff9b::192.0.2.1", "64:ff9b:0:0::/64"],
  ["::ffff:cb00:7109", "203.0.113.9"],
  ["203.0.113.9:51234", "203.0.113.9"],
  ["[2001:db8:1:2::1]:443", "2001:db8:1:2::/64"],
  ["unknown", "unknown"],
])("%s is counted as %s", (address, key) => expect(limitKey(address)).toBe(key));

test("only addresses added by our own proxies are believed", () => {
  const forged = "1.1.1.1, 203.0.113.9";
  expect(chooseAddress("10.0.0.1", forged, 0)).toBe("10.0.0.1");
  expect(chooseAddress("10.0.0.1", forged, 1)).toBe("203.0.113.9");
  expect(chooseAddress("10.0.0.1", "", 1)).toBe("10.0.0.1");
  expect(chooseAddress("10.0.0.1", "203.0.113.9", 2)).toBe("10.0.0.1");
});
