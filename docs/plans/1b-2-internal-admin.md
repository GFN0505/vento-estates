# 1b PR 2: internal admin

**Spec:** `docs/specs/1b-people-and-admins.md`, criteria 9-18 and 22-24. **Status:** approved on the owner's standing instruction. Next migration: `0005`.

## Read first: problems found

1. **The rescue command can't rescue a lone admin who loses their device.** The database still shows a working passkey, so the command refuses and we are locked out. **Recommended:** add `--lost-passkeys`, which revokes every admin's passkey and invites a new admin in one transaction. It is logged. Whoever runs it already holds the platform database password, so it gives them nothing new. The runbook should also say to keep two admins. Accepted, and listed for the owner to review.
2. **Blocking has a race.** A sign-in running during a block can save a session afterwards, and that session would work again after unblocking. `vento_app` can't lock the `users` row, because that needs an update grant. Fixed with a round number (see **Blocking**).
3. **A repeated set-up can hide a wrong phone number.** The answer is lost, staff correct the phone and send again, and "already done" would look like success with the wrong number saved. A repeat must match every detail or be refused.
4. **Changing old estates in the migration silently does nothing**, because `vento_owner` sees no rows under forced row security. Lift `force` on `estates` for that one update, then put it back. Both happen in the migration's transaction.

## Database: `0005_internal_admin.sql`

Five new tables. None has `estate_id`, and `vento_app` gets no grant on any of them.

| Table | Columns | Needed for | Grants to `vento_platform` |
|---|---|---|---|
| `platform_staff` | `id`, `full_name`, `role`, `version`, `invite_hash` (unique), `invite_expires_at`, `credential_id` (unique), `public_key`, `counter`, `created_at`, `removed_at` | 9, 17 | select; insert (id, full_name, role, invite_hash, invite_expires_at); update (all but id, full_name, created_at) |
| `platform_sessions` | `id`, `staff_id`, `credential_id`, `token_hash` (unique), `expires_at`, `ended_at`, `created_at` | 9, 18 | select; insert; update (ended_at) |
| `platform_challenges` | `id`, `purpose` (sign_in, set_up), `staff_id`, `challenge`, `ip_hash`, `expires_at`, `created_at` | 9 | select, insert, delete |
| `platform_settings` | `id`, `name` (trial_days, electricity_on), `value int`, `starts_on date`, `created_at` | 11, 13 | select; insert (name, value, starts_on) |
| `platform_activity` | `id`, `staff_id`, `action`, `about_estate_id`, `target_id`, `details`, `created_at` | 17 | select; insert (action, about_estate_id, target_id, details) |

- **Invite and passkey sit on the staff row.** One live invite and one passkey per person is all the criteria need. One row lock then covers role, removal and passkey. Checks: passkey columns are all set or all empty, and the same for the invite columns.
- **Settings are append-only.** The value in force is the row with the latest `starts_on` up to today in Lagos, then the latest id. Checks: 1-365 days, 0 or 1 for the switch, and `starts_on` not before the day it was created. Add one row: 30 days from today. No electricity row means off.
- **Activity is append-only.** `staff_id` is `not null default current_staff_id()` with a link to `platform_staff`, and has no insert grant. The server can't leave it out or name someone else. Call the column `about_estate_id`, because `estate_id` would pull the table into the isolation tests.
- **Trigger on `platform_staff`:** a removed person never changes again. Removing sets the time and clears the invite and passkey. Refuse a change to your own role, removal, invite or passkey (`old.id = current_staff_id()`), constraint name `platform_staff_not_self`.

**`estates`:** add `trial_starts_on`, `trial_ends_on` (both not null, end not before start) and `electricity_on default false`. No new tables until 5a and 6b need more. `trial_ends_on` is the last day, so 30 days from 1 January ends on 30 January. Old estates count from the day they were created.

**`users`:** add `sign_in_round int not null default 1`. **`sessions`:** the same. **`login_codes`:** add it as nullable.

### Taking access away (criterion 14)

- `revoke all` on `users`, `estate_people` and `estate_roles` from `vento_platform`. This also removes its column grants. Revoke `select` on `audit_log` and `insert` on `estates`.
- Change `this_estate` on `estate_people`, `estate_roles` and `audit_log` to `vento_app` only.
- **`audit_log`:** platform keeps column inserts through one insert policy: this estate, `actor_kind = 'platform'` and `actor_id = current_staff_id()`. No `returning`, because it can't read the row back.
- **`audit_log`, every role:** `check (actor_id is not null) not valid`. New rows must name someone. Old rows stay and still show "Platform staff".
- **`estates`:** add a select policy `using (true)` for `vento_platform`, because staff need the full list. Changes still need the chosen estate. Grant update on (trial_ends_on, electricity_on) only.

### Functions

`current_staff_id()` is written like `current_estate_id()`. It reads `app.staff_id`, set for one transaction.

The other three are `security definer`, owned by `vento_owner`, with `search_path = pg_catalog, public, pg_temp`. Run `revoke all … from public`, then grant execute to `vento_platform` only.

They run as `vento_owner`, which row security also limits. So `estates`, `estate_people` and `estate_roles` each get a policy **to `vento_owner`**, for `current_estate_id()` only. Foreign key checks don't need one.

| Function | What it does |
|---|---|
| `set_up_estate(name, state, type, contact_name, phone)` | Inserts the estate with id `current_estate_id()`, `on conflict (id) do nothing`. Works out the trial from settings. Adds the user, person and `principal` role. Returns the person and role ids. If the estate exists: returns "repeat" when every detail matches, otherwise raises `estates_already_set_up` |
| `correct_contact_name(previous, new)` | Updates the person who is `principal` now, only if the saved name equals `previous`. Returns the person id or null |
| `set_phone_blocked(phone, blocked)` | Blocking adds the number if it is new, sets `blocked` and raises `sign_in_round`. Unblocking sets `active`. Returns the user id, or null if nothing changed |

Making an estate is one function, so platform staff can never add a contact to an existing estate. That is 2c.

### Blocking

- `saveLoginCode` stores the user's round on the code, or null if no code was sent.
- `redeemLoginCode` reads the user's status and round in one statement, needs the code's round to match, and copies it to the session.
- `findSession` needs `active` and equal rounds. Old sessions and old codes can never work again, whatever the timing, and no lock is needed.
- A number with no account becomes a blocked row, so it stays blocked if an estate adds it later.

## Access

`withStaff(db, tokenHash, permission, work, { estateId?, lock? })` is the only way in. In one transaction it:

1. Takes an advisory lock first if asked: `staff` for staff changes, `settings` for settings.
2. Reads the session joined to staff, `for share of` the staff row. It needs the same `credential_id`, not removed, not ended and not expired.
3. Checks the permission, then sets `app.staff_id` and `app.estate_id`.

`recordStaffAction` always writes Activity, and also `audit_log` when the action is about an estate. It uses a typed event list, as `audit.ts` does.

| At the same time | Result |
|---|---|
| Removal or role change during a request | It waits for the running request to finish. The next one is refused or uses the new role |
| Two admins remove each other | The staff lock puts them in order. The second finds itself removed and gets 401. Nobody can remove themselves, so one admin always remains |
| One invite used twice | One `update … where invite_hash = … and invite_expires_at > now()`. The second matches nothing |
| Removal or new link during sign-in | Sign-in updates the staff row with the same conditions, then adds the session. It either fails or its session is already dead |
| Two taps on **Set up estate** | The second waits on the id, then returns the same estate with no new entries |
| Two changes to settings or one trial | Each sends what it saw. The second gets `changed` |

**Ids in capitals:** every id goes through `idParam`, which lowercases it. The trigger compares real UUIDs, so it still holds if the server's check is missed.

## Permissions (`packages/domain/src/staff.ts`)

`staffCan(role, permission)`, kept apart from `can`.

| Permission | Who |
|---|---|
| `accounts.view` | everyone |
| `accounts.edit` (set up, trial end, estate switch, contact's name) | operations, admin |
| `phones.block` | operations, admin |
| `settings.edit` (default trial, master switch) | admin |
| `staff.manage` (staff and Activity) | admin |

Also here: `electricityIsOn(master, estate)`, Nigeria's states, and the reasons.

- **Trial:** `estate_asked`, `set_up_delayed`, `our_mistake`, `agreed_change`. The estate sees these.
- **Block:** `lost_phone`, `number_changed_hands`, `suspicious_use`.

## Staff sign-in

`@simplewebauthn/server` 14.2.1 and `/browser` 14.2.0 are current on npm. Set `supportedAlgorithmIDs` to -8, -7 and -257. The default also offers a post-quantum type that Node still marks experimental.

**Set up**
1. The link is `<STAFF_ORIGIN>/set-up-passkey#<token>`. The part after `#` never reaches a server or log, and a chat preview can't use it up. The page reads it, then clears it from the address bar.
2. `setup/start` checks the token and returns a challenge with `residentKey` and `userVerification` required.
3. `setup/finish` uses up the challenge, verifies, then clears the invite and saves the passkey in one update.
4. The person then signs in, which proves the passkey works.

**Sign in**
1. `start` returns a challenge and no list of passkeys.
2. `finish` deletes the challenge and **commits**, so a failed try uses it too. It finds the staff member by credential id, verifies, updates the counter and adds an 8-hour session. Using the site doesn't extend it.
3. Every failure gives the same `wrong_passkey`.

- Challenges last 5 minutes. Each start deletes expired ones and allows 20 live ones per address. Hash the address with a key made when the process starts, so no new secret is needed.
- Cookie `__Host-vento_staff`: HttpOnly, Secure, SameSite Strict. No bearer tokens and no CORS. Every request except GET must carry `Origin` equal to `STAFF_ORIGIN`.

## Staff server

- `src/staff-main.ts` and `src/staff-app.ts`. Move what both servers share out of `app.ts` into `src/http.ts`: refusals, `readBody`, `readId`, request id, headers, size limit and error handler.
- `loadStaffEnv`: `PLATFORM_DATABASE_URL`, `STAFF_PORT` (8788), `HOST`, `STAFF_ORIGIN` and `TRUSTED_PROXY_COUNT`. `STAFF_ORIGIN` defaults to `http://localhost:5175` outside production. In production it is required and must be https. The passkey's relying-party id is its host name.
- In production each server refuses to start if it is given the other's database address. `assertSafeRole` also checks the role's name.

**Command:** `pnpm staff:invite --name "…"`, in `apps/api/src/staff-invite-cli.ts`. It takes the staff lock, refuses while any active admin has a passkey, cancels other admins' unused invites, adds an admin and prints the link. The Activity entry names the new admin. Delete `estate:create`.

## Endpoints

| Endpoint | Permission | Errors besides 400, 401, 403, 404 |
|---|---|---|
| `POST /auth/setup/start` `{token}`, `/auth/setup/finish` `{token, challengeId, answer}` | none | `link_not_valid`, `wrong_passkey`, `too_many_tries` |
| `POST /auth/start`, `/auth/finish` `{challengeId, answer}` | none | `wrong_passkey`, `too_many_tries` |
| `POST /auth/sign-out`, `GET /me` (id, name, role) | signed in | |
| `GET /estates`, `GET /estates/:id` (name, state, type, trial, electricity) | accounts.view | |
| `POST /estates` `{id, name, state, managementType, contact: {fullName, phone}}` | accounts.edit | `already_set_up` |
| `PATCH /estates/:id/trial` `{endsOn, previousEndsOn, reason}` | accounts.edit | `changed`, `date_passed` |
| `POST /estates/:id/electricity` `{on}` | accounts.edit | |
| `PATCH /estates/:id/contact-name` `{previousName, fullName}` | accounts.edit | `name_differs` |
| `POST /phones/block` `{phone, reason}`, `/phones/unblock` `{phone}` | phones.block | always 204 |
| `GET /settings` | accounts.view | |
| `POST /settings/trial` `{days, startsOn, latestId}` | settings.edit | `changed`, `date_passed` |
| `POST /settings/electricity` `{on}` | settings.edit | |
| `GET /staff` | staff.manage | |
| `POST /staff` `{id, fullName, role}` (returns the link once) | staff.manage | `changed` if the id exists |
| `PATCH /staff/:id` `{version, role}` | staff.manage | `changed`, `not_yourself` |
| `POST /staff/:id/new-link` `{version}` (revokes the passkey too) | staff.manage | `changed`, `not_yourself` |
| `POST /staff/:id/remove` `{version}` | staff.manage | `changed`, `not_yourself` |
| `GET /activity?before=` | staff.manage | |

- The browser makes `id` once each time a form opens, so a repeat is recognised.
- A switch already in the state asked for returns the same answer and writes nothing.
- `name_differs` is the same whether the name is wrong or there is no contact.
- Activity never returns `target_id` for phone entries. The id contains the time the account was made, which would show whether it already existed.

**Estate API**
- `GET /estate` adds `trialEndsOn` for the contact, managers and committee. It is null for everyone else.
- `readAudit` returns `actorId: null` for platform entries.

**New history entries:** `trial.changed` (from, to, reason) and `electricity.changed` (on). `person.renamed` already exists.
**Activity only:** `staff.invited`, `staff.invited_by_command`, `staff.link_renewed`, `staff.passkey_set_up`, `staff.role_changed`, `staff.removed`, `phone.blocked`, `phone.unblocked`, `settings.trial_changed`, `settings.electricity_changed`.

## Website: `apps/internal-admin`

Same tools as the estate admin, dev port 5175. Move the shared parts of `api.ts`, `query-client.ts` and the date words into `ui-web`. Add a Select field for the states.

| Path | Screen |
|---|---|
| `/sign-in`, `/set-up-passkey` | Sign in; Set up passkey |
| `/estates`, `/estates/add`, `/estates/:id` | Estates; Set up estate, ending in a review; Estate |
| `/staff`, `/activity` | Platform staff; Activity (both admin only) |
| `/settings`, `/blocked-numbers` | Settings; Blocked numbers |

- **Review** shows the phone number large, and says it can't be changed yet.
- **Estate** says nothing happens when a trial ends, and residents see no electricity change yet.
- **Wrong phone saved:** block that number, then set up the estate again. The mistaken estate stays in the list, because nothing can archive one yet.
- **Estate admin:** trial end date on Overview, and words for the new entries.

## Tests

**Passkeys without a browser:** `apps/api/test/passkey.ts` is a small software authenticator using `node:crypto`. It makes a P-256 key, builds the `none` attestation by hand and signs answers, with options for the wrong origin, challenge, or no user verification.

**E2E:** a CDP virtual authenticator (`WebAuthn.addVirtualAuthenticator`: ctap2, internal, resident key, user verified, automatic presence).

| Criterion | Test |
|---|---|
| 9 | API: second use, two uses at once, and 24 hours passed (move the expiry as owner). Removed staff refused next request. New link stops the old passkey and sessions. Removal during sign-in. Two admins remove each other |
| 10 | E2E across both sites: first admin, invite operations, set up estate, contact signs in, adds a manager |
| 11 | API: 45 days from a future date. An old trial is unchanged, both settings rows are kept. DB: choice of value on the day before, on and after |
| 12 | API: no reason is refused. The estate's history shows "Platform staff" and the staff id appears nowhere in the answer |
| 13 | Domain: all four combinations. API: every role against both switches |
| 14 | DB: select on `homes`, `occupancies`, `estate_people`, `estate_roles`, `audit_log` and `users` is refused, with and without an estate set |
| 15 | API: session refused at once, no code sent. After unblocking, the old session and old code still fail. Race a block with sign-in. Same answer for a number with no account |
| 16 | API: wrong old name refused, right one works, in both histories. Nobody but the contact can be renamed |
| 17 | API: every staff change gives one Activity entry with the right name. DB: an entry with no staff, or another's id, is refused. An old entry with no actor still shows |
| 18 | API: each server's cookie and token against every route on the other. Every staff route against every role |
| 22 | See below |
| 23 | E2E: all states. Offline keeps typing and sends nothing later |
| 24 | API: repeat every change. Same estate id with another phone is refused. Ids in capitals, including your own. Search both histories for test names and phones |

**Isolation test changes**
- Add `estate_people`, `estate_roles` and `audit_log` to `hiddenFromPlatform`.
- `estates` is now listed in full for platform. Test that it still can't change an estate that isn't chosen.
- New sweep: `vento_app` has no privilege on any `platform_*` table. The `security definer` functions in our schema are exactly these three, each with a fixed `search_path`, and neither PUBLIC nor `vento_app` can run them.
- The last test selects from every table in `schema.ts` as `vento_app`. Put the new tables in `platform-schema.ts` and check them as `vento_platform`.

**Migration test:** apply `0001`-`0004`, add an estate and an old platform entry, apply `0005`, then check the trial dates.

## Build order

1. **backend:** contract types, error codes, domain rules, settings loader, `createEstate` moved to `@vento-estates/db/testing` under the same name, both passkey packages, a bare `apps/internal-admin/package.json`, and the lockfile. Commit, which unblocks frontend.
2. In parallel worktrees. **backend:** migration, queries, `http.ts`, staff server, command, tests. **frontend:** shared parts, then screens against the types.
3. **frontend:** join to the real server, then e2e.
4. **tester**, then **reviewer**, **security** and **ui-designer**; one fix pass.

| Agent | Owns |
|---|---|
| backend | `packages/{domain,db,contracts,config}`, `apps/api`, `.env.example`, `data-model.md`, `roles-and-permissions.md`, decisions. In step 1 only: root `package.json`, lockfile |
| frontend | `packages/ui-web`, `apps/internal-admin`, `apps/estate-admin`, `e2e`, CI, `SCREENS.md`. Root `package.json` after step 1 |

One pull request, with each step as its own commits. Splitting it would leave `main` with no way to set up an estate. The coordinator does `README.md` (it uses `estate:create`), `ARCHITECTURE.md` ("one API" is now two processes), `RUNBOOK.md` and `CHANGELOG.md`.

## Decision records

- **0016, staff sign-in and a separate server.** Hard to reverse: passkeys are tied to the site's host name, so changing it makes every one useless. Choose the production name before inviting anyone.
- **0017, what platform staff can reach, and who acted.** Hard to reverse: the log is append-only, so the meaning of `actor_id` stays.

## Risks

- `vento_owner` can now see one chosen estate's people. Only the migration command uses that login, and no server may hold it.
- A taken-over staff server could still set up estates, block phones and name any staff member. The database proves an entry names real staff, not that they were at the keyboard.
- Trying names on **Correct contact's name** shows whether a guess is right. The spec accepts this.
- A blocked number given as an estate's contact is accepted but can't sign in. Staff aren't told.
- One passkey per person means a lost device always needs another admin.
- Port 5175 and the e2e ports must be free. I didn't check them.
