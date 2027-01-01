import type { EstateRole, LagosDate, OccupancyKind, TrialReason } from "@vento-estates/domain";

// What the API answers. Times are ISO text in UTC.

// Errors ----------------------------------------------------------------------

export type ErrorCode =
  | "invalid_input"
  | "signed_out"
  | "wrong_code"
  | "wrong_origin"
  | "not_allowed"
  /** The record isn't in this estate. */
  | "not_found"
  /** No current link to this estate, or no such estate. We never say which. */
  | "no_estate_access"
  | "too_large"
  | "too_many_codes"
  | "too_many_tries"
  /** Someone changed it first. Load it again. */
  | "changed"
  | "duplicate_homes"
  | "home_occupied"
  | "owner_exists"
  | "tenant_exists"
  | "already_in_home"
  /** That phone number is saved here under another name. Confirm, then send `personId`. */
  | "person_exists"
  | "date_passed"
  /** A household member who would still stop then, because their owner or tenant does. */
  | "ends_with_main"
  | "move_out_pending"
  | "already_has_role"
  // Only from the staff server.
  /** The set-up link was used, replaced or cancelled, or is over 24 hours old. */
  | "link_not_valid"
  /** Every way a passkey can fail. We never say which. */
  | "wrong_passkey"
  /**
   * That estate id was set up before. A repeat gets the estate only with the same details, from
   * the same person, within an hour, and before the contact's name is corrected.
   */
  | "already_set_up"
  /** The contact's name isn't the one given, or there is no contact. We never say which. */
  | "name_differs"
  | "not_yourself"
  | "server_error";

/** Extra facts that come with some errors. */
export type ErrorDetails = {
  person_exists: { personId: string; fullName: string };
  duplicate_homes: {
    /** Sent more than once. */
    repeated: string[];
    /** Already in the estate. */
    existing: string[];
  };
};

type ErrorBody<Code extends ErrorCode> = {
  code: Code;
  message: string;
  requestId: string;
} & (Code extends keyof ErrorDetails ? { details: ErrorDetails[Code] } : unknown);

/** Checking `error.code` tells TypeScript which details are there. */
export type ApiError = { error: { [Code in ErrorCode]: ErrorBody<Code> }[ErrorCode] };

// Sign-in ---------------------------------------------------------------------

/** POST /auth/code */
export type CodeSent = { requestId: string; message: string };
/** POST /auth/verify. The token is null on the web, which gets a cookie. */
export type SignedIn = { token: string | null };

// Estate ----------------------------------------------------------------------

/** `roles` is empty for someone whose only link is a home. */
export type MyEstate = { id: string; name: string; roles: EstateRole[] };
/** GET /me/estates */
export type MyEstates = { estates: MyEstate[] };
export type OpenEstate = MyEstate & {
  /** The last day of the trial. Null for staff, guards and residents. */
  trialEndsOn: LagosDate | null;
};
/** GET and PATCH /estate */
export type EstateAnswer = { estate: OpenEstate };

// Homes -----------------------------------------------------------------------

/** `owner` and `tenant` are the names of the current ones. Both null means an empty home. */
export type HomeSummary = {
  id: string;
  label: string;
  archivedAt: string | null;
  owner: string | null;
  tenant: string | null;
};
/** GET /estate/homes, in name order, archived homes included */
export type HomeList = { homes: HomeSummary[] };
/** POST /estate/homes */
export type HomesAdded = { homes: { id: string; label: string }[] };

export type HomePerson = {
  /** The occupancy. Ending, cancelling and `underId` use this, not `personId`. */
  id: string;
  personId: string;
  fullName: string;
  /** Null for committee members, who don't see residents' phone numbers. */
  phone: string | null;
  kind: OccupancyKind;
  livesHere: boolean;
  /** For a household member, the occupancy they are under. */
  underId: string | null;
  startsAt: string;
  endsAt: string | null;
  /** The last day of access in Lagos. */
  lastDay: LagosDate | null;
  /** They stop when their owner or tenant does, so cancelling their own date changes nothing. */
  endsWithMain: boolean;
};
export type Home = {
  id: string;
  label: string;
  /** Send this back with every change. */
  version: number;
  archivedAt: string | null;
  /** Includes people with a last day still to come. */
  current: HomePerson[];
  /** Latest to leave first. */
  past: HomePerson[];
};
/** GET /estate/homes/:id, and the answer to every change to a home or the people in it */
export type HomeAnswer = { home: Home };

// People and roles ------------------------------------------------------------

export type RoleHolder = {
  id: string;
  fullName: string;
  phone: string;
  roles: { id: string; role: EstateRole }[];
};
/** GET /estate/people. Only people who hold a role now. */
export type RoleHolders = { people: RoleHolder[] };
/** PATCH /estate/people/:id */
export type PersonRenamed = { person: { id: string; fullName: string } };
/** POST /estate/roles */
export type RoleGiven = { roleId: string; personId: string };

// History ---------------------------------------------------------------------

export type HistoryAction =
  | "estate.created"
  | "estate.renamed"
  /** Only in older entries. */
  | "person.added"
  | "person.renamed"
  | "role.given"
  | "role.ended"
  | "homes.added"
  | "home.renamed"
  | "home.archived"
  | "occupancy.added"
  | "occupancy.ended"
  | "occupancy.end_cancelled"
  | "occupancy.lives_here_changed"
  /** From our staff, who also write "estate.created", "role.given" and "person.renamed". */
  | "trial.changed"
  | "electricity.changed";

export type HistoryEntry = {
  id: string;
  createdAt: string;
  action: HistoryAction;
  /** Who did it. Stays the same when a name is corrected. Null means platform staff. */
  actorId: string | null;
  /** Their name as saved now. Null means platform staff. */
  actorName: string | null;
  /** Who it was about, by the name saved now. */
  personName: string | null;
  /** The home's name now. */
  homeLabel: string | null;
  details: {
    role?: EstateRole;
    kind?: OccupancyKind;
    /** How many homes were added. */
    count?: number;
    lastDay?: LagosDate;
    /** How many household members stop with them. */
    household?: number;
    livesHere?: boolean;
    /** The trial's last day before the change, and after it. */
    from?: LagosDate;
    to?: LagosDate;
    reason?: TrialReason;
    /** The estate's own electricity switch. */
    on?: boolean;
  };
};
/** GET /estate/audit?before=<next>. Newest first. */
export type HistoryPage = { entries: HistoryEntry[]; next: string | null };
