# 0014. Phone codes and server-held sessions

**Status:** Proposed. Owner to confirm  
**Date:** 1 January 2027

## Why this came up

Residents know their phone number better than a password. Access must end at once when someone moves out.

## Decision

Residents sign in with a phone number and a one-time code. Sessions are random tokens, stored as hashes and checked on every request. Platform staff use a passkey.

## What follows from it

Access can be ended immediately. SMS costs money and can be intercepted, so money actions by staff need a second factor.

## What we turned down

Passwords: weak and often forgotten. Self-contained tokens (JWT): hard to cancel early.
