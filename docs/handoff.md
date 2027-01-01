# Handoff

Updated at the end of each session. Last updated 1 January 2027.

## Finished

- **Stage 1a:** sign-in, estates, roles, isolation and the audit log.
- **Stage 1b, part 1:** homes, owners, tenants and households, moving out, roles, history, and the estate admin site.
- **Stage 1b, part 2:** our internal admin. Staff passkeys and invites, setting up an estate, trial dates, electricity switches, blocked numbers, correcting an owner contact's name, and a record of which member of staff did what. Platform staff can't read homes, people, roles or estate history.
- **Stage 1b, part 3:** management companies. Our staff add a company with its first admin. An estate's contact appoints, replaces or ends it with a code, then reviews who still has access. The company's admins add people and choose who opens each estate. See [decision 0019](decisions/0019-how-a-company-reaches-an-estate.md).
- **Name and brand:** the product is now Vento Living, with the shared Vento look and dark mode on both admin sites. See [brand](brand.md) and [decision 0018](decisions/0018-name-and-brand.md).

Stage 1b is complete.

## Next

**Stage 2a.** See the [delivery plan](delivery-plan.md). It needs a spec first, and the high-risk steps in `CLAUDE.md`.

Know before you start:

- A current home opens the estate. Today that is an empty page. From 2a it lets someone do things, such as create visitor passes. A former manager or a company colleague may have given themselves a home under another number. Former committee, staff and guards with a home also keep opening it, and the access review doesn't list them. Read the risks in decision 0019, and decide what the contact or new manager should be shown.
- Every estate request now shares a lock on its estate, and waits up to four seconds while the company is being changed. Keep requests short.
- A new estate table must be hidden from a company's own view as well. The isolation tests fail until it is. See [data model](data-model.md).
- `0001` to `0006` are applied. Never edit them. `0007` came after, and makes requests quick again.

`draft/stage-1b` is an old local draft. Nobody reviewed it. Don't merge it.

## Waiting for the owner

- **Rescue command:** `--lost-passkeys` lets whoever holds the platform database password replace every admin's passkey, if the only admin loses their device. It is logged.
- **Staff sign-in and what staff can reach:** decisions 0016 and 0017.
- **The internal admin's web address,** before anyone is invited in production. Passkeys are tied to it.
- **How a company reaches an estate:** decision 0019. It includes three choices made for you: the contact can end a company without naming a new one, our staff can't add an admin to an existing company, and a company's people act only as managers for now.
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
- Two companies can have the same name. The contact is told to get the code from the company itself. Our Add company screen doesn't warn about it.
- A company's own changes, such as adding a person, are kept on its records. No screen shows them yet.
- Lists of a company's estates and people have no search box.

## Not tested

- Real phones, screen readers, and a real fingerprint, face or security key prompt. Passkeys were tested with software ones in Chromium.
- The signed-in internal admin in Firefox and Safari. The estate admin's browser tests passed once in Firefox and in Safari's engine (WebKit) on 1 January 2027. CI runs them in Chromium only.
- A replacement under real load with several servers. The waiting rules were tested on one server with many requests at once.
- 1,000 homes on screen, a real SMS provider, a production proxy, and access ending at a real midnight (tested with set times instead).
