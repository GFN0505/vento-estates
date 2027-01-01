# 0015. One owner and one main tenant per home

**Status:** Proposed. Owner to confirm  
**Date:** 1 January 2027

## Why this came up

Bills need one clear person to pay (decision 0013). Couples, families and sharers also need access to the same home.

## Decision

A home has at most one current owner and one main tenant. Everyone else is a household member under one of them, and that person must live there. A household member's access never lasts longer than that of the person they are under.

The database enforces this with date ranges that can't overlap. Someone with a last day still to come keeps their place until then.

## What follows from it

- It is always clear who to bill and who answers for the household.
- A new tenant can be added only after the old one's last day, so cancelling a move-out never clashes with someone new.
- Joint owners choose one of them to be the owner. The other is a household member if they live there, and has no access if they don't.
- Allowing more owners or tenants later is easy. Going from many to one would mean asking every estate to choose.

## What we turned down

- **Several owners or tenants per home:** nobody is clearly responsible for a bill.
- **Checking only in the API:** two requests at the same moment could both pass.
