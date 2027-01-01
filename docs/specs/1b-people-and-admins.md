# 1b. People and admins

**Status:** Parts 1 and 2 built. Part 3 still needs a plan. Each **Choice** was made for the owner, who can change it.

**Problem:** there are no screens, homes or residents yet. **Done when** we can set up an estate, move someone out, and replace its manager without losing history.

**For:** managers, committee, estate owner contact and company staff (estate admin); platform staff (internal admin).

## Three pull requests, in order

1. **Homes and people:** estate admin site. Estates still come from the 1a command.
2. **Internal admin:** passkeys, platform staff, estate set-up, trials, electricity switches.
3. **Management companies:** create, appoint, staff, replace.

**Choice:** this order, because PR 1 is useful alone and only platform staff can create a company.

## Rules

**Homes and residents (PR 1)**

- Add homes by pasting one name per line. **Choice:** no spreadsheet import; pasting covers set-up.
- Homes can be renamed, or archived when empty. **Choice:** never deleted, so history stays.
- A home has at most one current owner and one main tenant. Others are household members under one of them who lives there. **Choice:** one clear person to bill (decision 0013), and easier to loosen later than tighten.
- Changing whether an owner lives there ends the old link and starts a new one.
- **Choice:** only the manager changes households. Self-service comes with the app in 2a.
- Move out with **End now** or a last day, which runs to midnight Lagos time. A future date can be cancelled. Access stops on time without a background job.
- A household member's access never outlasts that of the person they are under.
- A phone number already in this estate reuses that person. Links to other estates are never revealed.
- **Choice:** if that number is saved under a different name, the manager confirms before the saved person is used. It catches typing mistakes.
- **Choice:** names can be corrected, phone numbers can't, because a new number hands over access. End the link and add the new number.
- Nobody corrects their own name. Managers can't correct anyone who is or ever was contact, manager or committee. The contact can correct anyone else. Otherwise history could blame the wrong person.
- The committee doesn't see residents' phone numbers. Agreed by the owner.
- **Choice:** no SMS when someone is added. It costs money, and the manager can tell them.

**Roles (PR 1)**

- The contact adds and ends managers and committee, and may also be the manager. Managers add and end staff and guards. Committee and contact can view homes.
- **Choice:** staff permission sets wait for the stage that uses each. Until then staff and guards see "Nothing for you here yet".

**Internal admin (PR 2)**

- A command invites the first admin. Others get a one-use, 24-hour link, which an admin copies and sends. A lost passkey is revoked and a new link issued. The last admin can't be removed. **Choice:** sessions last 8 hours, a working day.
- **Choice:** the same command rescues us if no admin has a passkey, and refuses while one has. If the only admin loses their device, `--lost-passkeys` cancels every admin's passkey and every unused link, then invites a new admin. It is logged, and needs the platform database password.
- **Choice:** nobody can change their own platform role or remove themselves.
- When an admin is removed, stops being one or has their passkey replaced, the unused links they made stop working.
- Estate set-up ends with a review of the contact's phone number, because a wrong one can't be corrected until 2c. The 1a command that created estates goes, because it skips sign-in.
- The default trial length has a start date (30 days at first) and never moves existing trials. One estate's end date can be changed with a reason. **Choice:** admins change the default; operations and admins change one estate, matching who sets up trials. **Choice:** the reason is picked from a short list, because the history never holds free text.
- Nothing happens when a trial ends until stage 6b. The screens say so.
- Electricity has a master switch (admin) and one per estate (operations, admin), both off at first. The screen says residents see no change yet.
- Operations and admins can block a phone number, which also ends its sessions, and unblock it. This is for lost phones and recycled numbers, and it is logged. **Choice:** the answer is the same whether or not the number has an account, and there is no list to browse.
- Operations and admins can correct the **owner contact's** name. They type the name as the estate sees it and the right one, because staff can't look people up. **Choice:** only the contact's. The contact can already correct everyone else. **Choice:** wrong names are recorded in Activity, and ten in an hour stops that person for the hour.
- Platform staff see account status, never homes, people or estate history. The 1a database rules allow the platform role to read people, roles and history. PR 2 must remove that, in the database.
- Every platform action records which member of staff did it. **Choice:** the estate sees "Platform staff"; our own Activity screen shows the name.

**Companies (PR 3)**

- Platform staff create a company and its first company admin. **Choice:** the contact appoints it by typing its code and confirming its name, because a search would reveal our customers.
- A company admin adds people and chooses which appointed estates each can open. Nobody has access until chosen. **Choice:** they act as manager only, until staff sets exist.
- Replacing a company is one action: the old one ends and the new one starts together, or neither does.
- The contact then reviews everyone else who still has a role. **Choice:** they stay until ended, because removing guards would stop the gate.

**Everywhere**

- No internet: show a banner, keep typed details, save and queue nothing.
- Access lost half way: refuse, save nothing, return to **Choose estate**.
- Someone else changed it first: say so and show the latest version.

## Screens

**Estate admin.** PR 1: Sign in, Choose estate, Overview, Homes, Add homes, Home (current and past people), Add person, Move out, People and roles, Add role, History. PR 2: trial end date on Overview. PR 3: Management company, Review access, Company estates, Company people.

**Internal admin.** PR 2: Sign in, Set up passkey, Estates, Set up estate, Estate, Platform staff (admin only), Settings, Blocked numbers, Activity (admin only). PR 3: Companies, Add company.

## Acceptance criteria

**PR 1**

1. Pasting 50 homes with 2 duplicates names them and saves nothing until fixed.
2. A second current owner or main tenant is refused, by the database too.
3. **End now** on a tenant with two household members stops all three at their next request. All stay under past people, with dates.
4. A last day of today works at 23:59 Lagos time and is refused at 00:00. Cancelling a future move-out restores the household too.
5. Someone with two homes who leaves one keeps the other.
6. The contact replaces an individual manager. The old one is refused at the next request; the new one sees all earlier records.
7. Direct API calls can't let a manager add a manager or committee member, or let committee change anything.
8. An occupied home can't be archived. An archived one keeps its history.

**PR 2**

9. An invite link fails on second use and after 24 hours. Removed staff are refused at their next request.
10. Operations sets up an estate; its contact signs in and adds a manager.
11. Changing the default to 45 days affects only trials starting on or after its start date. The old value is kept.
12. A changed trial end needs a reason and shows in the estate's history as "Platform staff".
13. Electricity counts as on only when both switches are on. Support and finance can change neither.
14. The platform database role can't read homes, people, roles or estate history.
15. Blocking a number ends its sessions at the next request and refuses new codes. Unblocking doesn't bring old sessions back.
16. Staff correct the contact's name only by giving the name as it is now. The estate's history shows "Platform staff", and Activity shows who.
17. Activity names the member of staff for every platform action, and a platform entry can't be written without one.
18. A signed-in estate person can't reach any platform action, nor platform staff any estate action.

**PR 3**

19. Replacing company A with B stops all A's people at their next request. B's chosen manager sees all earlier records. If it fails part way, A is still appointed.
20. A company person can't open an estate they weren't chosen for, and an admin can't assign an estate that hasn't appointed them.
21. Staff added under company A appear in the access review and can be ended there.

**Every PR**

22. New estate tables and actions have isolation and permission tests.
23. Screens have loading, empty, error and offline states. Estate admin works at 360 px wide.
24. Double taps make one record. Each change has one history entry, with no name or phone number.

## Out of this stage

- **2a:** resident self-service, staff sets, gates, cancelling passes on move-out.
- **2c, before the pilot:** support access (journey 20), replacing the estate owner contact. **Choice:** no real estates exist before then, and no access is the safer default. The pilot must not start without both.
- **3a:** home types, closing billing accounts, second factor for money, moving unfinished approvals.
- **Later:** balance switch (3c), open accounts (4), electricity modes (5a), plans and what happens when a trial ends (6b).

## For the owner to confirm later

1. One owner and one main tenant per home? **Recommended:** yes.
2. Support access and contact replacement in 2c? **Recommended:** yes, and add them to that row of the delivery plan.
