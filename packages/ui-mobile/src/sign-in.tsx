import type { CodeSent, RequestCodeBody, SignedIn, VerifyCodeBody } from "@vento-living/contracts";
import { normalisePhone } from "@vento-living/domain";
import { useEffect, useRef, useState } from "react";
import { BackHandler } from "react-native";
import { Button, QuietButtons } from "./button.tsx";
import { Field, type FieldRef, PhoneField, useTyped } from "./field.tsx";
import { codeOf, messageOf } from "./request.ts";
import { Screen } from "./screen.tsx";
import { useSession } from "./session.tsx";
import { type Message, Notice } from "./states.tsx";
import { phoneError, showPhone } from "./words.ts";

/** Nothing is saved by signing in, so the usual words about a lost answer don't fit. */
const failed = (error: unknown, lost: string): Message => ({
  tone: "danger",
  text:
    {
      unreachable: lost,
      offline: "You have no internet. Connect, then try again.",
      wrong_code: `${messageOf(error)} Check the text message, or send a new code.`,
    }[codeOf(error) as string] ?? messageOf(error),
});

/** Phone number, then the code from a text message. The same answers whoever the number belongs to. */
export function SignInScreen({ intro }: { intro: string }) {
  const { state, guest, signIn } = useSession();
  const phone = useTyped();
  const [phoneProblem, setPhoneProblem] = useState<string>();
  /** Set once a code is on its way, with the number it was for. */
  const [asked, setAsked] = useState<{ requestId: string; phone: string }>();
  const code = useTyped();
  const [codeProblem, setCodeProblem] = useState<string>();
  const [busy, setBusy] = useState<"asking" | "checking">();
  const [message, setMessage] = useState<Message>();
  const sending = useRef(false);
  const field = useRef<FieldRef>(null);

  const isAtCode = asked !== undefined;
  const otherNumber = () => {
    setAsked(undefined);
    code.set("");
    setCodeProblem(undefined);
    setMessage(undefined);
  };
  useEffect(() => {
    if (!isAtCode) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!sending.current) otherNumber();
      return true;
    });
    return () => back.remove();
  });

  /** One at a time, so a double tap sends one request. */
  async function send(what: "asking" | "checking", lost: string, work: () => Promise<void>) {
    if (sending.current) return;
    sending.current = true;
    setBusy(what);
    setMessage(undefined);
    try {
      await work();
    } catch (error) {
      setMessage(failed(error, lost));
    } finally {
      sending.current = false;
      setBusy(undefined);
    }
  }

  const askForCode = () => {
    if (sending.current) return;
    setMessage(undefined);
    // A new code goes to the number on the screen, whatever the first screen's field holds.
    const typed = asked?.phone ?? phone.latest();
    const wrong = phoneError(typed);
    setPhoneProblem(wrong);
    if (wrong) return field.current?.focus();
    void send("asking", "We couldn't connect. Check your internet, then try again.", async () => {
      const answer = await guest.post<CodeSent>("/auth/code", {
        phone: typed,
      } satisfies RequestCodeBody);
      setAsked({ requestId: answer.requestId, phone: typed });
      code.set("");
      setCodeProblem(undefined);
      if (isAtCode) {
        setMessage({
          tone: "good",
          text: "If this number has an account, a new code is on its way. Use the newest one.",
        });
      }
    });
  };

  const checkCode = () => {
    if (sending.current) return;
    setMessage(undefined);
    const digits = code.latest().replace(/\s/g, "");
    const right = /^\d{6}$/.test(digits);
    setCodeProblem(right ? undefined : "Enter the 6 digits from the text message.");
    if (!right || !asked) return field.current?.focus();
    // The code may have been used up by a try whose answer was lost.
    const lost = "We lost the connection. Try again, or send a new code if this one fails.";
    void send("checking", lost, async () => {
      const body = { ...asked, code: digits, client: "mobile" } satisfies VerifyCodeBody;
      const { token } = await guest.post<SignedIn>("/auth/verify", body);
      if (!token) throw new Error("There was no token");
      await signIn(token);
    });
  };

  const notice = state.status === "signed_out" ? state.notice : undefined;
  if (!isAtCode) {
    return (
      <Screen title="Sign in" intro={intro} message={message}>
        {notice && <Notice text={notice} />}
        <PhoneField
          ref={field}
          label="Phone number"
          hint="We'll text you a 6-digit code."
          autoComplete="tel"
          value={phone.text}
          onChangeText={phone.set}
          onSubmitEditing={askForCode}
          returnKeyType="send"
          editable={busy === undefined}
          error={phoneProblem}
        />
        <Button
          label="Send code"
          busy={busy === "asking"}
          busyLabel="Sending…"
          onPress={askForCode}
        />
      </Screen>
    );
  }
  return (
    <Screen
      title="Enter your code"
      intro={`If ${showPhone(normalisePhone(asked.phone) ?? asked.phone)} has an account, we've texted it a 6-digit code.`}
      message={message}
    >
      <Field
        // Empty again for each code, and nothing carries over from the phone number.
        key={asked.requestId}
        autoFocus
        ref={field}
        label="6-digit code"
        keyboardType="number-pad"
        autoComplete="one-time-code"
        maxLength={10}
        value={code.text}
        onChangeText={code.set}
        onSubmitEditing={checkCode}
        returnKeyType="go"
        error={codeProblem}
      />
      <Button
        label="Sign in"
        busy={busy === "checking"}
        busyLabel="Signing in…"
        disabled={busy === "asking"}
        onPress={checkCode}
      />
      <QuietButtons>
        <Button
          look="quiet"
          label="Send a new code"
          busy={busy === "asking"}
          busyLabel="Sending…"
          disabled={busy === "checking"}
          onPress={askForCode}
        />
        <Button
          look="quiet"
          label="Use another number"
          disabled={busy !== undefined}
          onPress={otherNumber}
        />
      </QuietButtons>
    </Screen>
  );
}
