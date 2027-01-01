# 0021. What a home lets a resident do

**Status:** Proposed. Owner to confirm. The rules are in the approved stage 2a spec  
**Date:** 1 January 2027

## Why this came up

Until now a home opened the estate and nothing else. Residents now see their home and choose who lives with them. Each person they add can soon let visitors in.

## Decision

**A home and a role are separate.** What a resident may do comes only from their own current link to that one home. `residentCan` decides it, and never sees a role. Being the manager or the contact gives nothing in someone else's home, and a home gives no role.

**Each main person has their own household.** An owner living there and a tenant each see everyone who lives there, but change only the people under them. An owner living elsewhere sees only the home's name.

**Adding never says whether the estate knows a number.** A new number, one saved under another name and a blocked one get the same answer, after the same steps. The resident always sees the name they typed, which is kept on the link. The estate keeps its own. A new number has no name yet, so it takes the one typed.

**There are two exceptions.** A person's own number is refused, and so is one that is already linked to this same home. Otherwise the resident couldn't tell why nothing happened. The answer never says who it is.

**Whoever stands behind the main person stands behind the people they add.** The database copies who last checked the main person, or else who added them, with that date. So the whole home is listed again when that manager leaves. It isn't saved as a check, because nobody has looked at the new person. Someone who once had a role is listed as soon as a resident adds them.

**The list says a resident added them**, and names nobody until someone checks them. Otherwise it would look as if a manager had added them.

**The database enforces it too.** It refuses a typed name unless the person acting is the main person. It also refuses the eleventh person, and a change to "Can answer gate requests" by anyone else.

**Limits:** 10 tries an hour for each person, across all their homes, and 10 people added by residents in each home. Each person can also change the switch 30 times an hour. Setting it to what it is already doesn't count. A refused try counts. Sending the same person again doesn't, even with different capitals or spaces in the name, so a lost answer is safe to try again. A try that ends in `busy` doesn't count either, because nothing was saved.

**One resident can't hold others up.** Their changes wait for each other before they join the home's queue. Each has about 0.7 seconds in all to get its locks, then says it is busy. That is less than the two seconds a change of company waits.

**An estate that is busy doesn't hide the others.** The list of someone's homes leaves it out after half a second and says that the list is incomplete. So the app never takes a missing home as lost access.

## What follows from it

- Adding and removing raise the home's version, so a manager looking at an old view is told to look again. The switch doesn't, or a resident could keep a move-out failing.
- "Can answer gate requests" is off for everyone at first, and again for someone who is added again.
- People an estate added to a household can be removed by the main person. If the manager disagrees, they can add them back.

**Risks that remain**

- A resident can add a stranger, by mistake or on purpose. They get in until they are removed.
- `already_in_home` confirms that a number belongs to someone linked to this home, including an owner who lives elsewhere.
- The estate's name for a new number is whatever the resident typed, and it stays after the person is removed. A manager or the contact can correct it. Once that person has run the estate, only the contact can.
- The name and number of a stranger stay in the estate's records after they are removed. There is no date for deleting them yet.
- A resident can add a manager to their home. That stops that manager checking it, because nobody checks a home they are linked to. The contact still can, and so can another manager. Any manager can end the link, or move out the main person.
- A resident can add back someone a manager ended. The manager's last word is to move out the main person, which ends the whole household.
- The time an answer takes could differ slightly for a number that the estate knows. We don't test for this. The limit on tries makes it hard to use.
- A resident can write up to 30 entries an hour in History with the switch.

## What we turned down

- **Saying "this number has another name here",** as we do for managers. A resident could look up any neighbour.
- **Showing the estate's name after adding.** It would say the same thing.
- **Making the resident the one who stands behind them.** Residents don't manage the estate, so every home with a family would be listed at once.
- **One household for the whole home.** The owner or the tenant could then push out the other's family. The owner can choose this later.
