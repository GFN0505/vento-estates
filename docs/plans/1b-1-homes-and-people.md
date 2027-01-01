# 1b PR 1: homes and people

**Spec:** `docs/specs/1b-people-and-admins.md`, criteria 1-8 and 22-24 (then numbered 18-20). **Status:** approved on the owner's standing instruction. Builds on the 1a review fixes (migration `0002`).

## Database: `0003_homes_and_people.sql`

Needs the `btree_gist` extension. `vento_owner` can create it because it owns the database; production must match.

**`homes`**: `id`, `estate_id`, `label` (1-60, trimmed), `version int default 1`, `archived_at`, `created_at`.
- `unique (estate_id, id)`. Unique `(estate_id, lower(label)) where archived_at is null`, so an archived name can be reused.

**`occupancies`**: `id`, `estate_id`, `home_id`, `person_id`, `kind` (owner, tenant, household), `lives_here`, `under_id`, `starts_at default clock_timestamp()`, `own_ends_at`, `ends_at`, `created_at`.
- Links include `estate_id`. `under_id` also includes `home_id`, so it can't point to another home.
- Checks: `ends_at >= starts_at`; only owners may live elsewhere; `under_id` is set exactly for household.
- Three `exclude using gist` rules on `tstzrange(starts_at, ends_at)`: one owner per home, one tenant per home, one link per person per home.
- Index `person_id` and `under_id`, each after `estate_id`.

A future end date fills the place until that moment. A new tenant can be added only after the old one's last day, so cancelling a move-out never collides.

**Two end dates.** `own_ends_at` is what the manager chose for this person. `ends_at` is when access really stops, and only triggers set it. For household it is the earlier of their own and their main person's. Cancelling therefore restores each member's own date.

**Triggers** (run as the caller, so row security applies)
- Before insert: lock the home; refuse if archived.
- Before insert or update: refuse changing an ended link, or a new `own_ends_at` before `now()`. Work out `ends_at`. The main person must live there and not be household.
- After a main person's `ends_at` changes: recalculate household links that haven't ended.
- Before archiving: refuse if any link is current.

**Shared rule:** SQL function `is_current(starts_at, ends_at, at default now())`, used by every query and policy.

**Security:** forced row-level security and `this_estate` on both tables, for `vento_app` only. Platform staff get no grant.
- `own_links` (select) on `occupancies`, by `current_user_id()`. None on `homes`.
- Replace `own_links` on `estates`: a current role **or** a current occupancy.

| Table | Grants to `vento_app` |
|---|---|
| homes | select; insert (estate_id, label); update (label, version, archived_at) |
| occupancies | select; insert (estate_id, home_id, person_id, kind, lives_here, under_id); update (own_ends_at) |
| estate_people | add update (full_name) |

Insert with plain SQL, as `insertRole` does, because Drizzle names every column.

## Access and time

- `withEstate` loads current roles and occupancies in one transaction and refuses only if both are empty. A resident gets `roles: []`, so every permission check fails.
- `inEstate` takes `null` as the permission for `GET /estate` only, meaning "any current link".
- `listMyEstates` includes occupancies, with `roles: []`.
- A last day is stored as the next midnight in Lagos. Access needs `ends_at > now()`: 23:59:59 works, 00:00:00 doesn't. No job is involved.
- A request already running may finish. The next is refused.
- **End now** uses `clock_timestamp()` in SQL. JavaScript dates lose precision.

## Two changes at once

Every change to a home starts with:

`update homes set version = version + 1 where id = … and version = <sent> and archived_at is null returning …`

This locks the home and detects conflicts together. The second request waits, matches nothing and gets `409 changed`. That covers move-out versus adding household, and double taps.

- A last day passing doesn't change the version. Ending, cancelling or adding under an ended person also returns `changed`.
- Names use the old value: `PATCH` sends `previousName`.
- Map known constraint names to refusals, never a 500.

## Permissions

- Add `homes.view` (contact, manager, committee) and `homes.edit` (manager).
- Rename `people.add` to `people.edit` (contact, manager). It covers roles and name corrections.
- **Giving yourself a role:** 1a now refuses it for everyone, but the spec lets the contact also be manager. Allow exactly that case: a current contact giving themselves `manager`. Find the person from the phone number **before** this check, or typing your own number would get round it.

## Endpoints

`person` is `{ fullName, phone }` or `{ personId }`. If the phone is already here under a different name, return `409 person_exists` with the saved name and id in a new optional `details`. The screen asks "This number belongs to Ada Obi. Add them?" and resends with `personId`.

| Endpoint | Permission | Errors besides 400, 401, 403, 404 |
|---|---|---|
| `GET /me/estates` | signed in | |
| `GET /estate` (id, name, roles) | any link | |
| `GET /estate/homes` (with owner and tenant names) | homes.view | |
| `POST /estate/homes` `{labels}` (1-500) | homes.edit | `duplicate_homes`, listing pasted twice and already here |
| `GET /estate/homes/:id` (current, past) | homes.view | |
| `PATCH /estate/homes/:id` `{version, label}` | homes.edit | `changed`, `duplicate_homes` |
| `POST …/:id/archive` `{version}` | homes.edit | `changed`, `home_occupied` |
| `POST …/:id/occupancies` `{version, kind, livesHere or underId, person}` | homes.edit | `changed`, `owner_exists`, `tenant_exists`, `already_in_home`, `person_exists` |
| `POST …/occupancies/:oid/end` `{version, lastDay or null}` | homes.edit | `changed`, `date_passed` |
| `POST …/:oid/cancel-end` `{version}` | homes.edit | `changed`, `ends_with_main` |
| `POST …/:oid/lives-here` `{version, livesHere}` | homes.edit | `changed`, `move_out_pending` |
| `GET /estate/people` (current role holders) | people.view | |
| `PATCH /estate/people/:id` `{fullName, previousName}` | people.edit | `changed` |
| `POST /estate/roles` `{role, person}` | people.edit + `canGiveRole` | `already_has_role`, `person_exists` |
| `DELETE /estate/roles/:id`, `DELETE /estate/people/:id/roles` | people.edit + `canEndRole` | `changed` if already ended |
| `GET /estate/audit` | audit.view | |

- `POST /estate/roles` replaces the two 1a `POST` routes.
- **No paging for people.** `listPeople` returns only current role holders, a short list. Residents are reached through Homes, searched in the browser by home, owner or tenant name. Nothing personal goes in a URL. Homes come in one response; test with 1,000. History keeps its paging.
- `NoEstateAccess` gets its own code, `no_estate_access` (404), identical for an unknown estate. The site needs it to return to **Choose estate**.
- **Lives here** ends the old link and adds the new one in one transaction. Changing to "no" also ends that owner's household; the screen says so first.

**History:** `homes.added` (count), `home.renamed`, `home.archived`, `occupancy.added`, `occupancy.ended` (last day, household count), `occupancy.end_cancelled`, `occupancy.lives_here_changed`, `person.renamed`. One entry per change; ending all roles writes one per role. Stop writing `person.added` beside `role.given`, but still display old entries. Store ids only and look up names when reading.

## Website

- `apps/estate-admin`: Vite, React 19, react-router, react-query, plain CSS. Tokens and shared parts in `packages/ui-web`.
- The browser calls `/api` on its own origin; the proxy removes the prefix and keeps `Origin`, which must be in `WEB_ORIGINS`. Production needs the same, plus `TRUSTED_PROXY_COUNT`.
- The estate id is in the URL and sent as `x-estate-id`. Query keys start with it.
- **Set react-query mutations to `networkMode: "always"` and `retry: false`.** The default holds offline changes and sends them later, which the spec forbids.
- `no_estate_access`: clear that estate's cache, go to **Choose estate**. `401`: clear everything, go to **Sign in**. `changed`: refetch, keep typed details, show a notice.
- Import only types from `contracts`. Move `brand` to `@vento-estates/config/brand`, so server settings code isn't bundled.

| Path | Screen |
|---|---|
| `/sign-in`, `/estates` | Sign in; Choose estate |
| `/e/:estateId` | Overview, or "Nothing for you here yet" |
| `…/homes`, `/homes/add`, `/homes/:id` | Homes; Add homes; Home |
| `…/homes/:id/add-person`, `/move-out/:oid` | Add person; Move out |
| `…/people`, `/people/add-role`, `/history` | People and roles; Add role; History |

**`ui-web`:** AppShell, Button, Field, PhoneField, TextArea, RadioGroup, DateField, StackedList, Badge, Notice, OfflineBanner, ConfirmDialog, EmptyState, ErrorState, Loading.

## Tests

| Criterion | Test |
|---|---|
| 1 | API: 50 names with 2 duplicates saves none, including case and spacing. E2E: fix and save |
| 2 | DB: direct inserts refused, also with a future end date. API: two at once, one wins |
| 3 | API: three sessions refused after **End now**; past list has dates |
| 4 | DB: `is_current` at 23:59:59 and 00:00:00 Lagos; stored end is the right instant; a short real expiry through `withEstate`. Cancel keeps a member's own earlier and later dates |
| 5 | API: leave one of two homes, estate still opens |
| 6 | API and E2E: replace the manager |
| 7 | API: every endpoint against every role, resident included; own phone number as `person` |
| 8 | API and DB: archive refused, including a race with adding someone |
| 18 | Seed both tables in the isolation test. Add an insert using **only granted columns**: the general test copies whole rows, so a missing grant would hide a broken policy. Let the platform test accept "permission denied" here |
| 19 | E2E at 360 px: no sideways scroll; all states; offline keeps typing and sends nothing on reconnect |
| 20 | API: repeat each change, one record and one entry. Search history for test names and phones |

Also race move-out with adding household.

`e2e/` uses Playwright (Chromium) and its own server around `createApp`, with in-memory SMS and database `vento_test_e2e`. Give each test its own phone and `clientAddress`, or sign-in limits will fail the run.

## Build order

1. **backend:** contract types, error codes, permissions, `dates.ts` (only `lagosDate` and `endOfLagosDay` from the draft), `config/brand`, `"e2e"` in `testing.ts`, new database in `init.sql`. Commit, which unblocks frontend.
2. In parallel worktrees. **backend:** migration, `schema.ts`, `homes.ts`, `occupancies.ts`, access, audit, routes, tests, `data-model.md`, `roles-and-permissions.md`, decision 0015. **frontend:** `ui-web`, then screens against the types.
3. **frontend:** join to the real API, then `e2e/`.
4. **tester**, then **reviewer**, **security** and **ui-designer**; one fix pass.

| Agent | Owns |
|---|---|
| backend | `packages/{domain,db,contracts,config}`, `apps/api`, `infra` |
| frontend | `packages/ui-web`, `apps/estate-admin`, `e2e`, root `package.json`, `pnpm-workspace.yaml`, lockfile, `turbo.json`, CI, `SCREENS.md` |

Backend adds no dependencies. The coordinator does `CHANGELOG.md` and `RUNBOOK.md`.

## Risks

- `init.sql` runs only on a new database volume. Create `vento_test_e2e` once by hand in the running container; don't restart it.
- Later stages must check `ends_at`, never `own_ends_at`.
- Secure cookies on `http://localhost` work in Chrome but may fail in Safari.
- **Decision 0015:** one owner and one main tenant per home, enforced by date ranges.
