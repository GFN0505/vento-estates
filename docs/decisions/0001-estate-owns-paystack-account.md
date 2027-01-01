# 0001. Each estate has its own Paystack account

**Status:** Accepted, subject to Paystack's written confirmation  
**Date:** 1 January 2027

## Why this came up

We must never hold estate or resident money. With one account of ours and estates beneath it, third-party guides say refunds are taken from the main account, which would be ours.

## Decision

Each estate is the merchant on its own Paystack account. Our collection charge is split to our own account in the same payment.

## What follows from it

Refunds and disputes should sit with the estate. Onboarding is slower because each estate must register with Paystack. We must protect many secret keys. If Paystack can't support this split, we come back to this decision before stage 3b.

## What we turned down

One account of ours with an estate sub-account for each customer: quicker to start, but it puts refunds on us.
