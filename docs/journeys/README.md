# Main user journeys

Each journey lists the normal path first, then what happens when things go wrong.

## Gate

### 1. Invite a visitor

1. The resident taps **Invite visitor**. Their home is already chosen.
2. They type a name or label and pick **Today**, **Choose times** or **Repeating**.
3. They tap **Create and share**, and their phone's share sheet opens with the pass link.

_No internet:_ the pass can't be created, because the server must sign it. The app says so and keeps the details for a retry.

### 2. Visitor arrives with a pass

1. The visitor opens the link and shows the QR code, or reads out the six digits.
2. The guard scans or types it and sees one clear result.
3. The guard taps **Let in**. The resident is told that their visitor has arrived.
4. On the way out, the guard finds the visitor under **Inside now** and taps **Exit**.

| Result                                                    | When                                                                                                                           | What the guard does                            |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| **Valid** (green)                                         | Checked live with the server                                                                                                   | Let in                                         |
| **Valid, checked offline** (green, with last synced time) | Found in the phone's copy or has a good signature, within the offline limit, and is meant for this gate                        | Let in                                         |
| **Check with resident** (amber)                           | Unknown short code while offline, offline limit passed, one-time pass meant for another gate, or the phone's clock looks wrong | Ask for the QR code, or call the resident      |
| **Not valid** (red)                                       | Expired, cancelled, already used, wrong estate or bad signature                                                                | Do not let in on this pass. Treat as a walk-in |

An amber result never turns green without an answer from the resident or the server.

### 3. Walk-in visitor

1. The guard picks the home and enters the visitor's name and reason.
2. Adults in the home who can approve get a request. The first answer counts.
3. The guard sees **Approved** or **Declined** and records the result.

_No answer in two minutes, or no internet:_ the guard taps **Call resident** and records **Approved by phone**, **Declined by phone** or **Resident not reached**. Not reached means no entry on the app's authority, and the estate's own rules apply.

### 4. Resident cancels a pass

The pass stops at once on the server and the visitor page. If any gate is offline, the resident is told: "Main Gate has been offline since 14:10 and may not know yet. Call the gate if this is urgent."

### 5. Resident comes home

The guard waves them in or taps **Resident entry**. No debt is checked or shown, online or offline.

### 6. Guard phone goes offline and returns

1. A banner shows **Offline. Last synced 14:10**. Checks and entries continue.
2. Entries wait on the phone and survive a restart.
3. When internet returns, they upload in order. A repeated upload creates no duplicates.
4. If one pass was used at two gates, or used after cancellation, both records stay and the manager is alerted.

## Bills and payments

### 7. Bill an estate

1. The manager creates a charge, picks homes or home types, and sets the amount and due date.
2. They review the list and total, then tap **Issue**.
3. Residents are notified. Issued invoices can't be edited.

### 8. Pay a bill online

1. The resident opens the bill and chooses the full amount or part.
2. They see the bill amount, collection charge, provider fee and total before paying.
3. They pay on Paystack's page and return to **Confirming your payment**.
4. Once Paystack confirms, they get a receipt.

_Unclear result:_ the app says "We are checking with Paystack. Do not pay again yet." It keeps checking in the background.

### 9. Record cash or a transfer

1. Staff record the amount, home, date and reference. The resident sees **Recorded, waiting for confirmation**.
2. A second person confirms or rejects it. Confirming reduces the debt and issues the receipt.

### 10. Refund

Staff request it with a reason, a second person approves, and the money returns from the estate's Paystack or bank account. The ledger gets new entries. Nothing is edited.

## Estate accounts

### 11. Record and approve an expense

1. The manager enters the amount, category, supplier and date, and attaches the receipt.
2. Above the estate's limit, it waits for a second approver.
3. Before residents can see a receipt, someone hides personal and bank details and confirms the redacted copy.

### 12. Resident checks spending

They open **Estate accounts** and see what the estate has allowed. They may see "42 of 50 homes have paid", never which homes. In small groups where a total could identify a home, the figure is hidden.

## Electricity

### 13. Month-end bill

1. Staff enter or import readings, with optional photos. Missing, lower and unusual readings are flagged.
2. The manager fixes flags, checks the price working, and reviews every bill.
3. The manager issues them. Each shows readings, units, price, total and due date.
4. A resident can dispute a reading. A correction is a credit or extra charge.

### 14. Buy prepaid power

1. The resident picks an amount and sees the units, price and fees.
2. They pay, and see **Paid**, then **Getting your token**.
3. At **Ready**, they copy or share the token. It stays in their history.

_Assisted:_ one staff member claims the request, which locks it. They generate the token, enter it and check the meter number.
_Provider unclear:_ we check the status before any retry.
_Can't be delivered:_ the state becomes **Needs help**, a support case opens and the refund process starts.

### 15. Home changes mode

1. The manager picks the new mode and a start date.
2. Staff take a closing reading where the estate supplies power.
3. Money owed or unused is settled. Only then does the new mode start.

## Daily life

### 16. Report a fault

The resident adds a category, short description and photos. Staff assign it. The resident sees each status change and can reopen it.

### 17. Emergency alert

1. The resident presses and holds for three seconds, then has five seconds to cancel.
2. Guards and managers get a loud alert with the home and name, and tap **I'm responding**.
3. The resident sees who responded.

The screen says: "This alerts your estate's guards and managers. It does not contact the police or emergency services."

_Not delivered or not answered within 30 seconds:_ the app says so plainly and shows the gate's phone number.

### 18. Someone moves out

1. The manager sets the end date. Only a manager moves out an owner or main tenant. They can still remove the people in their own household, at once.
2. Their active passes are cancelled and their access ends. Household members they added end too.
3. Their billing account closes once settled. The next resident starts with a clean account.

## Running an estate

### 19. Replace the management company

1. The estate owner contact ends the appointment and names the new manager.
2. The old company's access stops at once. All records stay with the estate.
3. Unfinished approvals move to the new manager's list.

### 20. Support access

Platform staff ask for access with a reason. It opens read-only, ends by itself, and appears in the estate's audit log.
