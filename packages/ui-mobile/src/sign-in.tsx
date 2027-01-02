import type { CodeSent, RequestCodeBody, SignedIn, VerifyCodeBody } from "@vento-living/contracts";
import { useEffect, useRef, useState } from "react";
import { BackHandler } from "react-native";
import { Button } from "./button.tsx";
import { Field, type FieldRef, PhoneField } from "./field.tsx";
import { codeOf, messageOf } from "./request.ts";
import { Screen } from "./screen.tsx";
import { useSession } from "./session.tsx";
import { Notice } from "./states.tsx";
import { phoneError } from "./words.ts";

type Message = { tone: "good" | "danger"; text: string };
/** Nothing is saved by signing in, so the usual words about a lost answer don't fit. */
const failed = (error: unknown, lost: string): Message => ({
  tone: "danger",
  text:
    codeOf(error) === "unreachable"
      ? lost
      : codeOf(error) === "offline"
        ? "You have no internet. Connect, then try again."
        : messageOf(error),
});

/** Phone number, then the code from a text message. The same answers whoever the number belongs to. */
export function SignInScreen({ intro }: { intro: string }) {
  const { state, guest, signIn } = useSession();
  const [phone, setPhone] = useState("");
  const [phoneProblem, setPhoneProblem] = useState<string>();
  /** Set once a code is on its way. */
  const [requestId, setRequestId] = useState<string>();
  const [code, setCode] = useState("");
  const [codeProblem, setCodeProblem] = useState<string>();
  const [busy, setBusy] = useState<"asking" | "checking">();
  const [message, setMessage] = useState<Message>();
  const sending = useRef(false);
  const field = useRef<FieldRef>(null);

  const isAtCode = requestId !== undefined;
  const otherNumber = () => {
    setRequestId(undefined);
    setCode("");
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
    const wrong = phoneError(phone);
    setPhoneProblem(wrong);
    if (wrong) return field.current?.focus();
    void send("asking", "We couldn't connect. Check your internet, then try again.", async () => {
      const answer = await guest.post<CodeSent>("/auth/code", { phone } satisfies RequestCodeBody);
      setRequestId(answer.requestId);
      setCode("");
      setCodeProblem(undefined);
      if (isAtCode) {
        setMessage({
          tone: "good",
          text: "We've sent a new code. The old one no longer works.",
        });
      }
    });
  };

  const checkCode = () => {
    const digits = code.replace(/\s/g, "");
    const right = /^\d{6}$/.test(digits);
    setCodeProblem(right ? undefined : "Enter the 6 digits from the text message.");
    if (!right || requestId === undefined) return field.current?.focus();
    // The code may have been used up by a try whose answer was lost.
    const lost = "We lost the connection. Try again, or send a new code if this one fails.";
    void send("checking", lost, async () => {
      const body = { requestId, phone, code: digits, client: "mobile" } satisfies VerifyCodeBody;
      const { token } = await guest.post<SignedIn>("/auth/verify", body);
      if (!token) throw new Error("There was no token");
      await signIn(token);
    });
  };

  const notice = state.status === "signed_out" ? state.notice : undefined;
  if (!isAtCode) {
    return (
      <Screen title="Sign in" intro={intro}>
        {notice && <Notice text={notice} />}
        <PhoneField
          ref={field}
          label="Phone number"
          hint="We'll text you a 6-digit code."
          autoComplete="tel"
          value={phone}
          onChangeText={setPhone}
          onSubmitEditing={askForCode}
          returnKeyType="send"
          error={phoneProblem}
        />
        {message && <Notice {...message} />}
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
      intro={`If ${phone.trim()} has an account, we've texted it a 6-digit code.`}
    >
      <Field
        // A new field, so the phone number's keyboard and focus don't carry over.
        key="code"
        autoFocus
        ref={field}
        label="6-digit code"
        keyboardType="number-pad"
        autoComplete="one-time-code"
        maxLength={10}
        value={code}
        onChangeText={setCode}
        onSubmitEditing={checkCode}
        returnKeyType="go"
        error={codeProblem}
      />
      {message && <Notice {...message} />}
      <Button
        label="Sign in"
        busy={busy === "checking"}
        busyLabel="Signing in…"
        disabled={busy === "asking"}
        onPress={checkCode}
      />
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
    </Screen>
  );
}
