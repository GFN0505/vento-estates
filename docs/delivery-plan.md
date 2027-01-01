# Delivery plan

Approved by the owner on 1 January 2027. Every stage must also pass its tests, have up-to-date docs and be demonstrated to the owner.

| Stage                     | What we build                                                | Done when                                                                                                             |
| ------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| **0. Documents**          | These documents                                              | Written and published. The owner asked for building to start straight after.                                          |
| **1a. Base**              | Repository, sign-in, estates, isolation, audit log           | Tests prove one estate can't read or change another's data, and audit entries can't be edited.                        |
| **1b. People and admins** | Homes, households, roles, both admins, switches, trial dates | We can set up an estate, move someone out, and replace its manager without losing history.                            |
| **2a. Online gate**       | Passes, visitor page, guard app, walk-ins, arrival notices   | A visitor goes from shared link to recorded exit on real phones.                                                      |
| **2b. Offline gate**      | Signed QR, sync, conflicts, safe fallbacks, data deletion    | A guard phone works for a full shift without internet, loses no entries, and never shows an unverified pass as valid. |
| **2c. Gate pilot**        | Security review, support access, replacing the owner contact, then the pilot estate | The estate runs on it for two weeks with no lost entries and no serious faults open.                                  |
| **3a. Billing**           | Charges, invoices, ledger, cash and transfers, statements    | Every balance can be rebuilt from the ledger, and no one can confirm their own entry.                                 |
| **3b. Online payments**   | Paystack, our charge, receipts, refunds, reconciliation      | Repeated webhooks never double-count, a security review passes, and a week of live payments matches settlements.      |
| **3c. Estate balance**    | Top-ups, separate credits                                    | Legal clearance is in writing and the two credits can't mix without the resident's agreement.                         |
| **4. Estate accounts**    | Expenses, approvals, open accounts, redaction, reports       | All four visibility levels work, and no household's debt or bank details are exposed.                                 |
| **5a. Month-end power**   | Modes, pricing, readings, bills, disputes                    | Legal clearance is in writing, and one full month is billed and compared with actual costs.                           |
| **5b. Prepaid power**     | Assisted tokens, mock provider                               | No test can produce a double charge or two tokens, and the mock can't run in production.                              |
| **5c. Real provider**     | One provider; Direct only if its payment route is agreed     | A test token works on a real meter, and payments match tokens daily.                                                  |
| **6a. Daily life**        | Faults, notices, emergency alert                             | Alerts reach guards on real phones, with clear failure messages and no mention of police.                             |
| **6b. Subscriptions**     | Monthly fees, reminders, grace period, export                | A lapsed estate pauses correctly while its gate and alert keep working.                                               |
| **7. Launch**             | Final security review, load and device tests, name checks, store release | No serious issues remain, a backup restore has been tested, and both stores have approved the apps.                   |

If legal clearance for 3c or 5a is delayed, stages 4 and 6 can go ahead without it.
