# 0014. Phone codes and server-held sessions

**Status:** Proposed. Owner to confirm  
**Date:** 1 January 2027

## Why this came up

Residents know their phone number better than a password. Access must end at once when someone moves out.

## Decision

Residents sign in with a phone number and a one-time code. Sessions are random tokens, stored as hashes and checked on every request. Platform staff use a passkey.

## What follows from it

Access can be ended immediately. SMS costs money and can be intercepted, so money actions by staff need a second factor.

A code works only for the request that asked for it, so strangers can't use up someone's chances. Limits apply to each phone number, each place, and both together.

**Risk that remains:** one place can ask for only 5 codes a day for a phone number, but someone using three or more internet addresses could use up all 15 that the number gets, and block its sign-in until the next day. People already signed in aren't affected. Against one chosen number, such a person could make at most 75 guesses a day, or about a 3% chance in a year. Before the pilot we need alerts on unusual sign-in activity, and a way for our staff to block a phone number.

## What we turned down

Passwords: weak and often forgotten. Self-contained tokens (JWT): hard to cancel early.
