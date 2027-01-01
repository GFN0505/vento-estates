# Vento Living: working rules

Read this before changing anything. Full detail is in `docs/`.

## How we work

- Build one stage at a time, in the order in `docs/delivery-plan.md`. A stage must be usable, tested and documented before the next starts.
- Do not add features outside `docs/PRODUCT.md` without asking the owner.
- Do not treat anything in `docs/open-questions.md` as settled.
- **This repository is public.** Never commit customer names, pilot details, personal data, provider contracts or anything secret.

Match the steps to the risk. Agents are in `.claude/agents/`, recipes in `.claude/skills/`. Add a new one only when a stage needs it.

| Work | Steps |
|---|---|
| **Small:** wording, styling, simple fixes | Build, test, pull request |
| **Normal:** a new screen or list | One short spec-and-plan, build, **tester**, **reviewer**, and **ui-designer** for new screens |
| **High risk:** money, sign-in, permissions, gate, personal data, tables | **product-manager** spec, **architect** plan, owner approval, build, **tester**, **reviewer**, **security**, fix in one pass |

- The main session coordinates, checks each agent's work and is the only one that talks to the owner.
- Brief agents briefly: point to files, don't repeat them. Run builders at the same time only when they touch different files. One at a time for migrations.
- Use one session for each stage or large piece. End it with a handoff in `docs/handoff.md` and the exact first message for the next session.
- Work on branches in small pull requests. Never push to `main`. CI must pass. Merge when the owner says so.
- Docs are part of done. See `docs/README.md`.

## Names

- This product is "Vento Living" everywhere. Never write "Vento" alone: it appears only inside the logo. The other product is "Vento Real Estate".
- The name lives in one config value and is never typed into a screen. The look and the name rules are in `docs/brand.md`.
- Use the words in `docs/DOMAIN.md`. Say "Estate balance", never "Wallet".

## Rules that cannot be broken

1. **Isolation.** The server takes the estate from verified access, never from unchecked input. Every estate table has `estate_id`, row-level security, and a test proving another estate can't read or write it.
2. **Permissions.** The server checks every action. A hidden button is not a check.
3. **Money.** Whole kobo in integers, with the currency beside it. Never floating point. Unit prices and readings use exact decimals and are rounded to kobo once, at the line total.
4. **Ledger.** Append-only. Correct with a reversing entry. Never store an editable balance.
5. **Webhooks.** Verify the signature, confirm with the provider, and make repeats harmless.
6. **Audit.** Sensitive actions write to the audit log in the same transaction. Use reference numbers in it, never names, phone numbers or tokens.
7. **Time.** Store UTC. Show Africa/Lagos.
8. **Visitor data.** Collect the minimum and delete it on schedule.
9. **No ads**, and no sale of resident or visitor data.
10. **Secrets** never enter the repository, logs or error reports.

## Easy mistakes to avoid

- **Gate:** never show an unverified pass as valid. Never show debt to a guard or let it affect entry.
- **Separate debts:** service charge and electricity are separate funds. Never net one against the other.
- **Retries:** every money or token action has an idempotency key. If a provider's answer is unclear, check its status before trying again.
- **Second person:** the confirmer must differ from the recorder. Enforce it in the database as well as the API.
- **Electricity off:** the API refuses electricity requests too. Hiding the menu is not enough.
- **Mock provider:** it must not be included in a production build, and startup must fail if it is configured there.
- **Settings:** trial length, fees, percentage and cap have effective dates and estate overrides. Never hardcode them.
- **Emergency alert:** never say or imply that it contacts the police or emergency services.
- **Push messages:** no names, amounts or tokens in the message body.

## Writing for users

Plain English and short sentences. Money as ₦25,000. Every screen needs loading, empty, error and offline states.

## Before calling work done

- Tests pass, including isolation and permission tests for every new table and action.
- Money, token and offline changes include tests for repeats, races and lost connections.
- Docs match the code. A change to an agreed decision needs a new decision record.
- State plainly what was not tested.

## Commands

- `pnpm db:up` starts PostgreSQL. `pnpm db:migrate` applies new migrations.
- `pnpm check` runs lint, types and tests. `pnpm format` fixes formatting.
- `pnpm dev:api` runs the API. `pnpm dev:staff-api` runs the staff server.

## Code map

- `packages/domain`: rules with no database or network code.
- `packages/db`: migrations, and every query. Estate data is reached only through `withEstate`.
- `packages/contracts`: what the API accepts.
- `apps/api`: routes, sign-in and permission checks. The staff server (`staff-main.ts`) is a separate process with its own database role.

Migrations are plain SQL and are never edited once applied. A new estate table needs forced row-level security, a policy, narrow grants, a matching entry in `schema.ts`, and a row created by the isolation tests. Those tests find new tables by themselves and fail if any of this is missing.
