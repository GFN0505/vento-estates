# Handoff

Updated at the end of each session. Last updated 1 January 2027.

## Finished

- **Stage 1a:** sign-in, estates, roles, isolation and the audit log.
- **Stage 1b, part 1:** homes, owners, tenants and households, moving out, roles, history, and the estate admin site.

## Next

**Stage 1b, part 2: our internal admin.** Staff sign-in with passkeys, staff invites, setting up an estate, trial dates, and the electricity switches. The [1b spec](specs/1b-people-and-admins.md) covers it. It still needs a plan. This is high-risk work, so follow those steps in `CLAUDE.md`.

Include these, found while building part 1:

- Platform staff can still read people, roles and history in the database. Part 2 must take that away.
- Only the owner contact can correct most names, and nobody can correct the contact's. Our staff need a way to do it.
- Staff need to block a phone number, which ends its sessions.
- Platform entries in the history don't say which member of staff acted.

Then **part 3: management companies**.

`draft/stage-1b` is an old local draft. Nobody reviewed it. Don't merge it.

## Waiting for the owner

- Should the committee see residents' phone numbers? Hidden for now. See [open questions](open-questions.md).
- One owner and one main tenant per home: [decision 0015](decisions/0015-one-owner-one-tenant.md).
- On GitHub: turn on secret scanning and push protection, and a rule that `main` needs a pull request and a passing check.

## Needed before a pilot

- An SMS provider, a host, backups and the other steps in the [runbook](RUNBOOK.md).
- Alerts on unusual sign-in activity. [Decision 0014](decisions/0014-sign-in-and-sessions.md) explains the risk that remains.

## Not tested

Safari, real phones, screen readers, 1,000 homes on screen, a real SMS provider, a production proxy, and access ending at a real midnight (tested with set times instead).
