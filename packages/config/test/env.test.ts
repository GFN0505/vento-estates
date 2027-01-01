import { describe, expect, test } from "vitest";
import { loadApiEnv, loadStaffEnv } from "../src/index.ts";

describe("staff server settings", () => {
  const production = {
    NODE_ENV: "production",
    PLATFORM_DATABASE_URL: "postgres://x",
    STAFF_ORIGIN: "https://staff.example.com",
    TRUSTED_PROXY_COUNT: "1",
  };

  test("local work needs only the database address", () => {
    const { NODE_ENV, PLATFORM_DATABASE_URL } = { ...production, NODE_ENV: "development" };
    expect(loadStaffEnv({ NODE_ENV, PLATFORM_DATABASE_URL })).toEqual({
      NODE_ENV,
      PLATFORM_DATABASE_URL,
      STAFF_PORT: 8788,
      STAFF_ORIGIN: "http://localhost:5175",
      HOST: "127.0.0.1",
      TRUSTED_PROXY_COUNT: 0,
    });
  });

  test("production loads when everything is set", () => {
    expect(loadStaffEnv(production).STAFF_ORIGIN).toBe("https://staff.example.com");
  });

  test.each([
    ["STAFF_ORIGIN", undefined],
    ["NODE_ENV", undefined],
    ["NODE_ENV", "prod"],
    ["STAFF_ORIGIN", ""],
    ["STAFF_ORIGIN", "http://staff.example.com"],
    ["STAFF_ORIGIN", "https://staff.example.com, https://evil.example"],
    ["STAFF_ORIGIN", "https://staff.example.com/"],
    ["STAFF_ORIGIN", "https://staff.example.com/sign-in"],
    ["TRUSTED_PROXY_COUNT", undefined],
    ["PLATFORM_DATABASE_URL", undefined],
    ["DATABASE_URL", "postgres://x"],
    ["MIGRATION_DATABASE_URL", "postgres://x"],
  ])("production refuses %s set to %s", (name, value) => {
    expect(() => loadStaffEnv({ ...production, [name]: value })).toThrow(`  ${name}: `);
  });
});

test.each(["PLATFORM_DATABASE_URL", "MIGRATION_DATABASE_URL"])(
  "the API refuses %s in production, and never prints it",
  (name) => {
    const settings = { NODE_ENV: "production", [name]: "postgres://secret" };
    expect(() => loadApiEnv(settings)).toThrow(`  ${name}: must not`);
    expect(() => loadApiEnv(settings)).not.toThrow("secret");
    expect(() => loadApiEnv({ ...settings, NODE_ENV: "test" })).not.toThrow(`  ${name}: must not`);
  },
);
