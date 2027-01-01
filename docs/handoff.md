# Handoff

Updated at the end of each session. Last updated 1 January 2027.

## Finished

- **Stage 1a:** sign-in, estates, roles, isolation and the audit log.
- **Stage 1b, part 1:** homes, owners, tenants and households, moving out, roles, history, and the estate admin site.
- **Stage 1b, part 2:** our internal admin. Staff passkeys and invites, setting up an estate, trial dates, electricity switches, blocked numbers, correcting an owner contact's name, and a record of which member of staff did what. Platform staff can't read homes, people, roles or estate history.

- **Name and brand:** the product is now Vento Living, with the shared Vento look and dark mode on both admin sites. See [brand](brand.md) and [decision 0018](decisions/0018-name-and-brand.md).

## Next

**Stage 1b, part 3: management companies.** The [1b spec](specs/1b-people-and-admins.md) covers it, criteria 19-24. It still needs a plan. This is high-risk work, so follow those steps in `CLAUDE.md`.

Know before you start:

- Only the staff server may create a company. It has its own process and database role, described in decisions [0016](decisions/0016-staff-sign-in-and-server.md) and [0017](decisions/0017-what-staff-can-reach.md). It reaches estate data only through narrow database functions.
- Company people are a new way into an estate, so `withEstate` and the `own_links` rules must learn about them. Second checks keep finding bypasses in this kind of change. In part 2 it was invite links that outlived the admin who made them. Ask what each person could leave behind when their access ends.
- `0001` to `0005` are applied. Never edit them.

`draft/stage-1b` is an old local draft. Nobody reviewed it. Don't merge it.

## Waiting for the owner

- **Rescue command:** `--lost-passkeys` lets whoever holds the platform database password replace every admin's passkey, if the only admin loses their device. It is logged.
- **Staff sign-in and what staff can reach:** decisions 0016 and 0017.
- **The internal admin's web address,** before anyone is invited in production. Passkeys are tied to it.
- **Two small ideas from the design check, not built:** warn when an estate with the same name and state exists, and show the estate site's address after set-up.
- **A planned trial length can't be cancelled,** only replaced by another one for the same date.
- One owner and one main tenant per home: [decision 0015](decisions/0015-one-owner-one-tenant.md).
- On GitHub: turn on secret scanning and push protection, and a rule that `main` needs a pull request and a passing check.

- **The name:** check "Vento Living" in both app stores, as a web address and as a trademark in Nigeria, before launch.

## Needed before a pilot

- An SMS provider, a host, backups and the other steps in the [runbook](RUNBOOK.md).
- At least two admins with passkeys.
- Alerts on unusual sign-in activity. [Decision 0014](decisions/0014-sign-in-and-sessions.md) explains the risk that remains. Our staff can now block a number.

## Small things left as they are

- Blocking then unblocking a number nobody uses creates an account with no estate. That person could then sign in to an empty list.
- Repeating an estate set-up after the estate renamed itself says it was set up with other details. Nothing is saved wrongly.

## Not tested

- Real phones, screen readers, and a real fingerprint, face or security key prompt. Passkeys were tested with software ones in Chromium.
- The signed-in internal admin in Firefox and Safari. The estate admin's browser tests passed once in Firefox and in Safari's engine (WebKit) on 1 January 2027. CI runs them in Chromium only.
- 1,000 homes on screen, a real SMS provider, a production proxy, and access ending at a real midnight (tested with set times instead).
