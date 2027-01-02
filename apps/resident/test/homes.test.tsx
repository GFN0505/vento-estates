import { screen } from "expo-router/testing-library";
import {
  answer,
  flat2,
  flat9,
  home,
  homeRoute,
  homes,
  house14,
  lost,
  myHome,
  ngozi,
  noButton,
  obi,
  ok,
  onPhone,
  openSignedIn,
  press,
  refused,
  see,
  setOnline,
} from "./phone.ts";

const listRoute = "GET /me/homes";

describe("choosing a home", () => {
  test("several are grouped by estate, and the choice is remembered", async () => {
    answer(listRoute, homes(flat2, flat9, house14));
    await openSignedIn();
    await see("Choose home");
    expect(screen.getAllByRole("header").map((each) => each.props.children)).toEqual([
      "Choose home",
      "Acacia Gardens",
      "Baobab Close",
    ]);
    expect(screen.getByText("Owner, lives elsewhere")).toBeTruthy();
    await press("Flat 2. Main tenant");
    await see("Only you live here");
    expect(onPhone.get("last-home")).toBe("e1/h2");
  });

  test("the last choice opens by itself, and another can be chosen", async () => {
    onPhone.set("last-home", "e1/h2");
    answer(listRoute, homes(flat2, house14));
    await openSignedIn();
    await see("Only you live here");
    await press("Choose another home");
    await see("Baobab Close");
    expect(screen).toHavePathname("/choose-home");
  });

  test("nobody with one home is asked", async () => {
    await openSignedIn();
    await see("Only you live here");
    noButton("Choose another home");
  });

  test("with no home it says who to ask", async () => {
    answer(listRoute, homes());
    await openSignedIn();
    await see("No home is linked to your number");
    answer(listRoute, homes(flat2));
    await press("Check again");
    await see("Only you live here");
  });

  test("some missing: it says so, opens nothing by itself, and forgets nothing", async () => {
    onPhone.set("last-home", "e1/h2");
    answer(listRoute, ok({ incomplete: true, homes: [house14] }));
    await openSignedIn();
    await see("Some of your homes couldn't be loaded. You still have them.");
    expect(screen.getByText("House 14")).toBeTruthy();
    expect(onPhone.get("last-home")).toBe("e1/h2");
    answer(listRoute, homes(flat2, house14));
    await press("Try again");
    await see("Only you live here");
  });

  test("the last home opens even when others are missing", async () => {
    onPhone.set("last-home", "e1/h2");
    answer(listRoute, ok({ incomplete: true, homes: [flat2] }));
    await openSignedIn();
    await see("Only you live here");
    await press("Choose another home");
    await see("Some of your homes couldn't be loaded. You still have them.");
  });

  test("a last home that has gone isn't opened", async () => {
    onPhone.set("last-home", "e1/gone");
    answer(listRoute, homes(flat2, house14));
    await openSignedIn();
    await see("Choose home");
  });

  test.each([
    [
      "the server is busy",
      refused(503, "busy", "This is busy. Try again."),
      "We're busy right now. Try again in a moment.",
    ],
    ["there is no answer", lost, "We couldn't connect. Check your internet, then try again."],
  ] as const)("says what is wrong when %s", async (_, problem, words) => {
    answer(listRoute, problem);
    await openSignedIn();
    await see("We couldn't load your homes");
    await see(words);
    answer(listRoute, homes(flat2));
    await press("Try again");
    await see("Only you live here");
  });

  test("loads by itself when the internet comes back", async () => {
    await setOnline(false);
    await openSignedIn();
    await see("You have no internet. Connect, then try again.");
    await setOnline(true);
    await see("Only you live here");
  });
});

describe("Home", () => {
  test("shows a problem, then the home", async () => {
    answer(homeRoute, lost);
    await openSignedIn();
    await see("We couldn't load your home");
    answer(homeRoute, home());
    await press("Try again");
    await see("Only you live here");
  });

  test("offline keeps what was there, and says how old it is", async () => {
    await openSignedIn();
    await see("Only you live here");
    await setOnline(false);
    await see(/^You're offline\. Last updated \d\d:\d\d\.$/);
    expect(screen.getByText("Only you live here")).toBeTruthy();
  });

  test("says when access ends", async () => {
    answer(homeRoute, home({ me: { ...myHome().me, lastDay: "2027-01-31" } }));
    await openSignedIn();
    await see("Your last day at Flat 2 is 31 Jan 2027.");
  });

  test("tells them once about people the estate added", async () => {
    answer(homeRoute, home({ people: [ngozi, obi] }));
    await openSignedIn();
    await see(
      "The estate added Ngozi and Obi to your home. If you don't know someone, tell your estate's manager.",
    );
    await press("Got it, close this notice");
    expect(screen.queryByText(/The estate added/)).toBeNull();
    expect(JSON.parse(onPhone.get("estate-added") ?? "")).toEqual({ h2: obi.since });

    // Someone else is added later.
    const later = { ...obi, id: "o-uche", name: "Uche", since: "2027-01-03T09:00:00.000Z" };
    answer(homeRoute, home({ people: [ngozi, obi, later] }));
    await press(/^My home/);
    await see(/^The estate added Uche to your home\./);
  });

  test.each(["no_home_access", "no_estate_access"] as const)(
    "%s closes the home, says who to ask, and leaves the others",
    async (code) => {
      onPhone.set("last-home", "e1/h2");
      answer(listRoute, homes(flat2, house14));
      await openSignedIn();
      await see("Only you live here");
      answer(homeRoute, refused(404, code));
      answer(listRoute, homes(house14));
      await press(/^My home/);
      await see(
        "You no longer have access to Flat 2. If this is a mistake, ask your estate's manager.",
      );
      // One home is left, but they should read this first.
      expect(screen).toHavePathname("/choose-home");
      expect(screen.queryByText("Flat 2")).toBeNull();
      expect(onPhone.has("last-home")).toBe(false);
      expect(onPhone.get("session")).toBe("made-up-token");
      answer("GET /estate/my-homes/h14", home({ id: "h14", label: "House 14" }));
      await press("House 14. Household member");
      await see("Baobab Close");
    },
  );
});
