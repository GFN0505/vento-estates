import { screen } from "expo-router/testing-library";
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
  ok,
  onPhone,
  open,
  openSignedIn,
  press,
  refused,
  removeBola,
  see,
  sentTo,
  signInAs,
  type,
  typeAndTap,
} from "./phone.ts";

// Each of these failed when it was written, on 2 January 2027, because of a fault in the app.

const listRoute = "GET /me/homes";
const house14Route = "GET /estate/my-homes/h14";

describe("the last person's list comes after they signed out", () => {
  test("the last person's list that comes late leaves nothing on the phone", async () => {
    const late = later(listRoute);
    await openSignedIn();
    await press("Sign out");
    await see("See your home and who lives there.");
    await late.finish(homes(flat2));
    expect(screen).toHavePathname("/sign-in");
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
