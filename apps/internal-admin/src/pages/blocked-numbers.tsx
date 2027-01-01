import type { BlockPhoneBody, UnblockPhoneBody } from "@vento-estates/contracts";
import { type BlockReason, blockReasons, normalisePhone } from "@vento-estates/domain";
import {
  api,
  Banner,
  Button,
  ConfirmDialog,
  Form,
  type Message,
  messageOf,
  Notice,
  Page,
  PhoneField,
  phoneError,
  problemOf,
  RadioGroup,
  showPhone,
  useChange,
} from "@vento-estates/ui-web";
import { useState } from "react";
import { blockReasonNames } from "../words.ts";

type OnNotice = (text?: string) => void;

export function BlockedNumbers() {
  // One for the whole page, so an old one can't contradict the last change.
  const [notice, setNotice] = useState<Message>();
  const unblock = useChange((body: UnblockPhoneBody) => api.post<void>("/phones/unblock", body));
  const say: OnNotice = (text) => setNotice(text ? { tone: "good", text } : undefined);
  return (
    <Page
      title="Blocked numbers"
      intro="Block a phone number when a phone is lost or the number belongs to someone else now. We keep no list to look through, and we can't tell you if a number has an account."
    >
      {notice && <Banner message={notice} />}
      <BlockNumber
        onNotice={(text) => {
          if (!unblock.busy) unblock.reset();
          say(text);
        }}
      />
      <UnblockNumber unblock={unblock} onNotice={say} />
    </Page>
  );
}

/** Blocking and unblocking can both be repeated, so a lost answer needs no checking first. */
const lostAnswer = (error: unknown, message: string) =>
  problemOf(error)?.code === "unreachable" ? message : messageOf(error);

const readable = (phone: string) => showPhone(normalisePhone(phone) ?? phone);

function BlockNumber({ onNotice }: { onNotice: OnNotice }) {
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState<BlockReason>();
  const [checked, setChecked] = useState(false);
  const [asking, setAsking] = useState(false);
  const { busy, error, reset, send } = useChange((body: BlockPhoneBody) =>
    api.post<void>("/phones/block", body),
  );
  return (
    <section className="section" aria-labelledby="block">
      <h2 id="block">Block a number</h2>
      <Form
        onSubmit={() => {
          setChecked(true);
          onNotice();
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
          error={lostAnswer(
            error,
            "We lost the connection, so we can't tell if this number is blocked. Block it again. Doing it twice is safe.",
          )}
          onConfirm={() =>
            send({ phone, reason }, () => {
              setAsking(false);
              onNotice(`${readable(phone)} is blocked.`);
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

function UnblockNumber({
  unblock: { busy, error, send },
  onNotice,
}: {
  unblock: ReturnType<typeof useChange<UnblockPhoneBody, void>>;
  onNotice: OnNotice;
}) {
  const [phone, setPhone] = useState("");
  const [checked, setChecked] = useState(false);
  const problem = lostAnswer(
    error,
    "We lost the connection, so we can't tell if this number is unblocked. Unblock it again. Doing it twice is safe.",
  );
  return (
    <section className="section" aria-labelledby="unblock">
      <h2 id="unblock">Unblock a number</h2>
      <Form
        onSubmit={() => {
          setChecked(true);
          onNotice();
          if (phoneError(phone)) return;
          send({ phone }, () => {
            onNotice(`${readable(phone)} is not blocked.`);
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
        {problem && <Notice tone="danger">{problem}</Notice>}
        <div className="actions">
          <Button type="submit" look="secondary" busy={busy}>
            Unblock number
          </Button>
        </div>
      </Form>
    </section>
  );
}
