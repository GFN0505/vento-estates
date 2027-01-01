import type { EstateRole, LagosDate, OccupancyKind, TrialReason } from "@vento-living/domain";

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
  /** No company has that code, or not the one that was shown. */
  | "company_not_found"
  /** That company already runs this estate. */
  | "already_appointed"
  /** Not a current admin of this company, or no such company. We never say which. */
  | "no_company_access"
  /** That phone number belongs to someone in this company now. */
  | "already_in_company"
  /** This company person can already open that estate through the company. */
  | "already_has_access"
  | "not_yourself"
  // Only from the staff server.
  /** The set-up link was used, replaced or cancelled, or is over 24 hours old. */
  | "link_not_valid"
  /** Every way a passkey can fail. We never say which. */
  | "wrong_passkey"
  /**
   * That estate or company id was set up before. A repeat gets it only with the same details,
   * from the same person, within an hour, and before the contact's name is corrected.
   */
  | "already_set_up"
  /** The contact's name isn't the one given, or there is no contact. We never say which. */
  | "name_differs"
  /** The estate or company had other changes under way. Nothing was changed. Try again. */
  | "busy"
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

/**
 * `roles` is empty for someone whose only link is a home. It has `manager` for a company person
 * chosen for this estate, just as for an individual manager.
 */
export type MyEstate = { id: string; name: string; roles: EstateRole[] };
/** GET /me/estates */
export type MyEstates = {
  estates: MyEstate[];
  /** The companies this person is an admin of, in name order. Empty for almost everyone. */
  companies: { id: string; name: string }[];
};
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
  /** Roles given here. Empty for someone who is only here through the management company. */
  roles: { id: string; role: EstateRole }[];
  /**
   * Set for a manager from the management company. Nobody here can end that: the company does,
   * or the contact ends the appointment.
   */
  company: { name: string } | null;
};
/** GET /estate/people. Only people who hold a role now, or are managers from the company. */
export type RoleHolders = { people: RoleHolder[] };
/** PATCH /estate/people/:id */
export type PersonRenamed = { person: { id: string; fullName: string } };
/** POST /estate/roles */
export type RoleGiven = { roleId: string; personId: string };

// Management company, for the owner contact -----------------------------------

/**
 * GET /estate/company, and the answer to POST /estate/company (201) and POST /estate/company/end.
 * Null means no company is appointed. Replacing and appointing are the same request.
 */
export type CompanyAnswer = {
  current: {
    /** The appointment, not the company. Send it back as `currentId` with a change. */
    id: string;
    /** The company, as in `CompanyFound`. */
    companyId: string;
    name: string;
    /** When it was appointed. */
    since: string;
  } | null;
};
/** POST /estate/company/check. Show the name, then send `id` as `companyId` to appoint it. */
export type CompanyFound = { company: { id: string; name: string } };

/** One role. Someone with two roles is here twice. */
export type ReviewedRole = {
  /** The role. End it with DELETE /estate/roles/:id. */
  id: string;
  personId: string;
  fullName: string;
  phone: string;
  role: EstateRole;
  /** When it was given. */
  since: string;
  /** The company appointed when it was given, which may be the one here now. */
  givenUnder: { name: string } | null;
};
/**
 * One home of someone who was manager here, through a company or by role, and isn't now. The home
 * still opens the estate for them. View only.
 */
export type ReviewedHome = {
  /** The occupancy. */
  id: string;
  personId: string;
  fullName: string;
  phone: string;
  homeId: string;
  homeLabel: string;
  kind: OccupancyKind;
  /** The last day of access in Lagos, when one is set. */
  lastDay: LagosDate | null;
  /**
   * The company that chose them, which may be the one here now. The latest, if several did. Null
   * for someone who only ever held the manager role itself.
   */
  company: { name: string } | null;
};
/** GET /estate/access-review. Both are in name order. */
export type AccessReview = {
  /** Every current role but the contact's own `principal`. Not the company's own managers. */
  roles: ReviewedRole[];
  /** Nobody who is a manager now, by role or through the company. */
  homes: ReviewedHome[];
};

// Company pages, for a company admin ------------------------------------------
// These take the company's id in the path, and no x-estate-id.

/** GET /companies/:id/estates */
export type CompanyEstates = {
  company: {
    id: string;
    name: string;
    /** Without the hyphen. Use `showCompanyCode` to show it. It never changes. */
    code: string;
  };
  /** Estates that have appointed this company now, in name order. */
  estates: {
    /** The estate. */
    id: string;
    name: string;
    /** When the company was appointed. */
    since: string;
  }[];
};

export type CompanyPerson = {
  /** Their place in this company. The `:memberId` in paths. */
  id: string;
  fullName: string;
  phone: string;
  isAdmin: boolean;
  /** The person asking. They can't remove themselves, but may choose their own estates. */
  isSelf: boolean;
  /** When they were added to the company. */
  since: string;
  /** The estates they can open through this company now, in name order. */
  estates: {
    /** End it with DELETE /companies/:id/access/:accessId. */
    accessId: string;
    estateId: string;
    name: string;
  }[];
};
/** GET /companies/:id/people, in name order. Removed people aren't listed. */
export type CompanyPeople = { people: CompanyPerson[] };
/** POST /companies/:id/people and POST /companies/:id/people/:memberId/estates, both 201 */
export type CompanyPersonAnswer = { person: CompanyPerson };
// POST /companies/:id/people/:memberId/remove, sent with no body, and
// DELETE /companies/:id/access/:accessId answer 204.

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
  /** From the contact. */
  | "company.appointed"
  | "company.replaced"
  | "company.ended"
  /** From the company's admin, about `personName`. The company is shown as who did it. */
  | "company_access.given"
  | "company_access.ended"
  /** From our staff, who also write "estate.created", "role.given" and "person.renamed". */
  | "trial.changed"
  | "electricity.changed";

export type HistoryEntry = {
  id: string;
  createdAt: string;
  action: HistoryAction;
  /**
   * Who did it. Stays the same when a name is corrected. Null for platform staff, and for a
   * company admin, whose own name is never given.
   */
  actorId: string | null;
  /**
   * Their name as saved now, or the company's name for a company admin. Null means platform
   * staff.
   */
  actorName: string | null;
  /** Who it was about, by the name saved now. */
  personName: string | null;
  /** The home's name now. */
  homeLabel: string | null;
  /** For every `company` and `company_access` action. The new one, for `company.replaced`. */
  companyName: string | null;
  /** Only for `company.replaced`. */
  previousCompanyName: string | null;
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
