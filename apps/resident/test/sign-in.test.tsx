import { act, screen } from "expo-router/testing-library";
import { BackHandler } from "react-native";
import { session } from "../src/session.ts";
import {
  answer,
  button,
  later,
  lost,
  noButton,
  ok,
  onPhone,
  open,
  openSignedIn,
  press,
  refused,
  see,
  sent,
  sentTo,
  setOnline,
  tapTwice,
  type,
} from "./phone.ts";

const askRoute = "POST /auth/code";
const checkRoute = "POST /auth/verify";
const codeSent = ok({ requestId: "q1", message: "If this number has an account…" });

async function goToCode() {
  answer(askRoute, codeSent);
  await open();
  await type("Phone number", "0801 000 0001");
  await press("Send code");
  await see("Enter your code");
}

test("a wrong phone number is caught before anything is sent", async () => {
  await open();
  await type("Phone number", "0801");
  await press("Send code");
  await see("Enter a full phone number, such as 0803 123 4567.");
  expect(sent).toEqual([]);
});

test("signs in, saves the token and opens the only home", async () => {
  await goToCode();
  await see("If 0801 000 0001 has an account, we've texted it a 6-digit code.");
  answer(checkRoute, ok({ token: "made-up-token" }));
  await type("6-digit code", "123 456");
  await press("Sign in");

  await see("Acacia Gardens");
  expect(screen).toHavePathname("/");
  expect(sentTo(checkRoute)[0]?.body).toEqual({
    requestId: "q1",
    phone: "0801 000 0001",
    code: "123456",
    client: "mobile",
  });
  expect(onPhone.get("session")).toBe("made-up-token");
  expect(sentTo("GET /me/homes")[0]?.headers.authorization).toBe("Bearer made-up-token");
});

test("a wrong code says what the server says, and keeps what was typed", async () => {
  await goToCode();
  answer(checkRoute, refused(401, "wrong_code", "That code is wrong or has expired."));
  await type("6-digit code", "111111");
  await press("Sign in");
  await see("That code is wrong or has expired. Check the text message, or send a new code.");
  expect(screen.getByLabelText("6-digit code")).toHaveDisplayValue("111111");
});

test("a new code empties the field, and uses the new request", async () => {
  await goToCode();
  await type("6-digit code", "111111");
  answer(askRoute, ok({ requestId: "q2", message: "" }));
  await press("Send a new code");
  await see("If this number has an account, a new code is on its way. Use the newest one.");
  expect(screen.getByLabelText("6-digit code")).toHaveDisplayValue("");
  answer(checkRoute, ok({ token: "made-up-token" }));
  await type("6-digit code", "222222");
  await press("Sign in");
  await see("Acacia Gardens");
  expect(sentTo(checkRoute)[0]?.body).toMatchObject({ requestId: "q2" });
});

test("the number is still there after Use another number", async () => {
  await goToCode();
  await press("Use another number");
  expect(await screen.findByLabelText("Phone number")).toHaveDisplayValue("0801 000 0001");
});

test("says what to do without internet, and when an answer is lost", async () => {
  await open();
  await setOnline(false);
  await type("Phone number", "0801 000 0001");
  await press("Send code");
  await see("You have no internet. Connect, then try again.");
  expect(sent).toEqual([]);

  await setOnline(true);
  answer(askRoute, lost);
  await press("Send code");
  await see("We couldn't connect. Check your internet, then try again.");

  answer(askRoute, codeSent);
  await press("Send code");
  answer(checkRoute, lost);
  await type("6-digit code", "123456");
  await press("Sign in");
  await see("We lost the connection. Try again, or send a new code if this one fails.");
});

test("a double tap asks for one code", async () => {
  let finish = () => {};
  answer(askRoute, () => new Promise((done) => (finish = () => done(codeSent))));
  await open();
  await type("Phone number", "0801 000 0001");
  await tapTwice(await button("Send code"));
  expect(await button("Sending…")).toBeDisabled();
  await press("Sending…");
  finish();
  await see("Enter your code");
  expect(sentTo(askRoute)).toHaveLength(1);
});

test("an ended session goes back to Sign in, and never says why", async () => {
  await openSignedIn();
  await see("Acacia Gardens");
  answer("GET /estate/my-homes/h2", refused(401, "signed_out", "Please sign in."));
  await press(/^My home/);
  await see("You've been signed out. Sign in to carry on.");
  expect(screen).toHavePathname("/sign-in");
  expect(onPhone.size).toBe(0);
});

test("signing out without internet still clears the phone", async () => {
  await openSignedIn();
  await see("Acacia Gardens");
  await setOnline(false);
  await press("Sign out");
  await see("See your home and who lives there.");
  expect(onPhone.size).toBe(0);
  expect(session.get()).toEqual({ status: "signed_out", notice: undefined });
  noButton("Sign out");
});

describe("the phone's Back button", () => {
  let goBack = async () => false as boolean;
  beforeEach(() => {
    const listening: Parameters<typeof BackHandler.addEventListener>[1][] = [];
    const listen = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, work) => {
      listening.push(work);
      return { remove: () => void listening.splice(listening.indexOf(work), 1) };
    });
    goBack = async () => {
      let isHandled = false;
      await act(async () => {
        isHandled = [...listening].reverse().some((work) => work({ timeStamp: 0 } as never));
      });
      return isHandled;
    };
    return () => listen.mockRestore();
  });

  test("goes from the code to the number, which is still there", async () => {
    await goToCode();
    expect(await goBack()).toBe(true);
    expect(await screen.findByLabelText("Phone number")).toHaveDisplayValue("0801 000 0001");
  });

  test("does nothing while a code is checked, so the answer still counts", async () => {
    await goToCode();
    const checking = later(checkRoute);
    await type("6-digit code", "123456");
    await press("Sign in");
    expect(await goBack()).toBe(true);
    expect(await button("Signing in…")).toBeDisabled();
    await checking.finish(ok({ token: "made-up-token" }));
    await see("Acacia Gardens");
    expect(onPhone.get("session")).toBe("made-up-token");
  });
});

test("the phone keeps what is typed, so a slow screen can't put digits in another order", async () => {
  await goToCode();
  const code = screen.getByLabelText("6-digit code");
  await type("6-digit code", "123456");
  // With a `value`, React Native sends each letter back, and a late one lands in the wrong place.
  expect(code.props.value).toBeUndefined();
  await press("Use another number");
  expect((await screen.findByLabelText("Phone number")).props.value).toBeUndefined();
});

test("nothing that was typed is there for the next person", async () => {
  await goToCode();
  answer(checkRoute, ok({ token: "made-up-token" }));
  await type("6-digit code", "123456");
  await press("Sign in");
  await see("Acacia Gardens");
  await press("Sign out");
  expect(await screen.findByLabelText("Phone number")).toHaveDisplayValue("");
});

test("too many tries and a busy server use the server's words", async () => {
  await open();
  await type("Phone number", "0801 000 0001");
  answer(askRoute, refused(429, "too_many_tries", "Too many tries. Please wait an hour."));
  await press("Send code");
  await see("Too many tries. Please wait an hour.");
  answer(askRoute, refused(503, "busy", "This is busy. Try again."));
  await press("Send code");
  await see("This is busy. Try again.");
});

test("a new try clears the old message, even when the field is wrong", async () => {
  await goToCode();
  answer(checkRoute, refused(401, "wrong_code", "That code is wrong or has expired."));
  await type("6-digit code", "111111");
  await press("Sign in");
  await see(/^That code is wrong/);
  await type("6-digit code", "1");
  await press("Sign in");
  await see("Enter the 6 digits from the text message.");
  expect(screen.queryByText(/^That code is wrong/)).toBeNull();
});

test("the number is shown the way people read it", async () => {
  answer(askRoute, codeSent);
  await open();
  await type("Phone number", "+2348010000001");
  await press("Send code");
  await see("If 0801 000 0001 has an account, we've texted it a 6-digit code.");
});

test("a new code goes to the number on the screen", async () => {
  await open();
  await type("Phone number", "0801 000 0001");
  const field = screen.getByLabelText("Phone number");
  const asking = later(askRoute);
  await press("Send code");
  expect(field.props.editable).toBe(false);
  // A letter that was already on its way.
  await act(async () => field.props.onChangeText("0801 000 0002"));
  await asking.finish(codeSent);
  await see("If 0801 000 0001 has an account, we've texted it a 6-digit code.");
  answer(askRoute, codeSent);
  await press("Send a new code");
  await see(/^If this number has an account, a new code/);
  expect(sentTo(askRoute).map(({ body }) => body)).toEqual([
    { phone: "0801 000 0001" },
    { phone: "0801 000 0001" },
  ]);
});
