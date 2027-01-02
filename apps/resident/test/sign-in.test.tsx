import { screen } from "expo-router/testing-library";
import { session } from "../src/session.ts";
import {
  answer,
  button,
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
  await see("That code is wrong or has expired.");
  expect(screen.getByLabelText("6-digit code")).toHaveDisplayValue("111111");
});

test("a new code empties the field, and uses the new request", async () => {
  await goToCode();
  await type("6-digit code", "111111");
  answer(askRoute, ok({ requestId: "q2", message: "" }));
  await press("Send a new code");
  await see("We've sent a new code. The old one no longer works.");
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
  await press("Send code");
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
