# 1b PR 3: management companies

**Spec:** `docs/specs/1b-people-and-admins.md`, criteria 19-24. **Status:** approved on the owner's standing instruction. Next migration: `0006`.

## Read first: problems found

1. **History can't name a company admin.** A `person` entry's `actor_id` is an `estate_people` id. An admin who gives a colleague access may have no record in that estate. Add a third actor kind, `company`.
2. **Reusing `findOrAddPerson` would leak.** When a number is saved under another name, it answers `person_exists` with that name. A company could learn the name of a resident. Company access needs its own path that never says so.
3. **`rolesEverHeld` reads only `estate_roles`.** A new company manager could rename a former one, and history would blame the wrong person. Having had company access must count as having been manager.
4. **The review misses homes.** The spec reviews people with a role. Someone from the old company who also has a home here keeps opening the estate as a resident. **Choice:** the review also lists them, view only. This goes slightly past the spec's wording.
5. **Ending without a replacement isn't in the PR 3 rules,** but `roles-and-permissions.md` lets the contact "appoint or end". **Choice:** include it. Otherwise an estate could never go back to an individual manager.
6. **The spec doesn't cover a wrong number for the first admin, or a company with no admin.** If staff could add an admin to a company, they could add themselves and open its estates, which breaks criterion 14. **Choice:** staff can't (see **Platform side**).
7. **Policies can loop.** PostgreSQL refuses a query when two tables' policies read each other. The new policies must follow the order given below.
8. **`data-model.md` says access is given "as what".** The spec allows manager only, so there is no role column until staff sets exist. Update the doc.

## How access works

**Worked out at each request, never copied into `estate_roles`.** A company person is a manager only while all three are current:

- their `company_members` row
- their `company_estate_access` row
- the `management_appointments` row that access belongs to

Ending an appointment therefore stops everyone with one change. Access belongs to one appointment and one membership, and neither can be reopened. So a renewed appointment, or a person added again, starts with nobody chosen.

- `withEstate` and `listMyEstates` share one SQL fragment, `companyAccessNow`. When it matches, they add `manager` to `roles`, without repeating it.
- `can`, `canGiveRole`, `canGiveSelf` and `canEndRole` then work unchanged. A company manager has `manager` and not `principal`, so can't give themselves anything. Add tests that prove it.

### Scopes

`setScope` sets or clears every value on every call, and `setStaffScope` does the same.

| Scope | Values set | What it sees |
|---|---|---|
| Estate | `app.estate_id` | One estate, as now |
| User | `app.user_id` | The person's own links, as now |
| Company | `app.company_id`, `app.member_id` | The company, its people, its current appointments and access rows, and the names of those estates |
| Company in an estate | both of those and `app.estate_id` | Estate tables show **that estate only** |

Every company-scope policy on an estate table also needs `current_estate_id() is null`. Without that, setting both would show the company's other estates.

`withCompany(db, {userId, companyId}, work)` is the only way in. It treats the company id as unchecked, like `withEstate` does, and needs a current admin row for that user. `inAppointedEstate(access, estateId, work)` then checks for a current appointment. It passes on a narrower type than `EstateAccess`, so nobody can call `listHomes` from it by mistake.

## Who a company person is in an estate

They get an `estate_people` row when first given access, made from the company's name for them and their phone number.

- **Number already saved there** (resident, guard, or another name): use that person and keep the estate's name for them. The company gets the same answer either way.
- **What the estate sees:** that person, marked "Manager for <company>". It never learns about their other estates or companies, or that the company uses another name.
- **Correcting the name in the estate:** only the contact, and never their own. `rolesEverHeld` adds `manager` for anyone who ever had an access row here. Its lock on the person already makes a new access row wait, through the foreign key.
- **Correcting the company's own name for them:** not in the spec. Remove them and add them again.

## Database: `0006_management_companies.sql`

Four tables. No separate company log: a member row can only be added and ended, so it holds its own record.

| Table | Columns | Needed for | Grants to `vento_app` |
|---|---|---|---|
| `management_companies` | `id`, `name`, `code` (unique), `created_at` | 19 | select |
| `company_members` | `id`, `company_id`, `user_id`, `full_name`, `is_admin`, `added_by`, `created_at`, `ended_by`, `ended_at` | 20, 24 | select; insert (company_id, user_id, full_name, is_admin); update (ended_at) |
| `management_appointments` | `id`, `estate_id`, `company_id`, `started_at`, `ended_at` | 19 | select; insert (estate_id, company_id); update (ended_at) |
| `company_estate_access` | `id`, `estate_id`, `appointment_id`, `company_id`, `member_id`, `person_id`, `started_at`, `ended_at` | 19, 20 | select; insert (the five ids after `id`); update (ended_at) |

Phone numbers stay in `users`, so there isn't another copy. `vento_platform` gets select on `management_companies` and nothing on the other three.

**Links**
- access `(estate_id, appointment_id, company_id)` to appointments
- access `(company_id, member_id)` to members
- access `(estate_id, person_id)` to people

**One current each** (unique indexes where `ended_at is null`)
- `management_appointments_one_current` (estate)
- `company_members_one_current` (company, user)
- `company_estate_access_one_current` (appointment, member)

### Policies

Row security is enabled and forced on all four. To avoid loops, a table's policies may read only tables to its right:

`estates`, `management_companies` → `management_appointments`, `company_members` → `company_estate_access` → `estate_people`

| Table | Estate scope | Company scope | User scope (`own_links`, select) |
|---|---|---|---|
| `management_companies` | select, if ever appointed here | select own | select, if a current member |
| `company_members` | select, if they ever had access here | select, insert, update own | own rows |
| `management_appointments` | `this_estate` | select own, current only | through own access |
| `company_estate_access` | `this_estate` | select own | through own person |
| `estates` | as now | select, if currently appointed | add live company access to the two existing routes |

- **Finding by code:** a select policy on `management_companies` where `code` equals `app.company_code`, set only for that lookup. This avoids giving the public API a function that runs as the owner.
- **Restrictive policies for `vento_app`:**
  - Appointments can be added or ended only when no company is set, so a company can't appoint itself.
  - Access can be added or ended only when `company_id = current_company_id()`.
  - While a company is set: no reading or changing `homes`, `occupancies` or `estate_roles`, no reading `audit_log`, no renaming people or the estate, and in `estate_people` only the person in `app.chosen_user_id`.
- **`audit_log`:** allow `company` in the `actor_kind` check. Replace `app_acts_as_people` with two cases:
  - `person`, with no company set
  - `company`, where `actor_id = current_member_id()`, that member is in the current company, the company is appointed there now, and `companyId` in the details is that company

### Triggers

They run as the caller. For a row outside the current estate or company they **do nothing**, so the policy gives the refusal. Triggers run before policies, and the isolation test expects the policy's message.

| Trigger | Rule |
|---|---|
| Members | Takes the company lock. The person acting must be a current admin of this company. Nobody can end themselves (`company_members_not_self`). Ends once, now. Fills in `added_by` and `ended_by`. Only `set_up_company`, which runs as `vento_owner`, can add the first admin |
| Appointments | Takes the estate lock. Ends once, now |
| Access | Takes the shared estate lock. The appointment and member must be current, the person acting a current admin, and the person the same `user_id` as the member. Ends once, now |

**What only the server checks:** that the person appointing is the owner contact, and that they gave the code.

## Platform side

One new function that runs as `vento_owner`: `set_up_company(name, code, admin_name, admin_phone)`. Staff need it because they have no access to `users`. It follows `set_up_estate`:

- The id comes from the browser.
- A repeat works only with the same details, from the same person, within an hour. Otherwise it answers `already_set_up`.
- It needs `inside_functions` policies for `vento_owner` on the two company tables, limited to `current_company_id()`.

**Staff see** a company's name, code and the date it was added. They never see its people or which estates it runs.

- **Wrong number for the first admin:** block that number, then add the company again. Don't give out the first code. The review screen shows the number large, as for estates.
- **No admin left:** nobody can remove themselves, so this happens only if the last admin disappears. Add a new company, and each estate's contact appoints it. Every estate decides for itself, and staff have no way in. The screens advise having two admins.

## Company codes

- Eight characters from 32 that are hard to confuse: 2-9 and A-Z without I and O. That is 40 bits. Shown as `ABCD-EFGH`. Capitals, spaces and hyphens don't matter when typing. Codes never change.
- **Limit:** 10 wrong codes an hour for each person. With 1,000 companies, guessing non-stop for a year has about a 1 in 12,500 chance of finding one. An estate has one contact, so a limit per estate adds nothing. Only contacts can try, so there is no limit per address.
- Count tries in `sign_in_tries`, under a keyed hash of the user id. It already clears itself daily. A wrong code must be an **answer, not an error**, or the count would be undone.
- **Wrong code:** always `company_not_found`.
- **Confirming:** the request sends the code, the `companyId` that was shown, and `currentId`, the appointment on screen or null. All three must match.

## Appoint, replace and end

Only the owner contact can, through a new permission, `company.manage`.

- **Replace** ends the old appointment and adds the new one in one transaction, with one history entry.
- **An individual manager stays** when a company is appointed. They are in the review, where the contact can end their role.
- The contact can't end one company person's access. They ask the company, or end the appointment.

## Two things at once

**Locks, always in this order:** company, then estate (several in id order), then code tries, then home and other rows as now. The first two are advisory locks on `'company:' || id` and `'estate:' || id`.

- `withEstate` takes the estate lock **shared**, with the scope, and reads roles in a later statement. Normal requests never wait for each other.
- Appoint, replace and end take it **exclusively**. They check the person and `company.manage` first, in a short transaction with no lock, and again after the lock.
- Every company change does the same: check for a current admin, take the company lock, check again.
- **Waiting is limited:** two seconds for the exclusive lock and the company lock, four for the shared one. After that the answer is `busy` and nothing is saved. The limit is part of `take_estate`, `take_company` and `share_estate`, which put back the limit for rows: half a second, in every estate request and company change. Otherwise a manager could make changes that wait for each other, and keep the contact from replacing them.
- Replace never takes the company lock, so the two can't block each other.

| At the same time | Result |
|---|---|
| Replace, and a request by A already running | Replace waits for it. A's next request is refused. So the review can't miss a role that was being saved |
| Replace, and A's admin choosing someone | If the choice is first, it ends with the appointment. If replace is first, the admin gets `not_found` |
| Two replacements, or a double tap | The second sees another `currentId` and gets `changed` |
| Two admins remove each other | The second finds itself removed and gets `no_company_access`. An admin always remains |
| Appoint, and a company person being removed | They don't affect each other. Nobody has access until chosen |
| Removing someone during their own request | That request may finish. The next is refused, as for roles today |
| Double tap on add person or give access | The unique index refuses the second: `already_in_company` or `already_has_access` |
| Access lost half way through a form | Refused, nothing saved, back to **Choose estate** |

## What each person leaves behind

| Who | What stays | What deals with it |
|---|---|---|
| Removed company admin | People they added, and access they gave | It belongs to the company. The dialog says to check the list. There are no invite links to outlive them |
| Removed company person | Roles and homes they gave | People and roles. Their access rows are ended in every estate, each with a history entry |
| Ended appointment, later renewed | Old access rows, which never work again | The admin chooses people afresh |
| Company manager who made guards or staff | Those roles, so the gate keeps working | The review |
| Role for a colleague, or under another number | The role | The review lists every role, whoever gave it |
| Home for themselves, or for a colleague who was chosen for this estate | The home link | The review lists it. The new manager ends it |
| Home for a colleague who was never chosen for this estate | The home link | Only History shows who added it. The review doesn't, because that would tell the estate who else works for the company. See **Risks** |
| Former individual manager with a home | The home link | The review lists it, with no company |
| Home under another number | The home link | Only History shows who added it. See **Risks** |
| Contact who is also a company person | Stays contact, stops being manager | Nothing needed |
| One person in two companies | Access through the other company, in other estates | An estate has one company at a time, so the two never mix |

## History

| Entry in the estate | Actor | Details |
|---|---|---|
| `company.appointed`, `company.ended` | The contact | `companyId` |
| `company.replaced` | The contact | `companyId`, `previousCompanyId` |
| `company_access.given`, `company_access.ended` | `company`, with the admin's member id | `personId`, `companyId` |

- The estate sees the company's name as the actor. `actorId` is null, and the admin is never named.
- Inside the estate, a company manager acts as their `estate_people` record, like any manager.
- A company's own changes are kept in `added_by`, `created_at`, `ended_by` and `ended_at`, which the trigger fills in and nobody can edit.
- Our Activity gets `company.created`, and looks up the company's name.

## Access review

For the contact. It opens after appointing, replacing or ending, and from **Management company** at any time. Nothing records that a review is "done", because the spec doesn't ask for it.

1. **Everyone with a role**, except the contact's own `principal` role: name, phone, role, start date, and the company appointed when it was given. That covers criterion 21 from the dates alone. The contact ends roles with the existing `DELETE /estate/roles/:id`.
2. **Anyone who was ever manager here, through a company or by role, isn't now, and still has a home here**, with a link to the home and "Ask your manager to check this". `company` is the one that chose them, or null.

Current managers aren't listed, and nor is the contact. A company colleague who was never chosen for this estate isn't either, so the estate doesn't learn who works there.

## Endpoints

**Estate API** (errors besides 400, 401, 403, 404)

| Endpoint | Permission | Errors |
|---|---|---|
| `GET /me/estates` (adds `companies` this person is an admin of) | signed in | |
| `GET /estate/company` (`current`: id, company name, since; or null) | company.manage | |
| `POST /estate/company/check` `{code}` (returns id, name) | company.manage | `company_not_found`, `too_many_tries` |
| `POST /estate/company` `{code, companyId, currentId}` | company.manage | those two, `changed`, `already_appointed` |
| `POST /estate/company/end` `{currentId}` | company.manage | `changed` |
| `GET /estate/access-review` (`roles`, `homes`) | company.manage | |
| `GET /companies/:id/estates` (company name and code, estates) | company admin | `no_company_access` on all of these |
| `GET /companies/:id/people` (with each person's estates) | company admin | |
| `POST /companies/:id/people` `{fullName, phone, isAdmin}` | company admin | `already_in_company` |
| `POST /companies/:id/people/:memberId/remove` | company admin | `changed`, `not_yourself` |
| `POST /companies/:id/people/:memberId/estates` `{estateId}` | company admin | `already_has_access` |
| `DELETE /companies/:id/access/:accessId` | company admin | `changed` |

- `no_company_access` is 404 and is the same for a company that doesn't exist.
- An estate that hasn't appointed the company is `not_found`.
- Any endpoint that changes a company, and any estate endpoint, can answer `busy` (503).
- An admin may choose themselves for an estate. They have no access until they do.

**Staff server**

| Endpoint | Permission | Errors |
|---|---|---|
| `GET /companies` | accounts.view | |
| `POST /companies` `{id, name, admin: {fullName, phone}}` (returns the company with its code) | accounts.edit | `already_set_up` |

**Changed answers**
- `RoleHolder` adds `company: {name} | null`, and `roles` can be empty.
- `HistoryEntry` adds `companyName` and `previousCompanyName`.
- `ActivityEntry` adds `company`.
- The `already_set_up` message stops saying "estate".

**Domain:** `company.manage` for `principal`. The code alphabet, `normaliseCompanyCode` and `showCompanyCode`. Codes are generated in `apps/api/src/secrets.ts`.

## Screens

**Estate admin**

| Path | Screen |
|---|---|
| `/e/:estateId/company` | Management company: who it is, replace, end. Empty: appoint one |
| `/e/:estateId/company/change` | Type the code, then confirm the name. Says who loses access and what stays |
| `/e/:estateId/review-access` | Review access |
| `/c/:companyId` | Company estates, with the code to give a contact. Empty: "No estates yet" |
| `/c/:companyId/people` | Company people: estates for each, remove |
| `/c/:companyId/people/add` | Add person. Offers admin, and advises having two |
| `/c/:companyId/people/:memberId` | Choose this person's estates |

- **Choose estate** lists the companies this person is an admin of, under their estates.
- **People and roles** shows "Manager for <company>", with no End button for that. **End all roles** says company access stays.
- **Overview** stops saying "no manager" while a company is appointed. If the company has chosen nobody, it says so.
- **History** has words for the five new entries.

**Internal admin:** `/companies` and `/companies/add` (details, then a review), and words for `company.created`.

Every screen has loading, empty, error and offline states, and works at 360 px. After a lost answer to a replacement, load the current company before offering to try again.

## Tests

| Criterion | Test |
|---|---|
| 19 | API: every A person, including an admin with access, is refused at the next request, and A's estate list no longer shows the estate. B's manager sees older homes, people and history. **Failure part way:** a test trigger, added as owner, fails first the new appointment, then the history entry. Each time A is still appointed and nothing was recorded. E2E: the whole journey |
| 20 | API: someone not chosen, chosen for another estate, or from another company. An admin choosing an estate that hasn't appointed them, or a colleague from another company. DB: the same through direct inserts |
| 21 | API: a guard and staff added by A's manager are in the review with A's name, and the contact ends them. Also an individual manager, and a former A person with a home |
| 22 | Below |
| 23 | E2E: all states at 360 px. Offline keeps typing and sends nothing later |
| 24 | API: repeat every change, and expect one entry each. Search history and Activity for test names and phones. Ids in capitals in the path, body and header, including removing yourself |

**Also**
- **Races:** every row in "Two things at once", with real parallel requests.
- **Leftovers:** every row in "What each person leaves behind". Include a renewed appointment and a person added again.
- **Identity:** a company person already saved as a resident, a guard, and under another name. The company's answer is identical each time.
- **Names:** a company manager can't rename a colleague or a former company manager. The contact can.
- **Codes:** the eleventh wrong try is refused, tries are counted when two arrive at once, and the code must match the company shown.
- **Servers:** each server's sign-in against every new route on the other.

**Isolation test changes**
- Seed an appointment and an access row through the real functions. Add both tables to `hiddenFromPlatform`.
- New sweep for the company tables: company A never sees B, and with an estate set, no estate table shows a second estate.
- The list of functions that run as the owner becomes four, still only for `vento_platform`.
- DB refusals: appointing as a company, reopening anything, access under an ended appointment, a mismatched person, a member added by a non-admin.

**Migration test:** extend `packages/db/test/setup.ts`. Apply to `0005`, add an estate with a manager, a home and history, apply `0006`, then check that access, lists and old history are unchanged.

## Build order

One branch and one pull request, with each step as its own commits.

1. **backend:** contract types, error codes, `company.manage`, code helpers. Commit, which unblocks frontend.
2. **Together, on separate files.** **backend:** migration and DB tests first, then queries, routes and API tests. **frontend:** screens against the types.
3. **frontend:** join to the real servers, then e2e.
4. **tester**, then **reviewer**, **security** and **ui-designer**; one fix pass.

| Agent | Owns |
|---|---|
| backend | `packages/{domain,db,contracts}`, `apps/api`, `data-model.md`, `DOMAIN.md` (add Company admin and Company person), `roles-and-permissions.md`, the decision |
| frontend | `packages/ui-web`, both admin sites, `e2e`, `SCREENS.md` |

**New backend files:** `packages/db/src/companies.ts` (company scope, people, access), `packages/db/src/appointments.ts` (appoint, replace, end, review), `apps/api/src/company-routes.ts`. **Changed:** `access.ts`, `people.ts`, `audit.ts`, `activity.ts`, `refused.ts`, `schema.ts`, `staff-access.ts`, `accounts.ts`, `app.ts`, `staff-app.ts`, `http.ts`, `secrets.ts`.

Neither agent applies `0006` to `vento_dev`. The coordinator does that after review, because an applied migration can't be edited.

## Decision record

**0019, how a management company reaches an estate.** It covers access worked out at each request, the company scope, staff being unable to add a company admin, and a fourth function (updating 0017).

**Hard to reverse:** history can't be edited, so for a `company` entry `actor_id` is the admin's `company_members` id for good.

## Risks

- **A home under another number** can't be told apart from a real resident. Today it opens an empty page. From 2a it could create visitor passes, so look at it again in that plan.
- **A home for a colleague who was never chosen** looks like a real resident too. The review leaves it out on purpose.
- **Company in an estate** sees only the estate's name, its own links and the one person being chosen. Restrictive policies enforce it, as well as the narrow type.
- **The phone number is the key.** Whoever takes over an admin's number can open all that company's estates. Blocking the number stops it. Decision 0014 already asks for alerts before the pilot.
- **A contact can appoint a company that didn't agree.** The company then sees an estate name it doesn't expect, and can ignore it.
- **Every estate request now takes a shared lock.** A replacement waits for running requests, and new ones wait behind it, for two seconds at most. A slow report later would make the replacement answer `busy`.
- **Two companies can have the same name.** The contact should get the code from the company itself. The screen says so.

## Not checked

This plan comes from reading the code. I ran no tests and no SQL. Before building on them, the backend agent should prove three things in the first DB tests: the policies don't loop, triggers leave the refusal to the policy, and a request that waited for the estate lock sees the new appointment.
