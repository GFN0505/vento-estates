import { expect, test, vi } from "vitest";
import { saved } from "../src/saved.ts";

const phone = vi.hoisted(() => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "only this phone, while it is unlocked",
  getItemAsync: vi.fn(async () => "made-up-token"),
  setItemAsync: vi.fn(async () => {}),
  deleteItemAsync: vi.fn(async () => {}),
}));
vi.mock("expo-secure-store", () => phone);

test("everything saved stays on this phone, and is read only while it is unlocked", async () => {
  const options = { keychainAccessible: phone.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
  await saved.write("session", "made-up-token");
  expect(phone.setItemAsync).toHaveBeenCalledWith("session", "made-up-token", options);
  await expect(saved.read("session")).resolves.toBe("made-up-token");
  expect(phone.getItemAsync).toHaveBeenCalledWith("session", options);
  await saved.remove("session");
  expect(phone.deleteItemAsync).toHaveBeenCalledWith("session", options);
});
