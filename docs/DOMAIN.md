# Glossary

Use these words in the apps, docs and code. The code name is in brackets where it differs.

## People and places

| Term                                              | Meaning                                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| Estate (`estate`)                                 | The customer account. Owns its data.                                     |
| Home (`home`)                                     | One house, flat or plot that can be billed and visited.                  |
| Home type (`home_type`)                           | A group used for charging, such as "3-bedroom flat".                     |
| Gate (`gate`)                                     | One entry point.                                                         |
| Resident                                          | Anyone with current access to a home: owner, tenant or household member. |
| Occupancy (`occupancy`)                           | A person's link to a home, with start and end dates.                     |
| Estate manager                                    | Runs the estate day to day.                                              |
| Estate staff                                      | Works for the manager with limited, chosen permissions.                  |
| Committee member                                  | Represents the association and oversees money.                           |
| Estate owner contact (`principal`)                | The named person who can speak for the estate and replace its manager.   |
| Management company (`management_company`)         | A firm that runs one or more estates.                                    |
| Management appointment (`management_appointment`) | The dated link that gives a company access to an estate.                 |
| Company person (`company_member`)                 | Someone a company added. Opens only the estates chosen for them.         |
| Company admin                                     | A company person who adds and removes the others, and chooses estates.   |
| Company code                                      | Eight characters an owner contact types to find a company.               |
| Platform staff                                    | Our own team.                                                            |

## Gate

| Term                      | Meaning                                                                   |
| ------------------------- | ------------------------------------------------------------------------- |
| Pass (`pass`)             | Permission for a visitor to enter: one visit, a time window or repeating. |
| Short code                | The six digits a visitor can read out.                                    |
| Signed QR code            | A QR code the guard app can verify without internet.                      |
| Pass link                 | The web address that opens the visitor pass page.                         |
| Walk-in                   | A visitor who arrives without a pass.                                     |
| Gate event (`gate_event`) | A record of an entry, exit or refusal. Never edited.                      |
| Last synced               | When this guard phone last received the latest passes.                    |
| Offline limit             | How long an offline phone may treat its copy as current.                  |
| Checked offline           | A valid result based on the copy held on the phone.                       |

## Money

| Term                                     | Meaning                                                                                             |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Service charge                           | The regular charge for running the estate.                                                          |
| Levy                                     | A one-off charge for a stated purpose.                                                              |
| Billing account (`billing_account`)      | One party's account for one home. A new tenant gets a new one.                                      |
| Fund (`fund`)                            | A separate pot for debt and credit: service charge or electricity. Levies belong to service charge. |
| Invoice                                  | A bill that has been issued. Corrected only by a credit note or an extra charge.                    |
| Estate balance                           | Credit a resident has prepaid. The estate holds the money.                                          |
| Ledger (`journal_entry`, `journal_line`) | The permanent record behind every balance.                                                          |
| Reversing entry                          | A new entry that cancels a wrong one.                                                               |
| Collection charge                        | Our percentage charge on an online payment, up to a cap.                                            |
| Provider fee                             | What Paystack charges for the payment.                                                              |
| Settlement                               | Paystack paying money into the estate's bank account.                                               |
| Reconciliation                           | Checking our records against settlements or tokens.                                                 |
| Open accounts                            | The setting that lets residents see estate spending.                                                |

## Electricity

| Term                        | Meaning                                                           |
| --------------------------- | ----------------------------------------------------------------- |
| Direct                      | The resident buys tokens for their own electricity company meter. |
| Central prepaid             | The estate supplies power and residents pay first.                |
| Central month-end           | The estate supplies power and residents pay after use.            |
| Off                         | Electricity is hidden and refused by the server.                  |
| Paused                      | New purchases stop. Past tokens and receipts stay visible.        |
| Token                       | The number a resident types into a prepaid meter.                 |
| Purchase (`token_purchase`) | One payment for one token.                                        |
| Automatic                   | A connected provider issues the token.                            |
| Assisted                    | Staff generate the token in their own system and enter it.        |
| Estimated reading           | A reading worked out without seeing the meter. Always labelled.   |
| Losses                      | Power supplied but not recorded by home meters or common areas.   |
| Common-area use             | Power for streetlights, pumps, the gatehouse and similar.         |

## Words we avoid

| Don't say                              | Say                                    |
| -------------------------------------- | -------------------------------------- |
| Wallet, funds with Vento Living        | Estate balance, held by your estate    |
| Tenant, for a customer account in code | Estate                                 |
| Panic button, SOS, emergency services  | Emergency alert to guards and managers |
| Defaulter                              | Home with an unpaid bill               |
