import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import type {
  BlockReason,
  LagosDate,
  ManagementType,
  StaffRole,
  TrialReason,
} from "@vento-estates/domain";

// What the staff server answers. Times are ISO text in UTC. Errors use `ApiError`.

// Sign-in ---------------------------------------------------------------------

/** POST /auth/setup/start. Give `options` to `startRegistration` as `optionsJSON`. */
export type SetUpStarted = {
  challengeId: string;
  /** Whose link it is, to show on the page. */
  fullName: string;
  options: PublicKeyCredentialCreationOptionsJSON;
};
// POST /auth/setup/finish answers 204. The person then signs in.

/** POST /auth/start, sent with no body. Give `options` to `startAuthentication`. */
export type StaffSignInStarted = {
  challengeId: string;
  options: PublicKeyCredentialRequestOptionsJSON;
};

export type Me = { id: string; fullName: string; role: StaffRole };
/** GET /me, and POST /auth/finish, which also sets the cookie */
export type MeAnswer = { me: Me };
// POST /auth/sign-out, sent with no body, answers 204.

// Estates ---------------------------------------------------------------------

/** What we hold about an estate as a customer. Never its homes, people or history. */
export type EstateAccount = {
  id: string;
  name: string;
  state: string;
  managementType: ManagementType;
  trial: {
    startsOn: LagosDate;
    /** The last day. Send it back as `previousEndsOn` with a change. */
    endsOn: LagosDate;
  };
  electricity: {
    /** This estate's own switch. */
    switchedOn: boolean;
    /** True only when the master switch is on too. */
    isOn: boolean;
  };
};
/** GET /estates, in name order */
export type EstateAccounts = { estates: EstateAccount[] };
/**
 * GET /estates/:id, POST /estates (201, and the same for a repeat), PATCH /estates/:id/trial
 * and POST /estates/:id/electricity
 */
export type EstateAccountAnswer = { estate: EstateAccount };
// PATCH /estates/:id/contact-name answers 204.

// Companies -------------------------------------------------------------------

/** What we hold about a management company. Never its people or which estates it runs. */
export type CompanyAccount = {
  id: string;
  name: string;
  /** Without the hyphen. Use `showCompanyCode` to show it. It never changes. */
  code: string;
  createdAt: string;
};
/** GET /companies, in name order. Two can have the same name. */
export type CompanyAccounts = { companies: CompanyAccount[] };
/** POST /companies (201, and the same for a repeat) */
export type CompanyAccountAnswer = { company: CompanyAccount };

// POST /phones/block and /phones/unblock always answer 204, whether or not the number has an
// account.

// Settings --------------------------------------------------------------------

export type TrialLength = { id: string; days: number; startsOn: LagosDate };
/** GET /settings, POST /settings/trial and POST /settings/electricity */
export type SettingsAnswer = {
  settings: {
    trial: {
      /** Used for a trial that starts today. */
      current: TrialLength;
      /** Those that will take over later, soonest first. */
      upcoming: TrialLength[];
      /** The newest one saved, current or not. Send it back with a change. */
      latestId: string;
    };
    /** The master switch. */
    electricity: { on: boolean };
  };
};

// Platform staff --------------------------------------------------------------

/**
 * `invited`: has a link that still works. `needs_link`: has no passkey and no working link.
 * `active`: has a passkey.
 */
export type StaffStatus = "invited" | "needs_link" | "active" | "removed";
export type StaffMember = {
  id: string;
  fullName: string;
  role: StaffRole;
  /** Send this back with every change. */
  version: number;
  status: StaffStatus;
  /** Only for `invited`. */
  linkExpiresAt: string | null;
  createdAt: string;
  removedAt: string | null;
};
/** GET /staff, in name order, removed staff last */
export type StaffList = { staff: StaffMember[] };
/** PATCH /staff/:id and POST /staff/:id/remove */
export type StaffMemberAnswer = { member: StaffMember };
/** POST /staff (201) and POST /staff/:id/new-link. The link is never shown again. */
export type StaffLinkAnswer = { member: StaffMember; link: string };

// Activity --------------------------------------------------------------------

export type ActivityAction =
  // About an estate. These are in its own history too.
  | "estate.created"
  | "trial.changed"
  | "electricity.changed"
  | "person.renamed"
  // Ours only.
  | "company.created"
  /** Gave a wrong name for the contact of `estate`, so nothing changed. */
  | "person.rename_refused"
  | "staff.invited"
  /** By the command on our server. `staffName` is the admin it invited. */
  | "staff.invited_by_command"
  | "staff.link_renewed"
  | "staff.passkey_set_up"
  | "staff.role_changed"
  | "staff.removed"
  | "phone.blocked"
  | "phone.unblocked"
  | "settings.trial_changed"
  | "settings.electricity_changed";

export type ActivityEntry = {
  id: string;
  createdAt: string;
  action: ActivityAction;
  /** Who did it. */
  staffId: string;
  staffName: string;
  /** The estate it was about. */
  estate: { id: string; name: string } | null;
  /** The management company it was about. */
  company: { id: string; name: string } | null;
  /** The member of staff it was about. */
  member: { id: string; fullName: string } | null;
  details: {
    /** For `trial.changed`, the last day before and after. */
    from?: LagosDate;
    to?: LagosDate;
    /** A trial reason for `trial.changed`, and a block reason for `phone.blocked`. */
    reason?: TrialReason | BlockReason;
    /** For both electricity actions. */
    on?: boolean;
    /** For `staff.invited` and `staff.role_changed`, the role given. */
    role?: StaffRole;
    /** For `staff.role_changed`. */
    previousRole?: StaffRole;
    /** For `settings.trial_changed`. */
    days?: number;
    startsOn?: LagosDate;
    /** For `staff.invited_by_command`, when it cancelled every admin's passkey. */
    lostPasskeys?: true;
  };
};
/** GET /activity?before=<next>. Newest first. */
export type ActivityPage = { entries: ActivityEntry[]; next: string | null };
