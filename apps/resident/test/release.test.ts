import { spawnSync } from "node:child_process";
import config from "../app.config.ts";
import { redirectSystemPath } from "../src/app/+native-intent.ts";
import {
  addRoute,
  answer,
  bola,
  home,
  homeRoute,
  lost,
  ok,
  open,
  press,
  refused,
  see,
  type,
} from "./phone.ts";

// What the app is allowed to do on someone's phone, and where it may send a session token.

const right = process.env.EXPO_PUBLIC_API_URL;
const inDevelopment = __DEV__;
afterEach(() => {
  process.env.EXPO_PUBLIC_API_URL = right;
  Object.assign(globalThis, { __DEV__: inDevelopment });
});
/** Opens the app's session code again, as when the app starts. */
function start(address: string | undefined, isDevelopment: boolean) {
  Object.assign(globalThis, { __DEV__: isDevelopment });
  if (address === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  else process.env.EXPO_PUBLIC_API_URL = address;
  jest.isolateModules(() => void require("../src/session.ts"));
}

test.each([undefined, "", "http://api.example.test", "http://10.0.2.2:8797"])(
  "a release with the address %j stops as soon as it opens",
  (address) => expect(() => start(address, false)).toThrow("EXPO_PUBLIC_API_URL must be https://"),
);

test("a release opens with https, and a development build with http too", () => {
  expect(() => start("https://api.example.test", false)).not.toThrow();
  expect(() => start("http://10.0.2.2:8797", true)).not.toThrow();
});

test("a link opens the app where it always starts, and does nothing when it is open", () => {
  for (const path of ["ventoliving://my-home", "ventoliving://add-household-member?phone=0801"]) {
    expect(redirectSystemPath({ path, initial: true })).toBe("/");
    expect(redirectSystemPath({ path, initial: false })).toBeNull();
  }
});

test("the session token can't leave in a backup, and the app asks for nothing it doesn't use", () => {
  expect(config.android?.allowBackup).toBe(false);
  expect(config.android?.permissions ?? []).toEqual([]);
  expect(config.android?.blockedPermissions).toEqual(
    expect.arrayContaining([
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.SYSTEM_ALERT_WINDOW",
    ]),
  );
  expect(config.ios?.infoPlist?.NSAppTransportSecurity).toBeUndefined();
});

test("signing in and adding someone, well or badly, writes no name, number, code or token to a log", async () => {
  const logs = (["log", "info", "warn", "error", "debug"] as const).map((each) =>
    jest.spyOn(console, each).mockImplementation(() => {}),
  );
  answer("POST /auth/code", ok({ requestId: "q1", message: "" }));
  answer("POST /auth/verify", lost);
  await open();
  await type("Phone number", "0801 000 0001");
  await press("Send code");
  await type("6-digit code", "123456");
  await press("Sign in");
  await see(/^We lost the connection/);
  answer("POST /auth/verify", ok({ token: "made-up-token" }));
  await press("Sign in");
  await press(/^My home/);
  await press("Add household member");
  await type("Full name", "Bola");
  await type("Phone number", "0801 000 0011");
  answer(addRoute, refused(409, "changed", "Something went wrong."));
  await press("Add household member");
  await see("Something went wrong.");
  answer(addRoute, () => {
    answer(homeRoute, home({ people: [bola] }));
    return lost;
  });
  await press("Add household member");
  await see(/^Bola was added/);
  const written = JSON.stringify(logs.flatMap((each) => each.mock.calls));
  for (const each of logs) each.mockRestore();
  expect(written).not.toMatch(/Bola|801\D?000|made-up-token|123456/);
});

test.each([
  "",
  "http://api.example.test",
  "https://",
  "https://api.example.test/",
  "https://api.example.test/v1",
  "https://api.example.test?a=1",
  "https://api.example.test#a",
  "https://someone@api.example.test",
])("the release build refuses %j, as the app does", (address) => {
  const env = { ...process.env, EXPO_PUBLIC_API_URL: address };
  const { status, stderr } = spawnSync("./build-android.sh", ["release"], { env });
  expect(status).toBe(1);
  expect(String(stderr)).toContain("with nothing after it");
  expect(() => start(address, false)).toThrow("with nothing after it");
});

test("another app can't put its screen in our place, and a new text size keeps what was typed", async () => {
  const activity = { $: { "android:name": ".MainActivity", "android:configChanges": "keyboard" } };
  const intent = {
    action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
    category: [{ $: { "android:name": "android.intent.category.LAUNCHER" } }],
  };
  const change = (config as unknown as Mods).mods.android.manifest;
  const made = await change({
    ...config,
    modRequest: {},
    modResults: {
      manifest: { application: [{ activity: [{ ...activity, "intent-filter": [intent] }] }] },
    },
  });
  const [main] = made.modResults.manifest.application[0]?.activity ?? [];
  expect(main?.$["android:taskAffinity"]).toBe("");
  expect(main?.$["android:configChanges"]).toMatch(/^keyboard\|.*fontScale/);
});
type Manifest = {
  manifest: {
    application: { activity: { $: Record<string, string>; "intent-filter": unknown }[] }[];
  };
};
type Mods = {
  mods: { android: { manifest: (config: object) => Promise<{ modResults: Manifest }> } };
};
