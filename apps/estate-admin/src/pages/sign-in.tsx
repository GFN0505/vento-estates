import { useMutation, useQueryClient } from "@tanstack/react-query";
import { brand } from "@vento-estates/config/brand";
import type { CodeSent, RequestCodeBody, SignedIn, VerifyCodeBody } from "@vento-estates/contracts";
import { AppShell, Button, Field, Notice, PhoneField } from "@vento-estates/ui-web";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api.ts";
import { FormProblem, Page, phoneError, usePassedNotice } from "../parts.tsx";

export function SignIn() {
  const [phone, setPhone] = useState("");
  const [requestId, setRequestId] = useState<string>();
  const notice = usePassedNotice();
  return (
    <AppShell brand={brand.displayName}>
      {requestId === undefined ? (
        <AskForCode phone={phone} setPhone={setPhone} onSent={setRequestId} notice={notice} />
      ) : (
        <EnterCode
          phone={phone}
          requestId={requestId}
          onSentAgain={setRequestId}
          onOtherNumber={() => setRequestId(undefined)}
        />
      )}
    </AppShell>
  );
}

const askForCode = (phone: string) =>
  api.post<CodeSent>("/auth/code", { phone } satisfies RequestCodeBody);

function AskForCode({
  phone,
  setPhone,
  onSent,
  notice,
}: {
  phone: string;
  setPhone: (phone: string) => void;
  onSent: (requestId: string) => void;
  notice: string | undefined;
}) {
  const [problem, setProblem] = useState<string>();
  const ask = useMutation({ mutationFn: askForCode });
  return (
    <Page title="Sign in" intro="Look after your estate's homes and people.">
      {notice && <Notice>{notice}</Notice>}
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const wrong = phoneError(phone);
          setProblem(wrong);
          if (wrong || ask.isPending) return;
          ask.mutate(phone, { onSuccess: (answer) => onSent(answer.requestId) });
        }}
      >
        <PhoneField
          label="Phone number"
          hint="We'll text you a 6-digit code."
          autoComplete="tel"
          value={phone}
          onValue={setPhone}
          error={problem}
        />
        <FormProblem error={ask.error} />
        <div className="actions">
          <Button type="submit" busy={ask.isPending} busyLabel="Sending…">
            Send code
          </Button>
        </div>
      </form>
    </Page>
  );
}

function EnterCode({
  phone,
  requestId,
  onSentAgain,
  onOtherNumber,
}: {
  phone: string;
  requestId: string;
  onSentAgain: (requestId: string) => void;
  onOtherNumber: () => void;
}) {
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const navigate = useNavigate();
  const client = useQueryClient();
  const again = useMutation({ mutationFn: askForCode });
  const verify = useMutation({
    mutationFn: (digits: string) =>
      api.post<SignedIn>("/auth/verify", {
        requestId,
        phone,
        code: digits,
        client: "web",
      } satisfies VerifyCodeBody),
  });
  return (
    <Page
      title="Enter your code"
      intro={`If ${phone.trim()} has an account, we've texted it a 6-digit code.`}
    >
      <form
        className="form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const digits = code.replace(/\s/g, "");
          const right = /^\d{6}$/.test(digits);
          setProblem(right ? undefined : "Enter the 6 digits from the text message.");
          if (!right || verify.isPending) return;
          verify.mutate(digits, {
            onSuccess: () => {
              // Nothing seen by the last person on this phone may show for the next one.
              client.clear();
              navigate("/estates", { replace: true });
            },
          });
        }}
      >
        <Field
          label="6-digit code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={10}
          value={code}
          onValue={setCode}
          error={problem}
        />
        <FormProblem error={verify.error ?? again.error} />
        {again.isSuccess && !verify.error && (
          <Notice tone="good">We've sent a new code. The old one no longer works.</Notice>
        )}
        <div className="actions">
          <Button type="submit" busy={verify.isPending} busyLabel="Signing in…">
            Sign in
          </Button>
        </div>
        <div className="actions">
          <Button
            look="quiet"
            busy={again.isPending}
            busyLabel="Sending…"
            onClick={() => {
              verify.reset();
              again.mutate(phone, {
                onSuccess: (answer) => {
                  setCode("");
                  onSentAgain(answer.requestId);
                },
              });
            }}
          >
            Send a new code
          </Button>
          <Button look="quiet" onClick={onOtherNumber}>
            Use another number
          </Button>
        </div>
      </form>
    </Page>
  );
}
