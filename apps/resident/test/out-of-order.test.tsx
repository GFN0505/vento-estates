import { act, fireEvent, screen } from "expo-router/testing-library";
import { AppState, BackHandler } from "react-native";
import { session } from "../src/session.ts";
import {
  addRoute,
  answer,
  bola,
  bolaRoute,
  button,
  flat2,
  home,
  homeRoute,
  homes,
  house14,
  later,
  lost,
  noButton,
  obi,
  ok,
  onPhone,
  open,
  openSignedIn,
  press,
  refused,
  removeBola,
  see,
  sentTo,
  setOnline,
  signInAs,
  tapTwice,
  type,
  typeAndTap,
} from "./phone.ts";

// Answers that come late, and people who don't wait for them.

const listRoute = "GET /me/homes";
const house14Route = "GET /estate/my-homes/h14";

/** Comes back to the app, as after a call. */
let comeBack = async () => {};
beforeEach(() => {
  const watching: ((state: "active") => void)[] = [];
  const watch = jest.spyOn(AppState, "addEventListener").mockImplementation((_, changed) => {
    watching.push(changed as (state: "active") => void);
    return { remove: () => void watching.splice(watching.indexOf(changed as never), 1) } as never;
  });
  comeBack = () =>
    act(async () => {
      for (const changed of [...watching]) changed("active");
    });
  return () => watch.mockRestore();
});

const tokensSentTo = (route: string) => sentTo(route).map(({ headers }) => headers.authorization);

describe("signing out while something loads", () => {
  test("the home that comes late is never shown, to them or the next person", async () => {
    await openSignedIn();
    await see("Only you live here");
    const late = later(homeRoute);
    await press(/^My home/);
    await press("Back to Home");
    await press("Sign out");
    await see("See your home and who lives there.");

    answer(listRoute, homes(house14));
    answer(house14Route, home({ id: "h14", label: "House 14" }));
    await signInAs("the-next-token");
    await see("Baobab Close");
    await late.finish(home({ people: [bola] }));
    expect(screen.queryByText(/Flat 2|Acacia|1 other person/)).toBeNull();
    expect(tokensSentTo(house14Route)).toEqual(["Bearer the-next-token"]);
    expect(onPhone.get("session")).toBe("the-next-token");
    expect(onPhone.get("last-home")).toBe("e2/h14");
  });

  test("an old session that the server ends late doesn't sign the next person out", async () => {
    await openSignedIn();
    await see("Only you live here");
    const late = later(homeRoute);
    await press(/^My home/);
    await press("Back to Home");
    await press("Sign out");
    answer(listRoute, homes(house14));
    answer(house14Route, home({ id: "h14", label: "House 14" }));
    await signInAs("the-next-token");
    await see("Baobab Close");
    await late.finish(refused(401, "signed_out"));
    await see("Baobab Close");
    expect(onPhone.get("session")).toBe("the-next-token");
  });

  test("the last person's list that comes late leaves nothing on the phone", async () => {
    const late = later(listRoute);
    await openSignedIn();
    await press("Sign out");
    await see("See your home and who lives there.");
    await late.finish(homes(flat2));
    expect(screen).toHavePathname("/sign-in");
    expect(sentTo(homeRoute)).toEqual([]);
    expect(Object.fromEntries(onPhone)).toEqual({});
  });

  test("the last person's list that comes late isn't shown to the next, or kept for them", async () => {
    const late = later(listRoute);
    await openSignedIn();
    await press("Sign out");
    answer(listRoute, homes(house14));
    answer(house14Route, home({ id: "h14", label: "House 14" }));
    await signInAs("the-next-token");
    await see("Baobab Close");
    await late.finish(homes(flat2));
    expect(screen.queryByText(/Flat 2|Acacia/)).toBeNull();
    expect(onPhone.get("last-home")).toBe("e2/h14");
  });

  test("what they had read about is forgotten too", async () => {
    answer(homeRoute, home({ people: [obi] }));
    await openSignedIn();
    await press("Got it, close this notice");
    expect([...onPhone.keys()].sort()).toEqual(["estate-added", "last-home", "session"]);
    await press("Sign out");
    await see("See your home and who lives there.");
    expect(Object.fromEntries(onPhone)).toEqual({});
  });

  test("during Add: the answer changes nothing on Sign in", async () => {
    await openSignedIn();
    await press(/^My home/);
    await press("Add household member");
    await type("Full name", "Bola");
    await type("Phone number", "0801 000 0011");
    const late = later(addRoute);
    await press("Add household member");
    await act(async () => session.signOut());
    await see("See your home and who lives there.");
    await late.finish({ ...home({ people: [bola] }), status: 201 });
    expect(screen).toHavePathname("/sign-in");
    expect(screen.queryByText(/Bola/)).toBeNull();
    expect(onPhone.size).toBe(0);
  });
});

describe("switching homes while one loads", () => {
  beforeEach(() => {
    answer(listRoute, homes(flat2, house14));
    answer(house14Route, home({ id: "h14", label: "House 14", people: [] }));
  });

  test("the first home that comes late isn't shown in the second", async () => {
    const late = later(homeRoute);
    await openSignedIn();
    await press("Flat 2. Main tenant");
    await see("Loading…");
    await press("Choose another home");
    await press("House 14. Household member");
    await see("Only you live here");
    await late.finish(home({ people: [bola] }));
    await see("Only you live here");
    expect(screen.queryByText("Flat 2")).toBeNull();
    expect(onPhone.get("last-home")).toBe("e2/h14");
  });

  test.each(["no_home_access", "no_estate_access"] as const)(
    "%s for the first, when it comes late, leaves the second open",
    async (code) => {
      const late = later(homeRoute);
      await openSignedIn();
      await press("Flat 2. Main tenant");
      await press("Choose another home");
      await press("House 14. Household member");
      await see("Only you live here");
      await late.finish(refused(404, code));
      expect(screen.queryByText(/no longer have access/)).toBeNull();
      await see("Baobab Close");
      expect(onPhone.get("last-home")).toBe("e2/h14");
    },
  );

  test("a home they lost isn't offered, even when the list can't be loaded again", async () => {
    await openSignedIn();
    await press("Flat 2. Main tenant");
    await see("Only you live here");
    answer(homeRoute, refused(404, "no_home_access"));
    answer(listRoute, lost);
    await comeBack();
    await see(/^You no longer have access to Flat 2/);
    await see("House 14");
    expect(screen.queryByText("Flat 2")).toBeNull();
  });

  test("a list that comes late doesn't change the home they chose", async () => {
    await openSignedIn();
    const late = later(listRoute);
    await comeBack();
    await press("House 14. Household member");
    await see("Only you live here");
    onPhone.set("last-home", "e2/h14");
    await late.finish(homes(flat2));
    await see("Baobab Close");
    expect(onPhone.get("last-home")).toBe("e2/h14");
  });

  test("a double tap opens one home", async () => {
    await openSignedIn();
    await tapTwice(await button("House 14. Household member"));
    await see("Only you live here");
    await press("Choose another home");
    await see("Choose home");
  });
});

describe("leaving the app while something is saved", () => {
  async function openAdd() {
    await openSignedIn();
    await press(/^My home/);
    await press("Add household member");
    await type("Full name", "Bola");
    await type("Phone number", "0801 000 0011");
  }

  test("coming back during Add: the old home that comes last doesn't hide the new person", async () => {
    await openAdd();
    const adding = later(addRoute);
    await press("Add household member");
    const old = later(homeRoute);
    await comeBack();
    answer(homeRoute, home({ people: [bola] }));
    await adding.finish({ ...home({ people: [bola] }), status: 201 });
    await see(/^Bola was added/);
    await old.finish(home());
    await see("0801 000 0011");
    expect(sentTo(addRoute)).toHaveLength(1);
  });

  test("loads the home again, or the list", async () => {
    await openSignedIn();
    await see("Only you live here");
    answer(homeRoute, home({ people: [bola] }));
    await comeBack();
    await see("You and 1 other person");
    answer(homeRoute, refused(404, "no_home_access"));
    answer(listRoute, homes());
    await comeBack();
    await see("No home is linked to your number");
    answer(listRoute, homes(house14));
    await comeBack();
    await see("House 14");
  });

  test("going back during Add: My home says how it ended", async () => {
    await openAdd();
    const adding = later(addRoute);
    await press("Add household member");
    await press("Back to My home");
    answer(homeRoute, home({ people: [bola] }));
    await adding.finish({ ...home({ people: [bola] }), status: 201 });
    await see(/^Bola was added with 0801 000 0011/);
    expect(screen).toHavePathname("/my-home");
    await button("Remove Bola");
  });

  test("going back does nothing during an Add, so a refusal keeps what was typed", async () => {
    const listening: Parameters<typeof BackHandler.addEventListener>[1][] = [];
    const listen = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, work) => {
      listening.push(work);
      return { remove: () => void listening.splice(listening.indexOf(work), 1) };
    });
    await openAdd();
    const before = listening.length;
    const adding = later(addRoute);
    await press("Add household member");
    await press("Back to My home");
    // The last one to listen is asked first.
    expect(listening).toHaveLength(before + 1);
    expect(listening.at(-1)?.({ timeStamp: 0 } as never)).toBe(true);
    expect(screen).toHavePathname("/add-household-member");
    await adding.finish(refused(503, "busy", "This is busy with other changes."));
    await see("This is busy with other changes.");
    expect(screen.getByLabelText("Full name")).toHaveDisplayValue("Bola");
    expect(screen.getByLabelText("Phone number")).toHaveDisplayValue("0801 000 0011");
    expect(listening).toHaveLength(before);
    listen.mockRestore();
    await press("Back to My home");
    await see("Nobody yet. Add the people who live with you.");
    expect(sentTo(addRoute)).toHaveLength(1);
  });

  test("going back during an Add whose answer is lost: no second Add until we have looked", async () => {
    await openAdd();
    const adding = later(addRoute);
    await press("Add household member");
    await press("Back to My home");
    answer(homeRoute, lost);
    await adding.finish(lost);
    await see(/^We didn't get a clear answer, so we can't tell if Bola was added/);
    noButton("Add household member");
    // Coming back looks again by itself.
    answer(homeRoute, home({ people: [bola] }));
    await comeBack();
    await see(/^Bola was added with 0801 000 0011/);
  });
});

test("losing the home while a change is still being sent: can't tell if it was saved", async () => {
  answer(homeRoute, home({ people: [bola] }));
  await openSignedIn();
  await press(/^My home/);
  const saving = later(`PATCH ${bolaRoute}`);
  await fireEvent.press(await screen.findByRole("switch", { name: /^Bola/ }));
  answer(homeRoute, refused(404, "no_home_access"));
  answer(listRoute, homes());
  await comeBack();
  await see(/ask your estate's manager\. We can't tell if your last change was saved\.$/);
  await saving.finish(home({ people: [bola] }));
  await see("No home is linked to your number");
});

describe("one change after another", () => {
  test("nothing else can be changed while one thing is saved", async () => {
    answer(homeRoute, home({ people: [bola] }));
    await openSignedIn();
    await press(/^My home/);
    const route = `PATCH ${bolaRoute}`;
    const saving = later(route);
    const gate = { name: "Bola can answer gate requests" };
    await tapTwice(await screen.findByRole("switch", gate));
    expect(screen.getByRole("switch", gate)).toBeChecked();
    expect(screen.getByRole("switch", gate)).toBeDisabled();
    expect(await button("Remove Bola")).toBeDisabled();
    await saving.finish(refused(503, "busy", "This is busy with other changes."));
    await see("This is busy with other changes.");
    expect(screen.getByRole("switch", gate)).not.toBeChecked();
    expect(sentTo(route)).toHaveLength(1);
  });
});

describe("the session ends at any screen", () => {
  const ended = refused(401, "signed_out", "Please sign in.");
  async function expectSignedOut() {
    await see("You've been signed out. Sign in to carry on.");
    expect(screen).toHavePathname("/sign-in");
    expect(screen.queryByText(/Flat 2|Acacia|Bola/)).toBeNull();
    expect(onPhone.size).toBe(0);
  }

  test("Choose home", async () => {
    answer(listRoute, homes(flat2, house14));
    await openSignedIn();
    await see("Choose home");
    answer(listRoute, ended);
    await comeBack();
    await expectSignedOut();
  });
  test("with no home", async () => {
    answer(listRoute, homes());
    await openSignedIn();
    answer(listRoute, ended);
    await press("Check again");
    await expectSignedOut();
  });
  test("Home", async () => {
    await openSignedIn();
    await see("Only you live here");
    answer(homeRoute, ended);
    await comeBack();
    await expectSignedOut();
  });
  test.each(["add", "remove", "gate"] as const)("My home, during %s", async (what) => {
    answer(homeRoute, home({ people: [bola] }));
    await openSignedIn();
    await press(/^My home/);
    await see("0801 000 0011");
    if (what === "add") {
      answer(addRoute, ended);
      await press("Add household member");
      await type("Full name", "Uche");
      await type("Phone number", "0801 000 0012");
      await press("Add household member");
    } else if (what === "remove") {
      answer(`POST ${bolaRoute}/remove`, ended);
      await removeBola();
    } else {
      answer(`PATCH ${bolaRoute}`, ended);
      await fireEvent.press(await screen.findByRole("switch", { name: /^Bola/ }));
    }
    await expectSignedOut();
  });
});

describe("without internet at any screen", () => {
  test("Choose home and Home keep what was there, and My home and Add do too", async () => {
    answer(listRoute, homes(flat2, house14));
    answer(homeRoute, home({ people: [bola] }));
    await openSignedIn();
    await see("Choose home");
    await setOnline(false);
    const offline = /^You're offline\. Last updated \d\d:\d\d\.$/;
    await see(offline);
    expect(screen.getByText("House 14")).toBeTruthy();
    await setOnline(true);
    await press("Flat 2. Main tenant");
    await see("You and 1 other person");
    await setOnline(false);
    await see(offline);
    await press(/^My home/);
    await see(offline);
    expect(screen.getByText("0801 000 0011")).toBeTruthy();
    await press("Add household member");
    await see(offline);
    await type("Full name", "Uche");
    expect(screen.getByLabelText("Full name")).toHaveDisplayValue("Uche");
  });

  test("a home that was never loaded says there is no internet", async () => {
    answer(listRoute, homes(flat2, house14));
    await openSignedIn();
    await see("Choose home");
    await setOnline(false);
    await press("Flat 2. Main tenant");
    await see("We couldn't load your home");
    await see("You have no internet. Connect, then try again.");
  });

  test("the switch goes back, and nothing is sent", async () => {
    answer(homeRoute, home({ people: [bola] }));
    await openSignedIn();
    await press(/^My home/);
    await see("0801 000 0011");
    await setOnline(false);
    await fireEvent.press(await screen.findByRole("switch", { name: /^Bola/ }));
    await see("You have no internet, so nothing was saved. Connect, then try again.");
    expect(screen.getByRole("switch", { name: /^Bola/ })).not.toBeChecked();
    expect(sentTo(`PATCH ${bolaRoute}`)).toEqual([]);
  });
});

describe("tapping straight after typing, on a slow phone", () => {
  test("Add uses the corrected number on the screen, not the one before it", async () => {
    await openSignedIn();
    await press(/^My home/);
    await press("Add household member");
    await type("Full name", "Bola");
    await type("Phone number", "0801 000 0012");
    answer(addRoute, refused(503, "busy", "This is busy with other changes."));
    await typeAndTap(
      screen.getByLabelText("Phone number"),
      "0801 000 0011",
      await button("Add household member"),
    );
    await see("This is busy with other changes.");
    expect(sentTo(addRoute).map(({ body }) => body)).toEqual([
      { fullName: "Bola", phone: "+2348010000011" },
    ]);
  });

  test("Sign in asks for a code for the number on the screen", async () => {
    answer("POST /auth/code", ok({ requestId: "q1", message: "" }));
    await open();
    await type("Phone number", "0801 000 0012");
    await typeAndTap(
      screen.getByLabelText("Phone number"),
      "0801 000 0011",
      await button("Send code"),
    );
    await see("Enter your code");
    expect(sentTo("POST /auth/code")[0]?.body).toEqual({ phone: "0801 000 0011" });

    answer("POST /auth/verify", refused(401, "wrong_code", "That code is wrong or has expired."));
    await type("6-digit code", "111111");
    await typeAndTap(screen.getByLabelText("6-digit code"), "222222", await button("Sign in"));
    await see(/^That code is wrong/);
    expect(sentTo("POST /auth/verify")[0]?.body).toMatchObject({ code: "222222" });
  });
});

describe("the list of homes", () => {
  test("coming back with a home open finds a second home", async () => {
    await openSignedIn();
    await see("Only you live here");
    noButton("Choose another home");
    answer(listRoute, homes(flat2, house14));
    await comeBack();
    await press("Choose another home");
    await see("House 14");
  });

  test("a home they lost isn't offered after the list was loaded again", async () => {
    answer(listRoute, () => homes({ ...flat2 }, { ...house14 }));
    await openSignedIn();
    await press("Flat 2. Main tenant");
    await see("Only you live here");
    await comeBack();
    answer(listRoute, lost);
    answer(homeRoute, refused(404, "no_home_access"));
    await press(/^My home/);
    await see(/^You no longer have access to Flat 2/);
    await see("House 14");
    expect(screen.queryByText("Flat 2")).toBeNull();
  });
});
