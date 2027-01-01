# 0019. How a management company reaches an estate

**Status:** Proposed. Owner to confirm  
**Date:** 1 January 2027

## Why this came up

A company's people come and go, and an estate can replace its company. When either happens, access must stop at once, and nobody should be missed.

## Decision

**Worked out at each request.** A company person is a manager only while three records are current: their place in the company, their access to that estate, and the company's appointment there. We never copy this into the estate's roles, so ending one record is enough. None of the three can be reopened. A company that comes back, or a person added again, starts with nobody chosen.

**A company's own view.** A company admin sees their company, its people, the estates that appoint it now and who opens each. The database shows nothing else. To give access, the server steps into one appointed estate at a time and uses a type that can't read its homes, people or history.

**What each side learns.** If the person's number is already saved in the estate, the estate keeps its own name for them, and the company gets the same answer as for a new number. The estate sees the company's name in its history, never which admin acted.

**Finding a company.** The estate's contact types the company's code and confirms its name. After 10 wrong codes in an hour, that person must wait.

**One at a time.** Changing an estate's company waits for requests already running there, and later ones wait for it. So the access review that follows can't miss a role that was being saved.

**Our staff** add a company with its first admin through a fourth database function, `set_up_company`. This updates decision 0017. They see names and codes, never a company's people or estates, and can't add an admin later. Otherwise they could add themselves and open its estates.

## What follows from it

- **Hard to reverse:** history can't be edited, so for a company's entry `actor_id` is the admin's `company_members` id for good.
- Nobody can remove themselves, so a company always keeps an admin. If that person disappears, we add a new company and each estate's contact appoints it.
- If the first admin's number was wrong, block that number, then add the company again. Don't give out the first code.
- Roles and homes given by a company's people stay when it leaves, because removing guards would stop the gate. The contact reviews them.
- A slow report would hold up a replacement, and requests behind it, until it finished.

**Risks that remain**

The phone number is the key. Whoever takes over an admin's number can open that company's estates until the number is blocked.

A home that a company person added under another number looks like any resident's. Only History shows who added it.

While the server is inside an estate for a company, the database would let it read that estate. Only the code's narrow type prevents it.

## What we turned down

- **Copying access into the estate's roles:** one missed row would leave someone from the old company inside.
- **Searching for a company by name:** it would show our customers to anyone.
- **Letting staff add company admins:** it would give staff a way into estates.
