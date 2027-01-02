import type { MyHomes } from "@vento-living/contracts";
import { type Api, createApi, type Saved } from "@vento-living/ui-mobile";
import { createHomes } from "../src/homes.ts";
import { answer, bola, flat2, home, homeRoute, homes, later, sent } from "./phone.ts";

// Everything for one person stops when they sign out, whatever is still on its way.

const listRoute = "GET /me/homes";
function make() {
  const connection = { address: "https://api.example.test", isOnline: async () => true };
  const api: Api = createApi(connection, { token: "made-up-token", onSignedOut: () => {} });
  const written: string[] = [];
  const saved: Saved = {
    read: async () => null,
    write: async (key) => void written.push(key),
    remove: async (key) => void written.push(`no ${key}`),
  };
  return { made: createHomes(api, saved), written };
}
const place = flat2 as MyHomes["homes"][number];

test("once stopped, it opens, sends and saves nothing", async () => {
  const { made, written } = make();
  const late = later(listRoute);
  const started = made.start();
  await Promise.resolve();
  await new Promise((done) => setTimeout(done));
  made.stop();
  await late.finish(homes(flat2));
  await started;
  const before = sent.length;
  await made.reload();
  made.choose(place);
  made.chooseAnother();
  made.markSeen("h2", [bola]);
  expect(made.chosen.get()).toEqual({ home: undefined, notice: undefined });
  expect(sent).toHaveLength(before);
  expect(written).toEqual([]);
});

test("once stopped, a home that is refused late changes nothing", async () => {
  const { made, written } = make();
  await made.start();
  const open = made.chosen.get().home;
  const late = later(homeRoute);
  const reloaded = open?.reload();
  made.stop();
  const before = written.length;
  await late.finish({
    status: 404,
    body: { error: { code: "no_home_access", message: "", requestId: "r" } },
  });
  await reloaded;
  expect(made.chosen.get()).toEqual({ home: open, notice: undefined });
  expect(written).toHaveLength(before);
});

test("started again, as React does in development, it works as usual", async () => {
  answer(homeRoute, home({ people: [bola] }));
  const { made, written } = make();
  void made.start();
  made.stop();
  await made.start();
  expect(made.chosen.get().home?.place).toEqual(flat2);
  expect(written).toEqual(["last-home"]);
  made.markSeen("h2", [bola]);
  expect(made.seen.get()).toEqual({ h2: bola.since });
});
