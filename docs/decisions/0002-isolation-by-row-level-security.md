# 0002. Estates share a database and are kept apart by row-level security

**Status:** Accepted  
**Date:** 1 January 2027

## Why this came up

One estate must never see another's data. We expect many small estates.

## Decision

One database. Every estate table has `estate_id`, forced row-level security, and links that include the estate. The server sets the estate for each transaction from verified access.

## What follows from it

A missed filter in code returns nothing instead of leaking. Every new table needs rules and an isolation test, and the build fails without them.

## What we turned down

A database for each estate: stronger separation, but costly to run and upgrade. Filters in code alone: one mistake leaks data.
