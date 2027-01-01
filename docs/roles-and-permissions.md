# Roles and permissions

## How access works

1. A person signs in. This proves who they are and gives no access on its own.
2. Access comes from a current link: an occupancy, an estate role or a management appointment.
3. The server finds that link, takes the estate from it and checks the permission for the action.
4. When the link ends, access ends at the next request. History stays.

One person can hold several links, such as tenant in one estate and owner in another. They choose which estate they are using, and the server checks that choice.

## Residents

| Action                           |      Owner       |      Tenant      | Household member |
| -------------------------------- | :--------------: | :--------------: | :--------------: |
| Create and cancel own passes     | If living there  |       Yes        |       Yes        |
| Cancel any pass for the home     | If living there  |       Yes        |        No        |
| Answer a walk-in request         | If living there  |       Yes        |    If allowed    |
| See bills, balance and receipts  | Own account only | Own account only |    If allowed    |
| Pay a bill                       |   Own account    |   Own account    |    If allowed    |
| Buy electricity and see tokens   | If living there  |       Yes        |    If allowed    |
| Add and remove household members | If living there  |       Yes        |        No        |
| Report a fault, read notices     |       Yes        |       Yes        |       Yes        |
| Send an emergency alert          | If living there  |       Yes        |       Yes        |
| See open accounts                |    If enabled    |    If enabled    |    If enabled    |

"If allowed" means allowed by the owner or tenant they live under. An owner who has let their home does not see the tenant's visitors, bills or tokens. The tenant does not see the owner's.

These come only from the person's own current link to that home. No role gives them, and a home gives no role. `residentCan` checks them, apart from `can`. So far it covers seeing the home and managing the household.

An owner living there and a tenant each see everyone who lives in the home. Each adds and removes only the people under them, and says which of them can answer gate requests. An owner living elsewhere, and a household member, see the home's name and their own link. Only a manager moves out an owner or tenant. Residents can add 10 people to a home, and each resident has 10 tries an hour. Adding never says whether the estate knew the number, unless that person is already linked to the same home. See [decision 0021](decisions/0021-what-a-home-lets-a-resident-do.md).

## Estate roles

**Estate staff** start with no permissions. The manager gives them one or more sets: gate, billing, electricity, expenses, or faults and notices.

| Action                                  |     Guard     | Staff with that set |      Manager      | Committee |
| --------------------------------------- | :-----------: | :-----------------: | :---------------: | :-------: |
| Check passes, record entry and exit     |      Yes      |        Gate         |        Yes        |    No     |
| Handle walk-ins                         |      Yes      |        Gate         |        Yes        |    No     |
| Receive emergency alerts                |      Yes      |        Gate         |        Yes        |    No     |
| See gate records                        | Current shift |        Gate         |        Yes        |    No     |
| Enrol or remove a guard phone           |      No       |         No          |        Yes        |    No     |
| Manage homes and residents              |      No       |         No          |        Yes        |   View    |
| Create charges, issue invoices          |      No       |       Billing       |        Yes        |   View    |
| Record cash or a transfer               |      No       |       Billing       |        Yes        |    No     |
| Confirm cash or a transfer              |      No       |       Billing       |        Yes        |    Yes    |
| See the debtor list                     |      No       |       Billing       |        Yes        |    Yes    |
| Request a refund                        |      No       |       Billing       |        Yes        |    No     |
| Approve a refund                        |      No       |         No          |        Yes        |    Yes    |
| Record an expense                       |      No       |      Expenses       |        Yes        |    No     |
| Approve an expense over the limit       |      No       |         No          |        Yes        |    Yes    |
| Set the approval limit                  |      No       |         No          | If no association |    Yes    |
| Change open accounts                    |      No       |         No          | If no association |    Yes    |
| Enter readings, fulfil tokens           |      No       |     Electricity     |        Yes        |    No     |
| Approve and issue electricity bills     |      No       |         No          |        Yes        |    No     |
| Set electricity prices and default mode |      No       |         No          |        Yes        |   View    |
| Handle faults, send notices             |      No       | Faults and notices  |        Yes        |   View    |
| Manage guards and staff                 |      No       |         No          |        Yes        |    No     |
| Export records, view the audit log      |      No       |         No          |        Yes        |    Yes    |

Only the **estate owner contact** can add or remove committee members and appoint or end a management company.

The owner contact can also end any staff or guard role, and may be the manager too. That is the only role anyone can give themselves. Otherwise a manager could keep a spare role after being replaced.

The owner contact, managers and committee can see homes and who is in them. Only managers change them. Committee members don't see residents' phone numbers, because they are neighbours too. The owner agreed this on 1 January 2027. They do see the number of anyone with a role, such as a guard, even if that person also lives there.

The owner contact and managers see the homes to check, and can check them. Nobody else can. Nobody checks their own home except the contact, or it could stay listed for ever. A home is listed when someone in it lost manager access or their last role, or when whoever added or last checked them stops managing. Only a manager can end a home. See [decision 0020](decisions/0020-who-stands-behind-a-home.md).

When the contact or a manager ends a role, they are shown the homes that person has. Company admins are never told about homes.

The owner contact, managers and committee can see when the estate's trial ends. Staff, guards and residents can't.

History shows names, so a changed name could blame the wrong person. The server checks these rules:

- Nobody can correct their own name.
- The owner contact can correct anyone else's.
- A manager can correct residents, staff and guards, but nobody who is or ever was the owner contact, a manager or on the committee.

Our staff can correct the owner contact's name, because nobody in the estate can.

Nobody can change a phone number, because that would hand over access.

Someone whose only link is a home can open the estate but has no estate role, so every check above refuses them. They have only what the residents table gives them in that home.

### The second-person rule

The person who records something can never confirm or approve it, even if they hold two roles. This covers cash, bank transfers, refunds and expenses over the limit.

If an estate has no second person, the record stays marked **Unconfirmed**. It does not reduce a debt or issue a final receipt until someone else confirms it. Our staff cannot act as the second person.

### What guards see

Guards see visitor name, home, gate, time and pass status. They never see bills, debt or payment history. A "Call resident" button is available, and each use is recorded.

## Management companies

- The owner contact appoints, replaces or ends a company, using the code the company gives them. Then they review everyone else who still has a role, and check the homes that the company's people added.
- A **company admin** adds and removes company people, and chooses which appointed estates each can open. Admins open none until they are chosen too. Nobody can remove themselves.
- Company people act as estate manager in those estates, until staff sets exist. They can't give themselves any role.
- Only the company ends one person's access. The contact can ask the company, or end the appointment.
- Having been a company's manager counts as having been a manager, so only the contact can correct that person's name.
- Each estate has its own books. The overview shows one line per estate and never mixes them.
- When an appointment ends, every company person loses access to that estate at once.

## Estate owner contact

Each estate names one contact, normally the association chair. Without an association it is the developer or property owner. When the contact cannot be reached, a change goes through our documented handover process, with written proof and two platform staff.

## Platform staff

| Action                                          | Support | Operations | Finance | Admin |
| ----------------------------------------------- | :-----: | :--------: | :-----: | :---: |
| See the list of estates and their status        |   Yes   |    Yes     |   Yes   |  Yes  |
| Open an estate's records through support access |   Yes   |    Yes     |   No    |  Yes  |
| Set up estates and trials                       |   No    |    Yes     |   No    |  Yes  |
| Add a management company with its first admin    |   No    |    Yes     |   No    |  Yes  |
| Change estate feature switches                  |   No    |    Yes     |   No    |  Yes  |
| Correct the owner contact's name                |   No    |    Yes     |   No    |  Yes  |
| Block and unblock a phone number                |   No    |    Yes     |   No    |  Yes  |
| Set up providers, work failed queues            |   No    |    Yes     |   No    |  Yes  |
| Change plans, fees and caps                     |   No    |     No     |   Yes   |  Yes  |
| Use the electricity master switch               |   No    |     No     |   No    |  Yes  |
| Change the default trial length                 |   No    |     No     |   No    |  Yes  |
| Manage platform staff                           |   No    |     No     |   No    |  Yes  |
| See Activity: what each member of staff did     |   No    |     No     |   No    |  Yes  |

Nobody can change their own role, link or passkey, or remove themselves. Another admin does it.

Staff see an estate's account: its name, state, type, trial and electricity switch. They can't see its homes, people or history. To correct the contact's name they must give it exactly as it is now. Only the contact's name can be corrected this way, because the contact can correct everyone else's.

Staff see a management company's name and code. They can't see its people or estates, or add an admin to it later.

The estate's history shows our staff as "Platform staff". Only our admins see which person it was.

**Support access**, planned for stage 2c, needs a written reason, lasts one hour by default and four at most, and is read-only. The estate can see who opened its records, when and why. Platform staff cannot create payments, confirm cash, approve expenses or issue tokens for an estate.

## Sign-in strength

- Residents: phone number and a one-time code.
- Guards: an enrolled phone, plus a personal PIN at the start of each shift. This works offline.
- Managers, staff and committee: a one-time code, plus a second factor for money actions.
- Platform staff: a passkey or security key. SMS codes are not accepted.
