import { createApi } from "@vento-living/ui-mobile";
import { createOpenHome } from "../src/open-home.ts";
import { answer, bola, bolaRoute, flat2, home, homeRoute, lost, sent, sentTo } from "./phone.ts";

// The screens hide the buttons too. This is the rule itself, whichever button someone reaches.

function openFlat2() {
  const connection = { address: "https://api.example.test", isOnline: async () => true };
  const api = createApi(connection, { token: "made-up-token", onSignedOut: () => {} });
  return createOpenHome({ api, place: flat2, onAccessLost: () => {} });
}
const uche = { fullName: "Uche", phone: "+2348010000012", shownPhone: "0801 000 0012" };

test("after a lost answer nothing else is sent until the home has been loaded", async () => {
  answer(homeRoute, home({ people: [bola] }));
  const open = openFlat2();
  await open.reload();
  answer(`POST ${bolaRoute}/remove`, lost);
  answer(homeRoute, lost);
  await open.remove(bola);
  expect(open.status.get().lost).toBeDefined();

  const before = sent.length;
  await open.add(uche);
  await open.setAnswersGate(bola, true);
  await open.remove(bola);
  expect(sent).toHaveLength(before);

  answer(homeRoute, home({ people: [bola] }));
  await open.reload();
  expect(open.status.get()).toMatchObject({
    lost: undefined,
    message: {
      tone: "warning",
      text: "We didn't get a clear answer, and Bola hasn't been removed. Try again.",
    },
  });
  answer(`POST ${bolaRoute}/remove`, home());
  await open.remove(bola);
  expect(sentTo(`POST ${bolaRoute}/remove`)).toHaveLength(2);
  expect(open.home.get().data?.people).toEqual([]);
});
