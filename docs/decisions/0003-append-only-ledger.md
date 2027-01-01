# 0003. Money is recorded in an append-only, double-entry ledger

**Status:** Accepted  
**Date:** 1 January 2027

## Why this came up

Residents must be able to trust balances, and mistakes must be traceable.

## Decision

Balances come from ledger lines that always add up to zero per entry. Entries are never edited. Mistakes are fixed with reversing entries.

## What follows from it

Every balance can be explained and rebuilt. Corrections take two entries, and staff screens must make that easy to understand.

## What we turned down

A stored balance that is updated: simple, but it hides errors and breaks under simultaneous payments.
