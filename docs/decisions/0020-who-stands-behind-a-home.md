# 0020. Who stands behind a home

**Status:** Proposed. Owner to confirm. The rules are in the approved stage 2a spec  
**Date:** 1 January 2027

## Why this came up

A home is about to let people make visitor passes. Someone who lost a role may still have one, and a manager who left may have given one to a colleague. Decision 0019 left both as risks.

## Decision

**Someone stands behind every person in a home:** whoever added them, or whoever last checked the home. When that person stops managing the estate, the home is listed again. So a manager who is leaving can't clear homes for a colleague. The contact's checks last while they are the contact.

**Worked out, never saved.** Each link to a home stores who added the person and who last checked them. The list comes from that and the dated roles, appointments and company access. There is no "to check" mark that could be forgotten.

**Any gap is a stop.** Coming back as a manager doesn't clear the list. Only a check does. The same goes for a person who lost manager access or their last role.

**The database fills in who and when.** The server tells it who is acting, and can only ask for a check. Changing whether an owner lives there keeps everything as it was. The database also refuses a check of your own home, unless you are the contact.

**A check covers what was shown.** Each line comes with a code made from the home's version, the people in it, why they are listed, who stands behind them and the names shown. The check sends it back, and is refused if anything differs. A corrected name counts too.

**One person at a time.** A check locks the homes, then the people in them. Ending a role or company access locks the person before it sets the time. So a check can't be dated after a loss it never saw.

**A check never holds others up for long.** It looks at the homes and refuses what it must before it locks any person. Otherwise a manager could send checks that fail, to delay the end of their own role. It spends about 0.7 seconds at most getting all its locks, then says it is busy. That is less than the two seconds a change of company waits.

**Ending a role shows the person's homes.** For someone who has both a role given here and access through the company, this puts a home beside the company's name. That is on purpose: whoever ends the role must see that the home still opens the estate. For someone here only through the company, no homes are shown, because there is no role to end.

## What follows from it

- Replacing a company can list every home it added. Checking 1,000 takes at least 20 requests.
- A listed home keeps working until a manager ends it, as the owner decided.
- Homes from before this stage take whoever added the person from the history. If the history doesn't say, the home is listed.
- **For later code:** a household member added by a resident must take who stands behind them from their main person. Otherwise their home is listed at once. Anything that ends a role or access must take the person's lock first.

**Risks that remain**

- A home under another phone number looks like any resident's until its manager leaves. Then whoever checks it must know who lives there.
- A manager can't check their own home, but can take it off the list by moving themselves out and adding everyone back. That works when it was listed only because someone else stopped managing. History shows each move. The home comes back, to be checked alone, when that manager leaves.
- If the contact wrongly marks a home as checked, that person stays.
- The server tells the database who is acting. Someone who took over the server could claim to be anyone.
- The list says which company managed the estate when a person was added or checked. That comes only from the date, and the list never says where anyone works.

## What we turned down

- **A table of checks:** History already keeps them all, and the list needs only the latest.
- **Marking homes when a manager leaves:** one missed place that ends access would leave a home unlisted.
- **Counting any change as a check:** a leaving manager could touch each home to clear it.
