# 0019. How a management company reaches an estate

**Status:** Proposed. Owner to confirm  
**Date:** 1 January 2027

## Why this came up

A company's people come and go, and an estate can replace its company. When either happens, access must stop at once, and nobody should be missed.

## Decision

**Worked out at each request.** A company person is a manager only while three records are current: their place in the company, their access to that estate, and the company's appointment there. We never copy this into the estate's roles, so ending one record is enough. None of the three can be reopened. A company that comes back, or a person added again, starts with nobody chosen.

**A company's own view.** A company admin sees their company, its people, the estates that appoint it now and who opens each. The database shows nothing else. To give or end access, the server steps into one appointed estate at a time, about one person. There the database shows it the estate's name, its own links to the estate and that person's record. It hides the homes, roles, history, everyone else and any earlier company. It also refuses roles, homes, residents and changed names, and lets the company write history only about itself, while it is appointed.

**What each side learns.** If the person's number is already saved in the estate, the estate keeps its own name for them, and the company gets the same answer as for a new number. The estate sees the company's name in its history, never which admin acted.

**Finding a company.** The estate's contact types the company's code and confirms its name. After 10 wrong codes in an hour, that person must wait.

**One at a time.** Changing an estate's company waits for requests already running there, and later ones wait for it. So the access review that follows can't miss a role that was being saved.

**Nobody waits for long.** We check that a person may make the change before they join the queue, and again when their turn comes. So a stranger, a guard or a resident can't hold up an estate. A change of company gives up after two seconds, and so does a change inside a company. An ordinary request gives up after four. The answer is "busy", and nothing is changed.

A request that waits for a row holds the estate's lock meanwhile. So each wait is half a second at most, or a manager could keep the contact out by making changes that wait for each other. That limit is for each wait, not for the whole request. Checks of homes, and a resident's changes to their household, have a limit for all their waits together, about 0.7 seconds. A manager's other changes don't, so one that waits several times can hold the estate for longer. Two people changing one home may be told it is busy, if the first takes that long.

**Our staff** add a company with its first admin through a fourth database function, `set_up_company`. This updates decision 0017. They see names and codes, never a company's people or estates, and can't add an admin later. Otherwise they could add themselves and open its estates.

## What follows from it

- **Hard to reverse:** history can't be edited, so for a company's entry `actor_id` is the admin's `company_members` id for good.
- Nobody can remove themselves, so a company always keeps an admin. If that person disappears, we add a new company and each estate's contact appoints it.
- If the first admin's number was wrong, block that number, then add the company again. Don't give out the first code.
- Roles and homes given by a company's people stay when it leaves, because removing guards would stop the gate. The contact reviews the roles, and the contact and managers check the homes.
- While an estate has a slow request running, its company can't be changed. The contact is told it is busy and tries again. Requests that arrive meanwhile wait up to two seconds.

**Risks that remain**

The phone number is the key. Whoever takes over an admin's number can open that company's estates until the number is blocked.

A home that a company person added under another number, or for a colleague who was never chosen for the estate, looks like any resident's. When that company person stops managing, the home goes on the list of homes to check (decision 0020). The list doesn't say anyone belongs to the company, because the estate must not learn who else works there.

Anyone who lost a role but has a home keeps opening the estate, as a resident. Their home is on the same list until someone checks it.

A contact who keeps trying to change the company while a slow request runs can delay others. Requests that wait hold a database connection, so a busy estate can slow the others by about two seconds each time.

The server tells the database which company and person it is acting for. Someone who took over the server could claim to be any of them.

## What we turned down

- **Copying access into the estate's roles:** one missed row would leave someone from the old company inside.
- **Searching for a company by name:** it would show our customers to anyone.
- **Letting staff add company admins:** it would give staff a way into estates.
