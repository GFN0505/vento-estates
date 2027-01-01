import type {
  ChangeStaffRoleBody,
  InviteStaffBody,
  RemoveStaffBody,
  RenewStaffLinkBody,
  StaffLinkAnswer,
  StaffMember,
  StaffMemberAnswer,
} from "@vento-estates/contracts";
import { type StaffRole, staffRoles } from "@vento-estates/domain";
import {
  api,
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Loaded,
  lower,
  messageOf,
  Notice,
  Page,
  problemOf,
  RadioGroup,
  StackedList,
  StackedRow,
  showDate,
  useChange,
  useDialogs,
  useGone,
} from "@vento-estates/ui-web";
import { useEffect, useEffectEvent, useState } from "react";
import { useBlocker, useLocation } from "react-router";
import { useMe, useStaff } from "../data.ts";
import { paths } from "../paths.ts";
import { showMoment, staffRoleHints, staffRoleNames, staffStatusNames } from "../words.ts";

type Dialog = { kind: "invite" } | { kind: "role" | "link" | "remove"; member: StaffMember };

export function Staff() {
  const [made, setMade] = useState<StaffLinkAnswer>();
  if (made) return <LinkToSend made={made} onDone={() => setMade(undefined)} />;
  return <StaffMembers onLink={setMade} />;
}

function StaffMembers({ onLink }: { onLink: (made: StaffLinkAnswer) => void }) {
  const me = useMe();
  const query = useStaff();
  const { dialog, banner, open, close, closeAsGone } = useDialogs<Dialog>();
  return (
    <Page
      title="Platform staff"
      intro="Keep at least two admins. Only another admin can help one who loses their passkey."
      action={<Button onClick={() => open({ kind: "invite" })}>Invite staff</Button>}
    >
      {banner}
      {dialog?.kind === "invite" && (
        <InviteDialog
          onLink={onLink}
          onClose={close}
          onAlreadyAdded={(name) =>
            closeAsGone(
              `Your first try worked, so ${name} is already on the list, but we can't show that link again. Choose New link beside their name.`,
            )
          }
        />
      )}
      <Loaded query={query}>
        {(staff) => {
          const working = staff.filter(({ status }) => status !== "removed");
          const removed = staff.filter(({ status }) => status === "removed");
          const member =
            dialog && "member" in dialog
              ? (staff.find(({ id }) => id === dialog.member.id) ?? dialog.member)
              : undefined;
          return (
            <>
              <StackedList label="Platform staff">
                {working.map((person) => (
                  <StackedRow
                    key={person.id}
                    title={person.fullName}
                    badges={
                      <>
                        <Badge>{staffRoleNames[person.role]}</Badge>{" "}
                        <Badge
                          tone={
                            person.status === "active"
                              ? "good"
                              : person.status === "needs_link"
                                ? "warning"
                                : "plain"
                          }
                        >
                          {staffStatusNames[person.status]}
                        </Badge>
                      </>
                    }
                    actions={
                      person.id === me.id ? undefined : (
                        <MemberActions member={person} onOpen={open} />
                      )
                    }
                  >
                    {person.id === me.id && (
                      <span>This is you. Another admin has to make changes to you.</span>
                    )}
                    {person.linkExpiresAt && (
                      <span>Their link works until {showMoment(person.linkExpiresAt)}</span>
                    )}
                    {person.status === "needs_link" && (
                      <span>They can't sign in. They have no passkey and no working link.</span>
                    )}
                    <span>Invited on {showDate(person.createdAt)}</span>
                  </StackedRow>
                ))}
              </StackedList>
              {removed.length > 0 && (
                <details className="more">
                  <summary>Removed staff ({removed.length.toLocaleString("en-NG")})</summary>
                  <StackedList label="Removed staff">
                    {removed.map(({ id, fullName, role, removedAt }) => (
                      <StackedRow
                        key={id}
                        title={fullName}
                        badges={<Badge>{staffRoleNames[role]}</Badge>}
                      >
                        {removedAt && `Removed on ${showDate(removedAt)}`}
                      </StackedRow>
                    ))}
                  </StackedList>
                </details>
              )}
              {member && dialog?.kind === "role" && (
                <RoleDialog member={member} onClose={close} onGone={() => closeAsGone()} />
              )}
              {member && dialog?.kind === "link" && (
                <NewLinkDialog
                  member={member}
                  onLink={onLink}
                  onClose={close}
                  onGone={() => closeAsGone()}
                />
              )}
              {member && dialog?.kind === "remove" && (
                <RemoveDialog member={member} onClose={close} onGone={() => closeAsGone()} />
              )}
            </>
          );
        }}
      </Loaded>
    </Page>
  );
}

function MemberActions({
  member,
  onOpen,
}: {
  member: StaffMember;
  onOpen: (dialog: Dialog) => void;
}) {
  return (
    <>
      <Button look="quiet" onClick={() => onOpen({ kind: "link", member })}>
        {member.status === "active" ? "Replace passkey" : "New link"}
        <span className="visually-hidden"> for {member.fullName}</span>
      </Button>
      <Button look="quiet" onClick={() => onOpen({ kind: "role", member })}>
        Change role
        <span className="visually-hidden"> for {member.fullName}</span>
      </Button>
      <Button look="quiet" onClick={() => onOpen({ kind: "remove", member })}>
        Remove
        <span className="visually-hidden"> {member.fullName}</span>
      </Button>
    </>
  );
}

/** The only time a link is shown. It is kept in this page's memory and nowhere else. */
function LinkToSend({
  made: { member, link },
  onDone,
}: {
  made: StaffLinkAnswer;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState<boolean>();
  const [leaving, setLeaving] = useState(false);
  // The Staff menu leads to this same address, so a new visit to it means they want the list.
  const { key } = useLocation();
  const [openedAt] = useState(key);
  const blocker = useBlocker(
    ({ nextLocation }) => !copied && nextLocation.pathname !== paths.signIn,
  );
  const isBlocked = blocker.state === "blocked";
  const returnsToList = key !== openedAt;
  const done = useEffectEvent(onDone);
  useEffect(() => {
    if (returnsToList) done();
  }, [returnsToList]);
  return (
    <Page
      title={`Send this link to ${member.fullName}`}
      intro="They open it on their own device to set up a passkey."
    >
      <Notice tone="warning" title="We only show this link once">
        It works once{member.linkExpiresAt && `, until ${showMoment(member.linkExpiresAt)}`} (24
        hours). Anyone who has it can sign in as {member.fullName}, so send it only to them.
      </Notice>
      <div className="form">
        <Field
          label="Set-up link"
          readOnly
          value={link}
          onValue={() => undefined}
          onFocus={(event) => event.target.select()}
          onCopy={() => setCopied(true)}
        />
        {copied === true && <Notice tone="good">Link copied.</Notice>}
        {copied === false && (
          <Notice tone="danger">
            We couldn't copy it. Select the link above and copy it yourself.
          </Notice>
        )}
        <div className="actions">
          <Button
            onClick={() =>
              // Older browsers have no clipboard, which fails here like a refusal.
              Promise.resolve()
                .then(() => navigator.clipboard.writeText(link))
                .then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
            }
          >
            Copy link
          </Button>
          <Button look="secondary" onClick={() => (copied ? onDone() : setLeaving(true))}>
            Done
          </Button>
        </div>
      </div>
      {(leaving || isBlocked) && (
        <ConfirmDialog
          title="Leave without copying the link?"
          confirmLabel="Leave without copying"
          onConfirm={() => (isBlocked ? blocker.proceed() : onDone())}
          onClose={() => {
            setLeaving(false);
            if (isBlocked) blocker.reset();
          }}
        >
          <p>We can't show it again. You would have to make a new one for {member.fullName}.</p>
        </ConfirmDialog>
      )}
    </Page>
  );
}

/** Only when it is a new choice, so it isn't shown for someone who is an admin already. */
const AdminWarning = () => (
  <Notice tone="warning">
    Admins can do everything here, including adding and removing staff.
  </Notice>
);

const roleOptions = staffRoles.map((value) => ({
  value,
  label: staffRoleNames[value],
  hint: staffRoleHints[value],
}));

function InviteDialog({
  onLink,
  onClose,
  onAlreadyAdded,
}: {
  onLink: (made: StaffLinkAnswer) => void;
  onClose: () => void;
  onAlreadyAdded: (name: string) => void;
}) {
  // Made once for this form, so sending it again after a lost answer can't add them twice.
  const [id] = useState(() => crypto.randomUUID());
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<StaffRole>();
  const [checked, setChecked] = useState(false);
  const { busy, error, send } = useChange((body: InviteStaffBody) =>
    api.post<StaffLinkAnswer>("/staff", body),
  );
  const name = fullName.trim();
  useGone(error, true, () => onAlreadyAdded(name));
  return (
    <ConfirmDialog
      title="Invite staff"
      look="primary"
      confirmLabel="Make the link"
      busy={busy}
      error={messageOf(error)}
      onConfirm={() => {
        setChecked(true);
        if (name && role) send({ id, fullName: name, role }, onLink);
      }}
      onClose={onClose}
    >
      <p>You'll get a link to copy and send to them yourself.</p>
      <Field
        label="Full name"
        autoComplete="off"
        autoCapitalize="words"
        maxLength={120}
        value={fullName}
        onValue={setFullName}
        error={checked && !name ? "Enter a name." : undefined}
      />
      <RadioGroup
        legend="Role"
        options={roleOptions}
        value={role}
        onValue={setRole}
        error={checked && !role ? "Choose a role." : undefined}
      />
      {role === "admin" && <AdminWarning />}
    </ConfirmDialog>
  );
}

type MemberDialogProps = {
  /** The latest copy, so a second try sends the newest version. */
  member: StaffMember;
  onClose: (notice?: string) => void;
  onGone: () => void;
};

const memberPath = ({ id }: StaffMember) => `/staff/${id}`;

function RoleDialog({ member, onClose, onGone }: MemberDialogProps) {
  const [role, setRole] = useState<StaffRole>(member.role);
  const [same, setSame] = useState(false);
  const { busy, error, send } = useChange((body: ChangeStaffRoleBody) =>
    api.patch<StaffMemberAnswer>(memberPath(member), body),
  );
  useGone(error, member.status === "removed", onGone);
  return (
    <ConfirmDialog
      title={`Change the role of ${member.fullName}`}
      look="primary"
      confirmLabel="Save role"
      busy={busy}
      error={messageOf(error)}
      onConfirm={() => {
        setSame(role === member.role);
        if (role === member.role) return;
        send({ version: member.version, role }, () =>
          onClose(`${member.fullName} now has the role: ${lower(staffRoleNames[role])}.`),
        );
      }}
      onClose={() => onClose()}
    >
      <p>It changes what they can do straight away.</p>
      {problemOf(error)?.code === "changed" && (
        <p>
          <strong>Their role now: {staffRoleNames[member.role]}</strong>
        </p>
      )}
      <RadioGroup
        legend="Role"
        options={roleOptions}
        value={role}
        onValue={setRole}
        error={same && role === member.role ? "That's their role now. Choose another." : undefined}
      />
      {role === "admin" && member.role !== "admin" && <AdminWarning />}
    </ConfirmDialog>
  );
}

function NewLinkDialog({
  member,
  onLink,
  onClose,
  onGone,
}: MemberDialogProps & { onLink: (made: StaffLinkAnswer) => void }) {
  const { busy, error, send } = useChange((body: RenewStaffLinkBody) =>
    api.post<StaffLinkAnswer>(`${memberPath(member)}/new-link`, body),
  );
  useGone(error, member.status === "removed", onGone);
  const hasPasskey = member.status === "active";
  return (
    <ConfirmDialog
      title={
        hasPasskey
          ? `Replace the passkey for ${member.fullName}?`
          : `Make a new link for ${member.fullName}?`
      }
      look={hasPasskey ? "danger" : "primary"}
      confirmLabel={hasPasskey ? "Replace passkey" : "Make new link"}
      busy={busy}
      error={messageOf(error)}
      onConfirm={() => send({ version: member.version }, onLink)}
      onClose={() => onClose()}
    >
      <p>
        {hasPasskey
          ? "Their passkey stops working and they're signed out straight away. They can't sign in until they use the new link."
          : "Any link you sent before stops working."}
      </p>
    </ConfirmDialog>
  );
}

function RemoveDialog({ member, onClose, onGone }: MemberDialogProps) {
  const { busy, error, send } = useChange((body: RemoveStaffBody) =>
    api.post<StaffMemberAnswer>(`${memberPath(member)}/remove`, body),
  );
  useGone(error, member.status === "removed", onGone);
  return (
    <ConfirmDialog
      title={`Remove ${member.fullName}?`}
      confirmLabel="Remove"
      busy={busy}
      error={messageOf(error)}
      onConfirm={() =>
        send({ version: member.version }, () => onClose(`${member.fullName} was removed.`))
      }
      onClose={() => onClose()}
    >
      <p>
        They're signed out straight away and can't sign in again. What they did stays in Activity.
        You can't undo this, but you can invite them again.
      </p>
      {member.role === "admin" && (
        <p>
          Any unused links they made stop working. Check Activity for anyone they invited who has
          already joined.
        </p>
      )}
    </ConfirmDialog>
  );
}
