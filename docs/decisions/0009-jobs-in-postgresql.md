# 0009. Background jobs live in PostgreSQL

**Status:** Accepted  
**Date:** 1 January 2027

## Why this came up

Payments, tokens and reminders must survive crashes and never be lost between two systems.

## Decision

We use pg-boss. A job is saved in the same transaction as the change that caused it. Every job is safe to run more than once.

## What follows from it

One less system to run and host in Nigeria. Very high volumes might need something else later.

## What we turned down

Redis queues: a second store that can disagree with the database. A workflow service: more to run than we need.
