# Decision records

Each record explains one choice and why we made it. To change a decision, add a new record that replaces the old one.

| No.                                             | Decision                                                          | Status                                               |
| ----------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------- |
| [0001](0001-estate-owns-paystack-account.md)    | Each estate has its own Paystack account                          | Accepted, subject to Paystack's written confirmation |
| [0002](0002-isolation-by-row-level-security.md) | Estates share a database and are kept apart by row-level security | Accepted                                             |
| [0003](0003-append-only-ledger.md)              | Money is recorded in an append-only, double-entry ledger          | Accepted                                             |
| [0004](0004-signed-qr-for-offline-gates.md)     | Passes carry a signed QR code for offline checks                  | Accepted                                             |
| [0005](0005-debt-never-affects-the-gate.md)     | Debt never affects the gate                                       | Accepted                                             |
| [0006](0006-host-in-nigeria.md)                 | Host data in Nigeria from the start                               | Accepted. Provider not chosen                        |
| [0007](0007-electricity-order.md)               | Launch without electricity, then add modes in order               | Accepted                                             |
| [0008](0008-estate-balance-behind-a-switch.md)  | Estate balance top-ups start switched off                         | Accepted                                             |
| [0009](0009-jobs-in-postgresql.md)              | Background jobs live in PostgreSQL                                | Accepted                                             |
| [0010](0010-technology-stack.md)                | Technology stack                                                  | Accepted                                             |
| [0011](0011-unpaid-subscriptions.md)            | What happens when an estate stops paying us                       | Accepted                                             |
| [0012](0012-visitor-data-kept-apart.md)         | Visitor details are stored apart from gate records                | Accepted                                             |
| [0013](0013-account-per-occupier.md)            | Each resident gets their own billing account                      | Proposed. Owner to confirm                           |
| [0014](0014-sign-in-and-sessions.md)            | Phone codes and server-held sessions                              | Proposed. Owner to confirm                           |
| [0015](0015-one-owner-one-tenant.md)            | One owner and one main tenant per home                            | Proposed. Owner to confirm                           |
| [0016](0016-staff-sign-in-and-server.md)        | Staff sign in with passkeys, on their own server                  | Proposed. Owner to confirm                           |
| [0017](0017-what-staff-can-reach.md)            | What platform staff can reach, and who acted                      | Proposed. Owner to confirm. Updated by 0019          |
| [0018](0018-name-and-brand.md)                  | The name is Vento Living                                          | Accepted                                             |
| [0019](0019-how-a-company-reaches-an-estate.md) | How a management company reaches an estate                        | Proposed. Owner to confirm. Risks updated by 0020    |
| [0020](0020-who-stands-behind-a-home.md)        | Who stands behind a home                                          | Proposed. Owner to confirm                           |
| [0021](0021-what-a-home-lets-a-resident-do.md)  | What a home lets a resident do                                    | Proposed. Owner to confirm                           |
