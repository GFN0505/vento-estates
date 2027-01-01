# 2a. Online gate

**Status:** Approved by the owner on 1 January 2027. Part 1 is built, and so are the server rules for part 2. The resident app is next.

Each **Choice** was made for the owner, who can change it. **Choice (changes …)** means it differs from a document already agreed.

**Problem:** residents have no app, and guards can't check a visitor. Some people who left a role may still hold a home, which is about to become useful to them. **Done when** a visitor goes from shared link to recorded exit on real phones.

**For:** residents, visitors, guards, staff with the Gate set, managers and the owner contact.

**Not for a real estate yet.** 2a works only with internet, and visitor names are not deleted until 2b. Use made-up visitors until 2b and 2c are done.

## Seven pull requests, in order

1. **Homes to check:** estate admin only. It comes first, before a home lets anyone do anything.
2. **Resident app:** phone sign-in, choose home, My home.
3. **Passes:** create, share, list, cancel, and the visitor page.
4. **Gates and gate phones:** estate admin and server, with the Gate set for staff.
5. **Guard app:** enrol, PIN, check, let in, exit, Inside now. Gate records in estate admin.
6. **Arrival notices:** in the app and by push.
7. **Walk-ins:** ask, answer, call. Ends with the full run on real phones.

## Rules

**Homes to check (PR 1)**

- The contact and managers see a list of homes to check, with a count on Overview. **Choice (changes roles and permissions):** today only the contact sees this. A new manager knows the homes better.
- A home is listed, one line with its household, when someone living there or owning it:
  - lost manager access, even if they keep another role;
  - lost their last role, such as guard, staff or committee; or
  - was added by someone who has since stopped managing. That means they are neither a manager nor the contact now.
- **Every home has someone who stands behind it:** whoever added the person, or whoever last checked the home. When they stop managing, the home is listed again. So a manager who is leaving can't clear homes for a colleague. The contact's checks last while they are the contact. Other changes, such as whether the owner lives there, don't count as a check.
- Coming back as manager doesn't clear the list. Someone must check.
- The list says "Added by [name] while [company] managed the estate". It never says, or hints, that a resident works for a company.
- Nobody checks their own home. **Choice:** except the contact, or their home could stay listed for ever.
- **Check first:** people who lost a role, people who added themselves, and homes added in the 90 days before that manager left. **Choice:** the first two kinds are checked one by one. Recent homes come next and can be checked several at once, because a manager who leaves soon after setting up an estate may have added hundreds.
- A check covers the people shown. If someone was added meanwhile, it is refused and the new list is shown.
- **Choice:** a listed home keeps working until someone ends it. See owner decision 1.
- Only a manager ends a home. A contact with no manager can make themselves manager, as now.
- When the contact or a manager ends a role, the screen says if that person also has a home, with a link. A company ending its own person's access is not told.
- Homes added before this stage are covered too, using History.
- **What remains:** someone with a false home can make passes until it is ended. If the contact wrongly marks a home as checked, that person stays.

**Residents and households (PR 2)**

- Residents can do what the residents table in [roles and permissions](../roles-and-permissions.md) says. An owner who let the home gets no passes and doesn't see the tenant's. A role gives no resident powers, and a home gives no role powers.
- An owner living there, or the main tenant, sees everyone in their home, including people a manager added. They can add and remove household members. The app tells them when a manager adds someone.
- Adding someone never reveals whether the estate already knows the number or under what name. The resident sees the name they typed. The estate keeps its own. **Choice:** 10 tries an hour, and 10 household members added by residents in each home.
- **Can answer gate requests** is a switch for each household member, off until the owner or tenant turns it on.
- **Choice (changes journey 18):** only the manager moves out the main resident. They can still remove household members.

**Passes and the visitor page (PR 3)**

- **Today:** one entry, until midnight Lagos time. **Choose times:** a start and an end, in and out as often as needed. **Repeating:** chosen weekdays and hours, with an end date.
- **Choice, limits:** Choose times lasts up to 7 days and starts within 30. Repeating lasts up to 3 months. A home has up to 20 active passes.
- **Choice:** one pass covers a group arriving together, and counts as one entry.
- Household members see and cancel their own passes. The main resident sees and cancels all of the home's.
- **Passes stop with the home.** A pass works only while its creator's link to that home is current, and never past their last day. This is worked out at every check. Visitors already inside can still be recorded out.
- Blocking a phone number ends that person's passes for good. Unblocking doesn't bring them back. Others in the home keep theirs.
- **Choice:** the QR code holds only a random code, checked live. Signing and a chosen gate come in 2b, and the format leaves room for both.
- The link is long and random. The page shows the estate, home, times, six digits and QR code, never the resident's name or number. An ended or cancelled pass shows only that.
- Chat app previews change nothing and show no details. Search engines are told not to list the page.
- **Choice:** sharing again makes another link to the same pass, because we don't keep readable links. Cancelling stops them all.

**Gates, staff and gate phones (PR 4)**

- Managers add, rename and archive gates.
- The manager makes a code that adds one phone to one gate. **Choice:** it works once, for 15 minutes. A removed phone is refused at its next request.
- If whoever added a phone stops managing, the phone is shown to the contact and managers to check. It keeps working meanwhile.
- **Choice:** staff can be given only the Gate set now. Others come with their stage. Company people still act only as managers.

**Guard app (PR 5)**

- Guards, Gate staff and managers work the gate in this app. It needs both an added phone and a person with access. Neither is enough alone.
- Each signs in once by SMS code and sets a six-digit PIN. A manager can reset a PIN, never see or choose it.
- **Choice:** the PIN is asked at the start of a shift and after 12 hours. Five wrong tries need a new SMS code. A phone has one guard at a time.
- **Green only after a live answer from the server.** The server checks again at **Let in**, so a pass cancelled in between is refused, and a one-entry pass used at two gates at once gets in once.
- Red means don't let in on this pass. Treat as a walk-in. **Choice:** the amber result waits for 2b, because it is only for offline checks.
- **Choice:** after 10 wrong codes in 10 minutes, typing stops on that phone for 10 minutes. Scanning still works.
- If a visitor is still marked inside, the guard records the missed exit before letting them in again.
- Guards see everyone **Inside now**, and the records of their own shift. **Choice (changes roles and permissions):** the table says current shift only, but visitors stay longer than a shift.
- Managers and Gate staff see gate records: entry, exit or refusal, gate, guard, time, visitor and home. **Choice:** managers, staff and guards don't see upcoming passes, only what happened at the gate. The contact and committee don't see gate records.
- **Choice (changes journey 5):** no **Resident entry** button. Guards wave residents in. It adds nothing yet and would track residents.

**Arrival notices (PR 6)**

- The notice goes to whoever made the pass, or approved the walk-in. The push says only "Your visitor has arrived". Details are in the app.
- A failed or late push never delays **Let in**.

**Walk-ins (PR 7)**

- The guard picks the home, types the visitor's name and picks a reason from a short list. **Choice:** no free text and no number plates.
- Everyone in the home who can answer is asked. The first answer counts. Repeated taps make one request.
- **Choice:** an approval lasts 15 minutes. Once declined, it can't be approved by phone.
- After two minutes with no answer, the request closes and **Call resident** appears. The guard records **Approved by phone**, **Declined by phone** or **Resident not reached**. Not reached gives no **Let in**, and the estate's own rules apply. If the guard then lets someone in under those rules, the app has no entry for them.
- **Choice:** the button says "Call owner" or "Call tenant", with no name. The number is fetched only on tap, and each use is recorded. The phone's dialer will show it. See owner decision 2.
- If nobody lives in the home, the app says there is nobody to ask.

**Everywhere**

- **No internet:** the resident app keeps typed details for another try. The guard app says it can't check, shows no green and saves nothing for later. **Choice (changes journeys 3 and 6):** offline calls and entries wait for 2b.
- **Lost answer:** trying again makes one pass, one entry or one exit.
- **Access lost half way:** refuse, save nothing and say so. If the server is busy, the guard app tries again by itself. Waiting for a walk-in answer must not hold up the estate's other requests.
- Debt is never checked or shown. The end of a trial changes nothing at the gate.
- Visitor names are kept apart from gate records, so 2b can delete them.
- **History** shows changes to roles, households, gates and gate phones, and checks. It also shows each time a guard was given a resident's number, without saying who was visiting. **Choice:** passes, entries and walk-in answers have their own permanent record instead, because History would show managers and the committee who is being visited.

## Screens

- **Estate admin:** Homes to check, Gates, Gate phones, Gate records. Changes to Overview, Review access, Add role and end role.
- **Resident app:** Sign in, Choose home, Home, My home, Add household member, Invite visitor, Passes, Pass, Notices, Gate request.
- **Visitor page:** one page.
- **Guard app:** Add this phone, Sign in, Set PIN, Start shift, Check, Result, Inside now, My shift, Walk-in, Waiting for answer.

## Acceptance criteria

**PR 1**

1. A former manager, committee member, staff member or guard who has a home is listed.
2. Company A's manager adds a home for a colleague never chosen for the estate. When A is replaced, it is listed, and nothing says who the colleague works for.
3. A manager checks that home, then stops managing. It is listed again, even if they come back.
4. A manager can't check their own home. Homes of people who lost a role or added themselves can't be checked together, even by direct API call.
5. Homes added before this PR are listed by the same rules. Changing whether an owner lives there doesn't take a home off the list.

**PR 2**

6. Adding a known number and a new one gives the same answer. The eleventh try in an hour is refused.
7. Direct API calls can't let a household member add people, or let an owner who let the home act for it.
8. A removed household member is refused at their next request.

**PR 3**

9. A lost answer while creating, then a retry, makes one pass.
10. With a last day of today, the creator's passes work at 23:59 Lagos time and are refused at 00:00. End now stops them at once.
11. Opening the link in a chat preview uses up nothing and shows no home, time or code.
12. A cancelled pass shows only that it was cancelled, on every link to it.

**PR 4**

13. A phone code fails on second use and after 15 minutes. A removed phone is refused at its next request.
14. Gate staff can work the gate and do nothing else. Committee can't.

**PR 5**

15. A **Today** pass let in at two gates at the same moment gives one entry. The other gate sees red.
16. A pass cancelled after green, before **Let in**, is refused.
17. With internet off, no green ever appears.
18. A lost answer to **Let in**, then a retry, records one entry.
19. A guard whose role ends, or whose number is blocked, mid-shift is refused at the next request. A reset PIN stops working at once.

**PR 6**

20. The notice reaches only the person who made the pass, and the push has no name or home. With push switched off, **Let in** still works and the notice is in the app.

**PR 7**

21. Two people answer at once: one answer counts, and the other person is told.
22. An approval is refused after 15 minutes, or once the approver's home has ended.
23. Each call is recorded in History, even if nobody answers.
24. On real phones: link shared, visitor let in, resident told, exit recorded. Then the same for a walk-in.

**Every PR**

25. New estate records have isolation and permission tests, and are hidden from a company's own view.
26. Every screen has loading, empty, error and offline states.
27. Logs, saved history entries and push messages hold no names, phone numbers or codes.

## Out of this stage

- **2b:** working offline, signed QR, amber results, passes for one gate, warning that a gate is offline, deleting visitor data.
- **2c:** support access, replacing the owner contact, the pilot.
- **Later or not planned:** number plates, estate logo on passes, exit notices to residents, counting people in a group, other staff sets.

## Decided by the owner

The owner agreed to all three recommendations on 1 January 2027.

1. **Should homes on the list keep working until someone ends them?** **Recommended:** yes. Pausing them could lock out real families each time a manager changes.
2. **May a guard's phone show a resident's number when they tap Call?** **Recommended:** yes, only after two minutes without an answer, and always recorded. Hiding it needs a paid calling service.
3. **Will you set up what real phones need?** **Recommended:** yes. By PR 6, a Google Firebase project and, for iPhones, a paid Apple Developer account. By PR 7, one cheap Android for the guard, one or two resident phones, and a way to get sign-in codes to them, because no SMS provider is connected yet.
