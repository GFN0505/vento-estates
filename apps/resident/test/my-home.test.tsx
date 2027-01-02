import { isolate } from "@vento-living/ui-mobile";
import { act, fireEvent, screen } from "expo-router/testing-library";
import { session } from "../src/session.ts";
import {
  addRoute,
  answer,
  bola,
  bolaRoute,
  button,
  home,
  homeRoute,
  later,
  lost,
  myHome,
  ngozi,
  noButton,
  obi,
  openSignedIn,
  press,
  refused,
  removeBola,
  see,
  sentTo,
  setOnline,
  tapTwice,
  type,
} from "./phone.ts";

async function openMyHome() {
  await openSignedIn();
  await press(/^My home/);
  await see("Your household");
}
const addButton = "Add household member";
const gateSwitch = () => screen.findByRole("switch", { name: "Bola can answer gate requests" });
describe("who lives here", () => {
  test("they can change their own household, and only see the others", async () => {
    answer(homeRoute, home({ people: [ngozi, bola, obi] }));
    await openMyHome();
    await see("0801 000 0011");
    expect(screen.getByText("Added by you")).toBeTruthy();
    expect(screen.getByText("Added by the estate")).toBeTruthy();
    expect(screen.getByText("Also living here")).toBeTruthy();
    await button("Remove Bola");
    await button("Remove Obi");
    noButton("Remove Ngozi");
    expect(screen.queryByRole("switch", { name: /Ngozi/ })).toBeNull();
    expect(screen.getByRole("switch", { name: /Obi/ })).toBeChecked();
  });

  test("nobody yet", async () => {
    await openMyHome();
    await see("Nobody yet. Add the people who live with you.");
    await button(addButton);
  });

  test("a full home offers no Add", async () => {
    answer(homeRoute, home({ people: [bola], placesLeft: 0 }));
    await openMyHome();
    await see(/^No more people can be added/);
    noButton(addButton);
  });

  test("a household member sees no people and no changes", async () => {
    const me = { ...myHome().me, kind: "household", answersGate: false } as const;
    answer(homeRoute, home({ canManage: false, placesLeft: null, me }));
    await openSignedIn();
    await press(/^My home/);
    await see("You can't answer gate requests.");
    expect(screen.queryByRole("switch")).toBeNull();
    noButton(addButton);
    noButton(/Remove/);
  });

  test("an owner living elsewhere sees no people and no changes", async () => {
    const me = { ...myHome().me, kind: "owner", livesHere: false } as const;
    answer(homeRoute, home({ canManage: false, placesLeft: null, me }));
    await openSignedIn();
    await press(/^My home\. You don't live here/);
    await see(/^Only the owner or tenant who lives here/);
    expect(screen.queryByText("Your household")).toBeNull();
    noButton(addButton);
  });
});

describe("the gate switch", () => {
  beforeEach(() => answer(homeRoute, home({ people: [bola] })));
  const on = { ...bola, mine: { phone: null, answersGate: true } };

  test("saves", async () => {
    await openMyHome();
    answer(`PATCH ${bolaRoute}`, home({ people: [on] }));
    await fireEvent.press(await gateSwitch());
    expect(await gateSwitch()).toBeChecked();
    expect(sentTo(`PATCH ${bolaRoute}`)[0]?.body).toEqual({ answersGate: true });
  });

  test("goes back when it is refused, and shows the server's words", async () => {
    await openMyHome();
    const words = "That is 30 changes in an hour. Please wait an hour, then try again.";
    answer(`PATCH ${bolaRoute}`, refused(429, "too_many_tries", words));
    await fireEvent.press(await gateSwitch());
    await see(words);
    expect(await gateSwitch()).not.toBeChecked();
  });

  test("after a lost answer, shows what was saved", async () => {
    await openMyHome();
    answer(`PATCH ${bolaRoute}`, () => {
      answer(homeRoute, home({ people: [on] }));
      return lost;
    });
    await fireEvent.press(await gateSwitch());
    expect(await gateSwitch()).toBeChecked();
    expect(screen.queryByText(/clear answer/)).toBeNull();
  });

  test("for someone who has left, says so", async () => {
    await openMyHome();
    answer(`PATCH ${bolaRoute}`, refused(409, "changed"));
    answer(homeRoute, home());
    await fireEvent.press(await gateSwitch());
    await see("Bola isn't in your home any more. Nothing was saved.");
  });
});

describe("removing someone", () => {
  beforeEach(() => answer(homeRoute, home({ people: [bola] })));

  test("asks first, then removes them", async () => {
    await openMyHome();
    answer(`POST ${bolaRoute}/remove`, home());
    answer(homeRoute, home());
    await removeBola();
    await see("Bola was removed.");
    expect(screen.queryByText("0801 000 0011")).toBeNull();
  });

  test("without internet nothing is sent", async () => {
    await openMyHome();
    await setOnline(false);
    await removeBola();
    await see("You have no internet, so nothing was saved. Connect, then try again.");
    expect(sentTo(`POST ${bolaRoute}/remove`)).toEqual([]);
  });

  test("after a lost answer, nothing can be changed until the home is here", async () => {
    await openMyHome();
    answer(`POST ${bolaRoute}/remove`, lost);
    answer(homeRoute, lost);
    await removeBola();
    await see(/^We didn't get a clear answer, so we can't tell if Bola was removed/);
    noButton(addButton);
    expect(await button("Remove Bola")).toBeDisabled();
    expect(await gateSwitch()).toBeDisabled();

    answer(homeRoute, home());
    await press("Check now");
    await see("Bola was removed.");
    await button(addButton);
  });

  test("losing the home after a lost answer doesn't say that nothing was saved", async () => {
    await openMyHome();
    answer(`POST ${bolaRoute}/remove`, lost);
    answer(homeRoute, refused(404, "no_home_access"));
    await removeBola();
    await see(
      "You no longer have access to Flat 2. If this is a mistake, ask your estate's manager. We can't tell if your last change was saved.",
    );
  });
});

describe("adding someone", () => {
  async function openAdd() {
    await openMyHome();
    await press(addButton);
    await see(/^We don't text people/);
  }
  async function fill(name = "Bola", phone = "0801 000 0011") {
    await type("Full name", name);
    await type("Phone number", phone);
  }
  const expectTyped = (name: string, phone: string) => {
    expect(screen.getByLabelText("Full name")).toHaveDisplayValue(name);
    expect(screen.getByLabelText("Phone number")).toHaveDisplayValue(phone);
  };

  test("checks what was typed before sending it", async () => {
    await openAdd();
    await press(addButton);
    await see("Enter a name.");
    await see("Enter a full phone number, such as 0803 123 4567.");
    expect(sentTo(addRoute)).toEqual([]);
  });

  test("adds them, and shows the number in the home", async () => {
    await openAdd();
    await fill("  Bola ");
    answer(addRoute, { ...home({ people: [bola] }), status: 201 });
    answer(homeRoute, home({ people: [bola] }));
    await press(addButton);
    await see(
      "Bola was added with 0801 000 0011. We don't text people when you add them, so let them know yourself.",
    );
    expect(screen).toHavePathname("/my-home");
    expect(sentTo(addRoute)[0]?.body).toEqual({ fullName: "Bola", phone: "+2348010000011" });
    expect(sentTo(addRoute)[0]?.headers["x-estate-id"]).toBe("e1");
  });

  test("a double tap sends one request", async () => {
    await openAdd();
    await fill();
    let finish = () => {};
    answer(
      addRoute,
      () =>
        new Promise((done) => (finish = () => done({ ...home({ people: [bola] }), status: 201 }))),
    );
    await press(addButton);
    await press("Adding…");
    await act(async () => finish());
    await see(/^Bola was added/);
    expect(sentTo(addRoute)).toHaveLength(1);
  });

  test.each([
    ["busy", 503, "This is busy with other changes. Nothing was changed. Try again."],
    ["too_many_tries", 429, "That is 10 tries in an hour. Please wait an hour, then try again."],
    [
      "own_number",
      409,
      "That is your own phone number. Enter the number of the person you're adding.",
    ],
    ["household_full", 409, "Residents have added 10 people to this home."],
    ["invalid_input", 400, "Use letters, numbers and normal punctuation."],
  ] as const)(
    "%s shows the server's words, and keeps what was typed",
    async (code, status, words) => {
      await openAdd();
      await fill();
      answer(addRoute, refused(status, code, words));
      await press(addButton);
      await see(words);
      expectTyped("Bola", "0801 000 0011");
    },
  );

  test("without internet nothing is sent, and it isn't sent later", async () => {
    await openAdd();
    await fill();
    await setOnline(false);
    await press(addButton);
    await see("You have no internet, so nothing was saved. Connect, then try again.");
    await setOnline(true);
    expectTyped("Bola", "0801 000 0011");
    expect(sentTo(addRoute)).toEqual([]);
  });

  test("a lost answer that was saved: says they were added", async () => {
    await openAdd();
    await fill();
    answer(addRoute, () => {
      answer(homeRoute, home({ people: [bola] }));
      return lost;
    });
    await press(addButton);
    await see(/^Bola was added with 0801 000 0011/);
    expect(screen).toHavePathname("/my-home");
    expect(sentTo(addRoute)).toHaveLength(1);
  });

  test("a lost answer that wasn't saved: shows who is here beside Add", async () => {
    answer(homeRoute, home({ people: [ngozi] }));
    await openAdd();
    await fill();
    answer(addRoute, lost);
    await press(addButton);
    await see(/^We didn't get a clear answer, but Bola isn't in your home now/);
    await see("In your home now");
    expect(screen.getByText("Ngozi")).toBeTruthy();
    expectTyped("Bola", "0801 000 0011");
    await button(addButton);
  });

  test("a lost answer and no way to look: no Add anywhere until the home is here", async () => {
    await openAdd();
    await fill();
    answer(addRoute, lost);
    answer(homeRoute, lost);
    await press(addButton);
    await see(/^We didn't get a clear answer, so we can't tell if Bola was added/);
    noButton(addButton);
    await type("Phone number", "0801 000 0012");
    noButton(addButton);
    await press("Back to My home");
    await see(/^We didn't get a clear answer, so we can't tell if Bola was added/);
    noButton(addButton);

    // It had been saved with the first number.
    answer(homeRoute, home({ people: [bola] }));
    await press("Check now");
    await see(/^Bola was added with 0801 000 0011/);
    await button(addButton);
    expect(sentTo(addRoute)).toHaveLength(1);
  });

  test("the same number with the name changed between two tries", async () => {
    await openAdd();
    await fill("Bola Ade");
    answer(addRoute, refused(409, "already_in_home", "This person is already in this home."));
    answer(homeRoute, home({ people: [bola] }));
    await press(addButton);
    await see("You already added this number as Bola.");
    await see("In your home now");
    expect(screen.getByText("Bola")).toBeTruthy();
    expect(screen.getByText("0801 000 0011")).toBeTruthy();
  });

  test("a pasted number that shows as another one is not sent", async () => {
    await openAdd();
    await fill();
    await type("Phone number", "0801\u202e234\u202c5678");
    await press(addButton);
    await see("This number has hidden characters. Clear it, then type it.");
    expect(sentTo(addRoute)).toEqual([]);
  });

  test("an old list is never shown as who is there now", async () => {
    await openAdd();
    await fill();
    answer(addRoute, refused(409, "already_in_home", "This person is already in this home."));
    answer(homeRoute, lost);
    await press(addButton);
    await see("This person is already in this home.");
    expect(screen.queryByText("In your home now")).toBeNull();
  });

  test("a number they didn't add themselves: never says who it is", async () => {
    answer(homeRoute, home({ people: [ngozi, obi] }));
    await openAdd();
    await fill();
    answer(addRoute, refused(409, "already_in_home", "This person is already in this home."));
    await press(addButton);
    await see("This person is already in this home.");
  });

  test("losing the home half way closes it and says that the change wasn't saved", async () => {
    await openAdd();
    await fill();
    answer(addRoute, refused(404, "no_home_access"));
    answer("GET /me/homes", { status: 200, body: { incomplete: false, homes: [] } });
    await press(addButton);
    await see(
      "You no longer have access to Flat 2. If this is a mistake, ask your estate's manager. Your last change wasn't saved.",
    );
    await see("No home is linked to your number");
  });

  test("no longer living there", async () => {
    await openAdd();
    await fill();
    answer(addRoute, refused(403, "not_allowed"));
    const me = { ...myHome().me, kind: "owner", livesHere: false } as const;
    answer(homeRoute, home({ canManage: false, placesLeft: null, me }));
    await press(addButton);
    await see("You can't add anyone now");
  });
  test("names keep their accents, their own script and their length", async () => {
    const long = "Oluwadamilọ́láolúwa ".repeat(6).normalize("NFC").trim();
    for (const name of ["Ṣadé Ọláyínká", "محمد عبد الله", long]) {
      await openAdd();
      await fill(name);
      answer(addRoute, { ...home({ people: [{ ...bola, name }] }), status: 201 });
      answer(homeRoute, home({ people: [{ ...bola, name }] }));
      await press(addButton);
      await see(new RegExp(`^${isolate(name.normalize("NFC"))} was added with 0801 000 0011`));
      expect(sentTo(addRoute).at(-1)?.body).toMatchObject({ fullName: name.normalize("NFC") });
      await button(`Remove ${name}`);
      await act(async () => session.signOut());
      await screen.unmount();
      answer(homeRoute, home());
    }
  });

  test.each(["0801 000 0011", "+234 801 000 0011", "234-801-000-0011", "(0801) 000-0011"])(
    "%s, however it is typed or pasted, is the same number",
    async (phone) => {
      await openAdd();
      await fill("Bola", phone);
      answer(addRoute, { ...home({ people: [bola] }), status: 201 });
      answer(homeRoute, home({ people: [bola] }));
      await press(addButton);
      await see(/^Bola was added with 0801 000 0011/);
      expect(sentTo(addRoute)[0]?.body).toMatchObject({ phone: "+2348010000011" });
    },
  );

  test("busy, then the same name and number again: added once", async () => {
    await openAdd();
    await fill();
    answer(addRoute, refused(503, "busy", "This is busy with other changes."));
    await press(addButton);
    await see("This is busy with other changes.");
    answer(addRoute, { ...home({ people: [bola] }), status: 201 });
    answer(homeRoute, home({ people: [bola] }));
    await press(addButton);
    await see(/^Bola was added with 0801 000 0011/);
    expect(sentTo(addRoute)[1]?.body).toEqual(sentTo(addRoute)[0]?.body);
  });
});

describe("a full household", () => {
  const ten = Array.from({ length: 10 }, (_, at) => ({
    ...bola,
    id: `o-${at}`,
    name: `Person ${at}`,
    mine: { phone: `+234801000002${at}`, answersGate: at === 3 },
  }));

  test("shows all ten, each with their own switch and Remove", async () => {
    answer(homeRoute, home({ people: ten, placesLeft: 0 }));
    await openMyHome();
    expect(screen.getAllByRole("switch")).toHaveLength(10);
    expect(screen.getAllByRole("button", { name: /^Remove Person \d$/ })).toHaveLength(10);
    expect(screen.getAllByRole("switch", { checked: true })).toHaveLength(1);
    noButton(addButton);
    answer("PATCH /estate/my-homes/h2/household/o-7", refused(503, "busy", "This is busy."));
    await fireEvent.press(screen.getByRole("switch", { name: /^Person 7/ }));
    await see("This is busy.");
    expect(sentTo("PATCH /estate/my-homes/h2/household/o-7")).toHaveLength(1);
  });
});

describe("Add, opened while a good message shows", () => {
  test("adding someone straight after removing someone opens the form and keeps it open", async () => {
    answer(homeRoute, home({ people: [bola] }));
    await openSignedIn();
    await press(/^My home/);
    await see("0801 000 0011");
    answer(`POST ${bolaRoute}/remove`, home());
    answer(homeRoute, home());
    await removeBola();
    await see("Bola was removed.");
    await press("Add household member");
    await see(/^We don't text people/);
    await type("Full name", "Uche");
    expect(screen).toHavePathname("/add-household-member");
    expect(screen.queryByText("Bola was removed.")).toBeNull();
  });

  test("adding two people, one after the other", async () => {
    await openSignedIn();
    await press(/^My home/);
    const uche = {
      ...bola,
      id: "o-uche",
      name: "Uche",
      mine: { phone: "+2348010000012", answersGate: false },
    };
    for (const [name, phone, people] of [
      ["Bola", "0801 000 0011", [bola]],
      ["Uche", "0801 000 0012", [bola, uche]],
    ] as const) {
      await press("Add household member");
      await see(/^We don't text people/);
      await type("Full name", name);
      await type("Phone number", phone);
      answer(addRoute, { ...home({ people: [...people] }), status: 201 });
      answer(homeRoute, home({ people: [...people] }));
      await press("Add household member");
      await see(new RegExp(`^${name} was added with ${phone}`));
      expect(screen).toHavePathname("/my-home");
    }
    expect(sentTo(addRoute)).toHaveLength(2);
  });
});

test("a number beside an Arabic name keeps its order", async () => {
  await openSignedIn();
  await press(/^My home/);
  await press("Add household member");
  await type("Full name", "Bola");
  await type("Phone number", "0801 000 0011");
  answer(addRoute, refused(409, "already_in_home", "This person is already in this home."));
  answer(homeRoute, home({ people: [{ ...bola, name: "فاطمة" }] }));
  await press("Add household member");
  const line = (await see(/0801 000 0011/)).props.children as string;
  // In one piece of text, the name turns the number round: "0011 000 0801". It needs its own
  // text, or a mark that keeps its direction.
  if (line.includes("فاطمة")) expect(line).toMatch(/[\u200e\u2066\u2068]0801 000 0011/);
  else expect(line).toBe("0801 000 0011");
});

describe("the question before removing", () => {
  beforeEach(() => answer(homeRoute, home({ people: [bola] })));
  const removeRoute = `POST ${bolaRoute}/remove`;

  test("says what will happen, and Go back removes nobody", async () => {
    await openMyHome();
    await press("Remove Bola");
    await see("Remove Bola?");
    await see(/^They lose access to Flat 2 straight away\. Their number is 0801 000 0011\./);
    await press("Go back");
    expect(screen.queryByText("Remove Bola?")).toBeNull();
    expect(sentTo(removeRoute)).toEqual([]);
  });

  test("the phone's Back button means Go back", async () => {
    await openMyHome();
    await press("Remove Bola");
    await see("Remove Bola?");
    await fireEvent(screen.getByLabelText("Remove Bola?"), "requestClose");
    expect(screen.queryByText("Remove Bola?")).toBeNull();
    expect(sentTo(removeRoute)).toEqual([]);
  });

  test("a double tap on Remove sends one request, and says whom it is about", async () => {
    await openMyHome();
    const removing = later(removeRoute);
    await press("Remove Bola");
    await tapTwice(await button("Remove"));
    expect(await button("Removing Bola…")).toBeDisabled();
    await removing.finish(home());
    await see("Bola was removed.");
    expect(sentTo(removeRoute)).toHaveLength(1);
  });
});

describe("when nobody can tell if a change was saved", () => {
  const away = { ...myHome().me, kind: "owner", livesHere: false } as const;
  const notManaging = home({ canManage: false, placesLeft: null, me: away });
  async function add(name = "Bola Ade") {
    await press(addButton);
    await see(/^We don't text people/);
    await type("Full name", name);
    await type("Phone number", "0801 000 0011");
    await press(addButton);
  }

  test("a number that was there already doesn't count as added", async () => {
    answer(homeRoute, home({ people: [bola] }));
    await openMyHome();
    answer(addRoute, lost);
    await add();
    await see("You already added this number as Bola.");
    await see("In your home now");
    expect(screen.queryByText(/was added with/)).toBeNull();
    expect(screen).toHavePathname("/add-household-member");
  });

  test("a server that failed half way may have saved it", async () => {
    await openMyHome();
    const failed = refused(500, "server_error", "Something went wrong. Please try again.");
    answer(addRoute, () => {
      answer(homeRoute, home({ people: [{ ...bola, name: "Bola Ade" }] }));
      return failed;
    });
    await add();
    await see(/^Bola Ade was added with 0801 000 0011/);
    answer(homeRoute, failed);
    answer(`POST ${bolaRoute}/remove`, failed);
    await press("Remove Bola Ade");
    await press("Remove");
    await see(
      "We didn't get a clear answer, so we can't tell if Bola Ade was removed. Check before you change anything else.",
    );
    noButton(addButton);
  });

  test("and they can't see who lives here any more: says neither", async () => {
    answer(homeRoute, home({ people: [bola] }));
    await openMyHome();
    for (const change of ["remove", "gate"] as const) {
      const route = change === "remove" ? `POST ${bolaRoute}/remove` : `PATCH ${bolaRoute}`;
      answer(route, () => {
        answer(homeRoute, notManaging);
        return lost;
      });
      if (change === "remove") await removeBola();
      else await fireEvent.press(await gateSwitch());
      await see(/can't tell if .*Bola.* You can't see who lives here any more\.$/);
      expect(screen.queryByText(/was removed\.$|isn't in your home/)).toBeNull();
      answer(homeRoute, home({ people: [bola] }));
      await press("Back to Home");
      await press(/^My home/);
      await see("0801 000 0011");
    }
    answer(addRoute, () => {
      answer(homeRoute, notManaging);
      return lost;
    });
    await add();
    await see(/can't tell if Bola Ade was added\. You can't see who lives here any more\.$/);
    expect(screen.queryByText(/isn't in your home|Nothing was saved/)).toBeNull();
  });

  test("who is here stays beside a form that is tried again, until it is sent", async () => {
    answer(homeRoute, home({ people: [ngozi] }));
    await openMyHome();
    answer(addRoute, lost);
    await add();
    await see("In your home now");
    await type("Phone number", "0801");
    await press(addButton);
    await see("Enter a full phone number, such as 0803 123 4567.");
    expect(screen.queryByText(/clear answer/)).toBeNull();
    expect(screen.getByText("In your home now")).toBeTruthy();
    await type("Phone number", "0801 000 0011");
    const adding = later(addRoute);
    await press(addButton);
    await see("Adding…");
    expect(screen.queryByText("In your home now")).toBeNull();
    await adding.finish(refused(503, "busy", "This is busy with other changes."));
    await see("This is busy with other changes.");
    expect(screen.queryByText("In your home now")).toBeNull();
  });
});

test("never says that the latest is here when it couldn't be loaded", async () => {
  answer(homeRoute, home({ people: [bola] }));
  await openMyHome();
  const words = "Someone else changed this first. Here is the latest.";
  answer(`PATCH ${bolaRoute}`, refused(409, "changed", words));
  await fireEvent.press(await gateSwitch());
  await see(words);
  answer(homeRoute, lost);
  await fireEvent.press(await gateSwitch());
  await see("Someone else changed this first, so nothing was saved.");
  expect(screen.queryByText(/Here is the latest/)).toBeNull();
});

test("the switch says On or Off, and gate requests are for later", async () => {
  answer(homeRoute, home({ people: [bola] }));
  await openMyHome();
  await see("Off");
  await see(/^Coming later: /);
  answer(
    `PATCH ${bolaRoute}`,
    home({ people: [{ ...bola, mine: { phone: null, answersGate: true } }] }),
  );
  await fireEvent.press(await gateSwitch());
  await see("On");
});

test("typing a name isn't corrected, and the tick after the number closes the keyboard", async () => {
  await openMyHome();
  await press(addButton);
  expect((await screen.findByLabelText("Full name")).props).toMatchObject({
    autoCorrect: false,
    spellCheck: false,
  });
  const phone = screen.getByLabelText("Phone number");
  expect(phone.props).toMatchObject({ submitBehavior: "blurAndSubmit", returnKeyType: "done" });
  await type("Full name", "\u2068Bola\u2069");
  await type("Phone number", "0801 000 0011");
  await fireEvent(phone, "submitEditing");
  expect(sentTo(addRoute)).toEqual([]);
  answer(addRoute, refused(503, "busy", "This is busy."));
  await press(addButton);
  await see("This is busy.");
  // The marks that keep a name in its place on the screen never leave the phone.
  expect(sentTo(addRoute)[0]?.body).toMatchObject({ fullName: "Bola" });
});
