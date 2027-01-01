# 0006. Host data in Nigeria from the start

**Status:** Accepted. Provider not chosen  
**Date:** 1 January 2027

## Why this came up

A June 2026 Central Bank circular requires payment data made in Nigeria to be stored there from 1 January 2027. It is unclear whether it binds us.

## Decision

The database, backups, files and logs stay in Nigeria. We use standard containers, PostgreSQL and S3-style storage.

## What follows from it

We avoid a hard move later. Fewer managed services are available, so we do more ourselves. Push and SMS still pass through outside companies, so those messages hold no sensitive details.

## What we turned down

A large cloud abroad: easier, but may break the rule.
