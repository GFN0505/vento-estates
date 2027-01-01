# Data model

This describes the target model. Tables are created in the stage that needs them, and the migrations are the final word on columns.

## Conventions

- Ids are UUIDv7. Guard phones create ids for their own events, so uploads can repeat safely.
- Every estate table has `estate_id` and row-level security. Links between estate tables use `(estate_id, id)`, so a row can't point into another estate.
- Money is a whole number of kobo in `bigint`, with a `currency` column.
- Unit prices and meter readings are exact decimals (`numeric`). Totals are rounded half up to kobo once per line.
- Times are `timestamptz` in UTC. Billing periods are dates in Africa/Lagos.
- Dated records have `starts_at` and `ends_at`. The database prevents overlaps where only one may be current.

## Tables shared across estates

These have no `estate_id` and are reached only through narrow server functions.

| Table                                     | Holds                                                         |
| ----------------------------------------- | ------------------------------------------------------------- |
| `users`                                   | Sign-in identity: phone, status, sign-in round.               |
| `sessions`, `login_codes`                 | Sign-in sessions and one-time codes, stored as hashes.        |
| `management_companies`, `company_members` | Companies with their codes, and their people with dates.      |
| `platform_staff`                          | Our staff: name, role, and one live link or passkey.          |
| `platform_sessions`, `platform_challenges` | Staff sign-in sessions, and unused passkey challenges.        |
| `platform_activity`                       | Permanent record of what each member of staff did.            |
| `support_grants`                          | Time-limited support access.                                  |
| `platform_settings`                       | Default trial length and the electricity master switch.       |
| `plans`                                   | Fees, percentage and cap, with effective dates.               |

### Our staff, settings and blocked numbers

- **`platform_*` tables** are for the staff server's database role. The estate API's role has no grant on any of them, and a test checks that.
- **A removed member of staff** never changes again, and removal clears their link and passkey. Nobody can change their own access. A trigger enforces both. Triggers also end someone's sessions when their passkey goes, and cancel unused links made by someone who loses their passkey or is no longer an admin.
- **Settings are never edited.** Each change is a new row with a start date. The value in force is the row with the latest start date that has come, and the newest if two share it. Use `platform_setting()`. No electricity row means off.
- **Trials** keep the dates they were given, so a new default never moves them. `trial_ends_on` is the last day: 30 days from 1 January ends on 30 January.
- **Sign-in round.** Blocking a number raises `users.sign_in_round`. Codes and sessions store the round they started in and work only while it matches.
- **Platform staff's database role** can list estates and management companies, and change two things on the one it has chosen: the trial's end and the electricity switch. It can't read `users`, `estate_people`, `estate_roles`, `homes`, `occupancies`, `audit_log`, `company_members`, `management_appointments` or `company_estate_access`. Four `security definer` functions do the rest (decisions 0017 and 0019). Adding a fifth needs a decision, and a test fails until it is listed.

## Estate structure and people

| Table                                | Holds                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| `estates`                            | Name, state, type of management, trial dates, electricity switch.                           |
| `estate_people`                      | The estate's own record of a person, linked to the `user` with that phone number.           |
| `home_types`, `homes`, `gates`       | Structure of the estate.                                                                    |
| `occupancies`                        | Person, home, kind (owner, tenant, household), living there or not, dates.                  |
| `estate_roles`                       | Person, role, permission sets, dates.                                                       |
| `management_appointments`            | Company, dates. One current per estate.                                                     |
| `company_estate_access`              | Which company people may open this estate, as manager, with dates.                          |
| `estate_settings`, `estate_features` | Choices by the estate, and what we allow it.                                                |
| `subscriptions`, `fee_overrides`     | Trial, status and special terms.                                                            |
| `audit_log`                          | Permanent record of sensitive actions.                                                      |

`estate_people` is separate from `users` so an estate sees only the details given to it, and never learns that a person belongs to another estate.

### Homes and occupancies

- **Homes** have a name that is unique among the estate's homes in use, ignoring capitals. Homes are archived, never deleted. `version` goes up with every change to the home or its people, so a change based on an old view is refused.
- **One owner and one main tenant** per home at a time. Date ranges in the database enforce it (decision 0015). Household members are under one of them, who must live there.
- **Two end dates.** `own_ends_at` is what the manager chose for that person. `ends_at` is when access really stops, and only a trigger sets it. For household it is the earlier of their own date and their main person's. Always check `ends_at`, through `is_current()`. Never use `own_ends_at` to decide access.
- A last day is stored as the next midnight in Lagos. Access stops then by itself, with no job.
- An ended occupancy never changes. Changing whether an owner lives there ends one and starts another at the same instant.
- Every change locks the home first, so two changes to one home happen one after the other. Later code that changes occupancies must do the same.

### Residents and their household

- **A resident's powers come only from their current link to that home.** `withHome` reads it and passes a `HomeAccess`, which has no roles. Changes lock the home, then read the link again in a new statement.
- **`typed_name`** is the name a resident typed. Only people a resident added have one, and it never changes. Residents see it in place of `estate_people.full_name`, which would say that the estate knew the number. Never give a resident the estate's name for someone with a `typed_name`.
- **Adding runs the same statements** for every number that can be added. Don't branch on whether the number was known. A test compares the statements.
- **`answers_gate`** is "Can answer gate requests". It starts off, and only the main person changes it. An owner living there and a tenant can always answer, though theirs is false.
- **Tries are counted** in `sign_in_tries`, under a keyed hash of the user. A refusal after that is returned and not thrown, or the count would be undone. Changes to the switch are counted there too, under a different hash.
- **The limit of 10** people added by residents is in the trigger in `0009` and in `householdLimits`. Change both, the trigger with a new migration. The API's messages take their numbers from `householdLimits`.
- **Locks for a household change:** the person's own turn (`takeTurn`, a lock for each user and not `take_person`), then the home, then the number (`lockNumber`). So one resident has one request in the home's queue. All of them share `lockBudget`.

### Homes to check

- **Who stands behind each person** is on their `occupancies` row: `added_by` and `added_at`, then `checked_by` and `checked_at` for the latest check. History keeps every check. Empty means we don't know, and the home is listed.
- **Triggers fill in all four.** The API may change `checked_at` only to ask for a check, and the time it sends doesn't count. `readAccess` sets `app.person_id` to the verified person. Every scope clears it.
- **Someone a resident added** (they have a `typed_name`) takes `added_by` and `added_at` from the main person's latest check, or else from who added them. So `added_by` isn't who added them, and can even be themselves. `checked_by` stays empty until a real check.
- **A link that replaces one in the same transaction** keeps all four, as when an owner starts or stops living there.
- **The list is worked out** in `home-checks.ts` from the dated roles and company access, and never saved. Rows that touch are joined. Any gap is a stop.
- **Trigger names matter.** PostgreSQL runs triggers for one event in name order. `occupancies_stand_behind` must come after `occupancies_rules`. `estate_roles_before_end` and `company_estate_access_before_end` must come before the triggers that set the time. A test checks this.
- **The person's lock,** `take_person`, comes after the homes, in id order. Ending a role or company access takes it before the time is set, and waits half a second at most. A check compares `seen` once before it takes any person's lock, so a check that will be refused never holds one, and again after it.
- **A check's locks have one limit together,** about 0.7 seconds (`lockBudget`), as well as half a second for each. Otherwise 50 homes that come free one after another would add up. Use `shareLockBudget` for anything else that waits several times.
- **`seen`** covers the home's version, its current people, the facts and times behind their reasons, who stands behind them, and the names shown.
- **Names are read by themselves,** in a second query. Joining them to the list made PostgreSQL look up each person in turn, which took five seconds for 1,000 homes.

### Management companies

- **Access is worked out, never saved as a role.** A company person is a manager while their `company_members` row, their `company_estate_access` row and its `management_appointments` row are all current. Use `companyAccessNow` in `access.ts`.
- **Access belongs to one appointment and one membership.** Triggers stop any of the three from being reopened, and set the times from the clock.
- **The company scope.** `app.company_id` and `app.member_id` show a company itself, its people, its current appointments and its access rows. When `app.estate_id` is set too, it sees that estate's name, its own links there, and the one person in `app.chosen_user_id`. Restrictive policies hide homes, roles, history and everyone else. Only `withCompany` sets this scope. **A new estate table needs the same `not_for_companies` policy**, and a test fails without it.
- **Policies read other tables through a function,** such as `my_estate_ids()` in `0007`. A policy that reads another table directly makes PostgreSQL plan that table's policies again for every query, which made each request four times slower. The functions run as the caller and are called once in a query. A test fails if a policy reads a table directly.
- **Policies must not loop.** PostgreSQL can't check this through a function, so a query would never end. A policy may read only tables further along this line: `estates` and `management_companies`, then `management_appointments` and `company_members`, then `company_estate_access`, then `estate_people`.
- **Locks, in this order:** company, estate (several in id order), a resident's own turn, homes, a phone number, then other rows. `withEstate` shares the estate's lock, and changing the company takes it alone. Use `share_estate`, `take_estate` and `take_company`, which give up after a few seconds with `busy`. Each wait for a row is half a second at most, because the estate's lock is held meanwhile (`limitRowWaits`). That isn't a limit for the whole request. Only checks of homes and residents' household changes have one (`shareLockBudget`). A manager's other changes don't, so several waits can add up. A statement that takes over 15 seconds is stopped with `busy` too, and logged without its values. Check the person before taking a lock that others wait for, and again after it. Read anything that depends on the lock in a later statement, or it shows how things were before the wait.
- **A phone number has a lock too,** `lockNumber`, for one number at a time across all estates and companies. Take it before anything that adds or changes a number, known or not, or the wait tells people which it was. `userIdForPhone` and our staff's changes do. Whoever holds it must not then wait for a company, an estate or a home. A new path that takes a number needs a line in `number-locks.test.ts`.
- **Lists of a whole estate** start from the short table, such as `company_estate_access`, not from everyone in `estate_people`. Checking each person in turn took two seconds in an estate of 5,000.
- **Role times** come from the clock when the row is saved, so they compare correctly with an appointment's.
- **No role column** on access, because company people act as manager only until staff sets exist.
- **History:** a company's entry has `actor_kind` `company` and the admin's `company_members` id. The estate is shown the company's name.

## Gate

| Table                           | Holds                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `passes`                        | Home, creator, type, times, repeat rule, intended gate, short code, status.                                                          |
| `pass_links`                    | Hash of the random link address.                                                                                                     |
| `visitor_details`               | Name or label and, if the estate asks, vehicle plate. Kept apart so it can be deleted alone.                                         |
| `gate_events`                   | Entry, exit or refusal: gate, device, guard, time on phone, time received, result, last synced, device sequence number. Insert-only. |
| `walk_in_requests`              | Home, answer, who answered, how.                                                                                                     |
| `guard_devices`, `guard_shifts` | Enrolled phones and who used them.                                                                                                   |
| `signing_keys`                  | Public keys and references to private keys, never the private key itself.                                                            |
| `gate_conflicts`                | Double use, use after cancellation, missing sequence numbers.                                                                        |

Short codes are unique among an estate's active passes. Gate events point to passes, and never hold a visitor's name.

## Money

| Table                                                  | Holds                                                                        |
| ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `billing_accounts`                                     | Home, responsible party, dates.                                              |
| `charges`, `charge_targets`                            | What to bill, to which homes or home types, and who pays: owner or occupier. |
| `invoices`, `invoice_lines`, `credit_notes`            | Issued documents. Fixed once issued.                                         |
| `payment_integrations`                                 | The estate's Paystack account, with a reference to its encrypted key.        |
| `payments`                                             | Amount, collection charge, provider fee, reference, state.                   |
| `payment_allocations`                                  | Which invoice a payment covers. Insert-only.                                 |
| `manual_payments`                                      | Cash and transfers, with recorder and confirmer.                             |
| `refunds`                                              | Request, approval, outcome.                                                  |
| `webhook_receipts`                                     | Raw notice and a unique key, so repeats do nothing.                          |
| `settlements`, `reconciliation_items`                  | Daily matching and differences.                                              |
| `journal_accounts`, `journal_entries`, `journal_lines` | The ledger.                                                                  |
| `receipts`                                             | Numbered per estate.                                                         |

### Ledger rules

- Each entry has two or more lines that add up to zero in one currency. The database checks this on commit.
- The application's database role can insert ledger rows, and can't update or delete them.
- A correction is a new entry with `reverses_entry_id`. An entry can be reversed once.
- Each entry has a unique source, such as "payment X succeeded", so it can't be posted twice.
- Balances are worked out from lines. A cached figure may exist for speed and can always be rebuilt.
- Service charge and electricity use separate receivable and credit accounts for each billing account.

Example: a resident owes ₦25,000 and pays ₦30,000 online. The estate bears the fees: ₦300 to us (1% shown only as an example) and ₦550 to Paystack (1.5% plus ₦100).

| Account                               |       Debit |      Credit |
| ------------------------------------- | ----------: | ----------: |
| Paystack settlement due to the estate |     ₦29,150 |             |
| Collection charge expense             |        ₦300 |             |
| Provider fee expense                  |        ₦550 |             |
| Resident's service charge owed        |             |     ₦25,000 |
| Resident's service charge credit      |             |      ₦5,000 |
| **Total**                             | **₦30,000** | **₦30,000** |

The ₦5,000 appears as Estate balance. When Paystack settles, a second entry moves ₦29,150 to the estate's bank account.

## Estate accounts

| Table                             | Holds                                                    |
| --------------------------------- | -------------------------------------------------------- |
| `expense_categories`, `suppliers` | Lists for each estate.                                   |
| `expenses`, `expense_approvals`   | Amount, dates, recorder, approver.                       |
| `expense_files`                   | Original receipt, and a redacted copy residents may see. |
| `open_account_levels`             | Level, who changed it, when.                             |

## Electricity

| Table                                       | Holds                                                              |
| ------------------------------------------- | ------------------------------------------------------------------ |
| `electricity_settings`                      | Allowed modes, default mode, fulfilment method, paused or not.     |
| `home_electricity_modes`                    | Mode for each home with dates. No overlaps.                        |
| `meters`, `meter_assignments`               | Meters, and which home they serve when.                            |
| `meter_readings`                            | Value, source, estimated or actual, photo. Corrected by a new row. |
| `power_costs`                               | Grid and diesel cost and units for a period.                       |
| `price_plans`                               | Price, working, notice date, start date. Fixed once announced.     |
| `electricity_bill_runs`, `reading_disputes` | Draft, review and issue; disputes and outcomes.                    |
| `token_purchases`                           | Payment, meter, amount, units, price plan, state.                  |
| `token_attempts`                            | Each request to a provider and its answer.                         |
| `tokens`                                    | One per purchase, enforced by the database.                        |

### Price working (illustration)

| Step                                           |            Figure |
| ---------------------------------------------- | ----------------: |
| Grid: 10,000 units                             |        ₦2,100,000 |
| Generator: 4,000 units                         |        ₦1,800,000 |
| Total supplied                                 |      14,000 units |
| Less losses at 8%                              |       1,120 units |
| Less common-area use                           |         880 units |
| Units residents are billed for                 |      12,000 units |
| Price before payment fees: ₦3,900,000 ÷ 12,000 | **₦325 per unit** |

If common-area power is already paid for through the service charge, its cost is taken out first so residents don't pay twice.

## Daily life

`faults`, `fault_updates`, `fault_photos`, `notices`, `notice_audiences`, `emergency_alerts`, `alert_responses`, `notifications`, `push_devices`.

## How long we keep data

Starting points for a lawyer to confirm. None is legal advice.

| Data                                | Proposed period                                                                          |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| Visitor names and plates            | 90 days after the visit; the estate may choose 30 to 180                                 |
| Gate events without visitor names   | 2 years                                                                                  |
| Login codes                         | 1 day                                                                                    |
| Money records and audit log         | At least 6 years                                                                         |
| Photos of meters and faults         | 2 years                                                                                  |
| A former resident's contact details | 1 year after their account is settled, then removed from everything except money records |

When someone deletes their app account, we remove their sign-in and app data. The estate keeps the money records it must keep.
