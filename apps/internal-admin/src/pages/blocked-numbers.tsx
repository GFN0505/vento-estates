import type { BlockPhoneBody, UnblockPhoneBody } from "@vento-estates/contracts";
import { type BlockReason, blockReasons, normalisePhone } from "@vento-estates/domain";
import {
  api,
  Button,
  ConfirmDialog,
  Form,
  FormProblem,
  messageOf,
  Notice,
  Page,
  PhoneField,
  phoneError,
  RadioGroup,
  showPhone,
  useChange,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { blockReasonNames } from "../words.ts";

export function BlockedNumbers() {
  return (
    <Page
      title="Blocked numbers"
      intro="Block a phone number when a phone is lost or the number belongs to someone else now. We keep no list to look through, and we can't tell you if a number has an account."
    >
      <BlockNumber />
      <UnblockNumber />
    </Page>
  );
}

const readable = (phone: string) => showPhone(normalisePhone(phone) ?? phone);

function BlockNumber() {
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState<BlockReason>();
  const [checked, setChecked] = useState(false);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState<string>();
  const { busy, error, reset, send } = useChange((body: BlockPhoneBody) =>
    api.post<void>("/phones/block", body),
  );
  return (
    <section className="section" aria-labelledby="block">
      <h2 id="block">Block a number</h2>
      {notice && <Notice tone="good">{notice}</Notice>}
      <Form
        onSubmit={() => {
          setChecked(true);
          setNotice(undefined);
          reset();
          if (!phoneError(phone) && reason) setAsking(true);
        }}
      >
        <PhoneField
          label="Phone number to block"
          value={phone}
          onValue={setPhone}
          error={checked ? phoneError(phone) : undefined}
        />
        <RadioGroup
          legend="Reason"
          options={blockReasons.map((value) => ({ value, label: blockReasonNames[value] }))}
          value={reason}
          onValue={setReason}
          error={checked && !reason ? "Choose a reason." : undefined}
        />
        <div className="actions">
          <Button type="submit" look="danger">
            Block number
          </Button>
        </div>
      </Form>
      {asking && reason && (
        <ConfirmDialog
          title={`Block ${readable(phone)}?`}
          confirmLabel="Block number"
          busy={busy}
          error={messageOf(error)}
          onConfirm={() =>
            send({ phone, reason }, () => {
              setAsking(false);
              setNotice(`${readable(phone)} is blocked.`);
              setPhone("");
              setReason(undefined);
              setChecked(false);
            })
          }
          onClose={() => setAsking(false)}
        >
          <p>
            Anyone signed in with this number is signed out of every estate, and it can't be used to
            sign in until you unblock it.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function UnblockNumber() {
  const [phone, setPhone] = useState("");
  const [checked, setChecked] = useState(false);
  const [notice, setNotice] = useState<string>();
  const { busy, error, send } = useChange((body: UnblockPhoneBody) =>
    api.post<void>("/phones/unblock", body),
  );
  return (
    <section className="section" aria-labelledby="unblock">
      <h2 id="unblock">Unblock a number</h2>
      {notice && <Notice tone="good">{notice}</Notice>}
      <Form
        onSubmit={() => {
          setChecked(true);
          setNotice(undefined);
          if (phoneError(phone)) return;
          send({ phone }, () => {
            setNotice(`${readable(phone)} is not blocked.`);
            setPhone("");
            setChecked(false);
          });
        }}
      >
        <PhoneField
          label="Phone number to unblock"
          hint="They can then sign in again with a new code."
          value={phone}
          onValue={setPhone}
          error={checked ? phoneError(phone) : undefined}
        />
        <FormProblem error={error} />
        <div className="actions">
          <Button type="submit" look="secondary" busy={busy}>
            Unblock number
          </Button>
        </div>
      </Form>
    </section>
  );
}
