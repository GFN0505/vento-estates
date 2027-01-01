# 0017. What platform staff can reach, and who acted

**Status:** Proposed. Owner to confirm  
**Date:** 1 January 2027  
**Updated by:** [0019](0019-how-a-company-reaches-an-estate.md), which adds a fourth function, for setting up a management company

## Why this came up

Our first version let the platform's database login read people, roles and history in an estate. Its history entries said only "Platform staff", so we couldn't tell who had acted.

## Decision

**Reach.** Staff see an estate's account: name, state, type, trial and electricity switch. The database gives them no way to read its homes, people, roles or history. Three narrow database functions do what staff need without showing them anything:

- set up a new estate with its owner contact
- correct the owner contact's name, by giving the name as it is now
- block or unblock a phone number

**Who acted.** Every staff action is recorded in Activity, which only admins see. If it is about an estate, the estate's history gets an entry too, and shows "Platform staff". The database fills in the staff member for Activity and checks it for the estate's history. An entry can't be saved without one.

**Blocking.** Each phone number has a round number that goes up when it is blocked. Codes and sessions keep the round they started in and work only in that round. So unblocking never brings an old session back.

## What follows from it

- **Hard to reverse:** history can't be edited, so what `actor_id` means is fixed. For a platform entry it is the member of staff.
- Entries from before this change name nobody, and stay that way.
- Helping an estate with its records has to wait for support access in stage 2c.
- The functions run as the tables' owner, limited by row security to the chosen estate. No server may hold that login.

**Limits on guessing.** Giving a wrong name when correcting a contact's name is recorded in Activity, without the name. After 10 in an hour, that person must wait. Only the person who set up an estate can send the same set-up again, within an hour and before the contact's name is corrected. Otherwise the answer says only that the estate exists.

**Risks that remain**

An admin can make a new link for a colleague, use it themselves and act as them. Activity shows who made the link and when the passkey was set up, so it can be traced. Two staff can also have the same name, and Activity shows names. Tell them apart by the entries about their links and roles.

Someone who took over the staff server could still set up estates, block numbers and record actions as any member of staff. The database proves that an entry names real staff, not that they were at the keyboard.

Someone holding the platform database login could write their own "estate created" entry, then use `set_up_estate` to check guesses about that estate's contact. The limits above are for staff using the site. Keep that login on the staff server only.

## What we turned down

- **Checking only in the server:** one mistake would show staff every resident.
- **Showing the staff member's name to the estate:** it would expose our staff, and the estate deals with us as a company.
- **Ending sessions one by one when blocking:** a sign-in under way at that moment could slip through.
