import type { ErrorCode, Housemate, MyHome, MyHomes } from "@vento-living/contracts";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Alert } from "react-native";
import type { TestInstance } from "test-renderer";
import { session } from "../src/session.ts";

// Made-up people, and a stand-in for the API that answers as each test says. The real API is used
// on the emulator: see docs/RUNBOOK.md.

const { values, setConnected } = {
  ...jest.requireMock<{ values: Map<string, string> }>("expo-secure-store"),
  ...jest.requireMock<{ setConnected: (isConnected: boolean) => void }>("expo-network"),
};
/** What is saved on the phone. */
export const onPhone = values;
export const setOnline = (isOnline: boolean) => act(async () => setConnected(isOnline));

type Place = MyHomes["homes"][number];
export const flat2: Place = {
  estateId: "e1",
  estateName: "Acacia Gardens",
  homeId: "h2",
  label: "Flat 2",
  kind: "tenant",
  livesHere: true,
};
export const flat9: Place = {
  ...flat2,
  homeId: "h9",
  label: "Flat 9",
  kind: "owner",
  livesHere: false,
};
export const house14: Place = {
  ...flat2,
  estateId: "e2",
  estateName: "Baobab Close",
  homeId: "h14",
  label: "House 14",
  kind: "household",
};

const since = "2027-01-02T09:00:00.000Z";
/** Tunde, the tenant of Flat 2, added Bola with this number. */
export const bola: Housemate = {
  id: "o-bola",
  name: "Bola",
  kind: "household",
  lastDay: null,
  since,
  addedByEstate: false,
  mine: { phone: "+2348010000011", answersGate: false },
};
/** The estate added Obi to Tunde's household. */
export const obi: Housemate = {
  ...bola,
  id: "o-obi",
  name: "Obi",
  addedByEstate: true,
  mine: { phone: null, answersGate: true },
};
/** The owner, who lives here too. */
export const ngozi: Housemate = {
  ...obi,
  id: "o-ngozi",
  name: "Ngozi",
  kind: "owner",
  since: "2027-01-01T09:00:00.000Z",
  mine: null,
};
export const myHome = (part: Partial<MyHome> = {}): MyHome => ({
  id: flat2.homeId,
  label: flat2.label,
  canManage: true,
  me: { id: "o-tunde", kind: "tenant", livesHere: true, lastDay: null, answersGate: true },
  placesLeft: 9,
  people: [],
  ...part,
});

type Answer = { status: number; body?: unknown };
export const ok = (body: unknown, status = 200): Answer => ({ status, body });
export const homes = (...list: Place[]) => ok({ incomplete: false, homes: list });
export const home = (part?: Partial<MyHome>) => ok({ home: myHome(part) });
export const refused = (status: number, code: ErrorCode, message = `About ${code}.`): Answer => ({
  status,
  body: { error: { code, message, requestId: "r" } },
});
/** The connection drops, so nobody can tell what the server did. */
export const lost = "lost" as const;

type Result = Answer | typeof lost;
const routes = new Map<string, () => Result | Promise<Result>>();
export const sent: { route: string; body: unknown; headers: Record<string, string> }[] = [];
export const sentTo = (route: string) => sent.filter((each) => each.route === route);

/** What a route answers from now on. */
export function answer(route: string, next: Result | (() => Result | Promise<Result>)) {
  routes.set(route, typeof next === "function" ? next : () => next);
}
/** The next request to a route waits until the test finishes it. Later ones answer as before. */
export function later(route: string) {
  const before = routes.get(route);
  let give = (_: Result) => {};
  const waiting = new Promise<Result>((done) => (give = done));
  routes.set(route, () => {
    if (before) routes.set(route, before);
    return waiting;
  });
  return { finish: (result: Result) => act(async () => give(result)) };
}

export const homeRoute = "GET /estate/my-homes/h2";
export const addRoute = "POST /estate/my-homes/h2/household";
export const bolaRoute = "/estate/my-homes/h2/household/o-bola";

beforeEach(() => {
  values.clear();
  setConnected(true);
  routes.clear();
  sent.length = 0;
  answer("GET /me/homes", homes(flat2));
  answer(homeRoute, home());
  answer("POST /auth/sign-out", { status: 204 });
  globalThis.fetch = jest.fn(async (url: string, options: RequestInit) => {
    const route = `${options.method} ${url.replace("https://api.example.test", "")}`;
    sent.push({
      route,
      body: options.body === undefined ? undefined : JSON.parse(String(options.body)),
      headers: options.headers as Record<string, string>,
    });
    const found = routes.get(route);
    if (!found) throw new Error(`The test has no answer for ${route}`);
    const result = await found();
    if (result === lost) throw new TypeError("Network request failed");
    return { status: result.status, json: async () => result.body };
  }) as unknown as typeof fetch;
});
afterEach(async () => {
  await act(async () => session.signOut());
});

export const open = () => renderRouter("./src/app");

/** Opens the app for someone who is signed in already. */
export async function openSignedIn() {
  const saved = Object.fromEntries(values);
  await session.signIn("made-up-token");
  for (const [key, value] of Object.entries(saved)) values.set(key, value);
  await open();
}

export const button = (name: string | RegExp) => screen.findByRole("button", { name });
export const press = async (name: string | RegExp) => fireEvent.press(await button(name));
const aTap = { nativeEvent: {}, stopPropagation() {}, persist() {} };
/** Two taps before the screen can change. The second finds the same button as the first. */
export const tapTwice = (found: TestInstance) =>
  act(async () => {
    found.props.onClick(aTap);
    found.props.onClick(aTap);
  });
/** The last letter and the tap reach a slow phone together, before the screen can change. */
export const typeAndTap = (field: TestInstance, text: string, found: TestInstance) =>
  act(async () => {
    field.props.onChangeText(text);
    found.props.onClick(aTap);
  });
export const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
/** Waits for it to show. */
export const see = (text: string | RegExp) => screen.findByText(text);
export const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).toBeNull();

/** Taps Remove for Bola, then Remove in the question. */
export async function removeBola() {
  const ask = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await press("Remove Bola");
  const choices = ask.mock.calls[0]?.[2];
  ask.mockRestore();
  await act(async () => choices?.find(({ text }) => text === "Remove")?.onPress?.());
}

/** From the Sign in screen. */
export async function signInAs(token: string) {
  answer("POST /auth/code", ok({ requestId: "q1", message: "" }));
  answer("POST /auth/verify", ok({ token }));
  await type("Phone number", "0801 000 0005");
  await press("Send code");
  await type("6-digit code", "123456");
  await press("Sign in");
}
