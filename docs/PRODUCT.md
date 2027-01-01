# Product brief

Based on the owner's brief and the answers approved on 1 January 2027.

## Promise

The gate always works, and you can see where your money goes.

Vento Living is an app for gated residential estates in Nigeria. We win on a fast gate that works without internet, clear estate accounts, electricity that handles grid and generator power properly, and careful handling of personal data. We choose reliability and simplicity over more features.

## Customers

We sell to facility management companies and residents' associations. **The estate is the customer account and owns its data.** A manager is given access to an estate, and replacing them loses no history.

| User                                         | What they need                                                        |
| -------------------------------------------- | --------------------------------------------------------------------- |
| Resident (owner, tenant or household member) | Let people in, pay, get power, report faults. May have several homes. |
| Guard                                        | Check people quickly on a cheap Android phone with poor internet.     |
| Estate manager and staff                     | Run billing, spending, faults and the gate.                           |
| Association committee                        | Oversee money and approvals. Members change often.                    |
| Facility management company                  | Run several estates from one login, with separate books.              |
| Platform staff                               | Our team, using the internal admin.                                   |

## The apps

1. **Resident app:** iOS and Android.
2. **Guard app:** Android first. Works offline, with large buttons and little typing.
3. **Estate admin:** web, fully usable on a phone.
4. **Internal admin:** a separate web app for platform staff.
5. **Visitor pass page:** a light web page opened from a link. No app or account needed.

## What the first version does

### Gate

- Passes for one visit, a time window or a repeating schedule. Each has a short code and a signed QR code, shared by link.
- Entry and exit records, walk-in approval, cancellation and arrival notices.
- Offline checks against the last synced copy, with queued entries and a visible "last synced" time.
- **Debt never affects the gate**, for residents or their visitors. Guards never see it.

### Bills and payments

- Recurring service charges and one-off levies, by home or home type.
- Invoices, part payments, receipts, reminders, statements and debtor lists.
- Online payment through the estate's **own** Paystack account. We never hold estate or resident money.
- Cash and bank transfers recorded by one person and confirmed by another.

### Estate balance

- Credit a resident has prepaid into the estate's bank account. Screens say that the estate holds the money.
- Separate service charge and electricity credit. Moving credit between them needs the resident's agreement.
- No withdrawals and no transfers between residents. Refunds come from the estate.
- Deliberate top-ups stay switched off until a lawyer clears them. Accidental overpayments still show as credit.

### Electricity

Off at launch. Modes are then added in this order:

1. **Central month-end:** residents use power first, then get one bill.
2. **Central prepaid:** residents pay first and receive units. This is expected to become the main mode. It starts with assisted tokens, then a connected provider.
3. **Direct:** tokens for a resident's own electricity company meter. This waits for a signed provider and an agreed payment route, because this money does not belong to the estate.

Internal admin has a master switch, a switch for each estate, and control over allowed modes. The estate picks a default and a home can override it. Electricity debt stays separate. We do not build automatic disconnection or block purchases over debt.

### Estate accounts

- Expenses with category, supplier, date and receipt. Large ones need a second approver.
- **Open accounts** shows spending to residents at Off, Summary, By category or Full with receipts.
- It starts at Summary for association-run estates and Off for manager-run ones. Where an association exists, it controls this setting.
- One household's debt is never shown to another.

### Daily life

- Fault reports, notices, household members and an emergency alert to guards and managers. The alert never implies that it contacts the police or emergency services.

### Internal admin

- Estates, trials, plans, fees, subscriptions, feature switches, provider setup, system health and failed-payment queues.
- Support access to an estate needs a reason, ends on its own and is logged.

## How we earn

- A free trial, 30 days by default, then a monthly fee per home paid by the estate.
- A percentage charge on online payments, capped per payment, taken when the payment is split. Cash and recorded transfers carry none.
- The charge applies once, when money is paid in. Spending credit later costs nothing more.
- The estate chooses who bears it. Our charge and Paystack's fee are shown separately before payment.
- All of these are settings with effective dates and estate overrides.

When an estate stops paying us, see [decision 0011](decisions/0011-unpaid-subscriptions.md). The gate and emergency alert keep working, and records can always be exported.

## Experience standards

- Fast on mid-range Android phones and weak networks.
- Plain English, short sentences, and money shown as ₦25,000.
- Every screen has loading, empty, error and offline states.
- Readable text sizes, strong contrast and large touch targets.
- The guard app works outdoors, at night and under pressure.
- Light and dark modes, starting in light. The look is in [brand](brand.md).
- Each estate may add its name and logo to the resident home screen, visitor pass, bills and receipts.

## Not in the first version

Resident chat, marketplace, smart home, cameras, gate barriers, number plate recognition, polls, amenity booking, loans, a true stored-value wallet and AI features.

Vento Real Estate may later send homes and owners here at handover. We leave room for that and do not build it now.
