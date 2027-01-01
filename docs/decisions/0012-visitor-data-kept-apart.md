# 0012. Visitor details are stored apart from gate records

**Status:** Accepted  
**Date:** 1 January 2027

## Why this came up

Visitor data must be deleted on a schedule, but gate and audit records must be permanent.

## Decision

Names and plates sit in their own table. Gate events and the audit log hold only ids. A daily job deletes expired details.

## What follows from it

We can delete personal data without touching history. Old gate records won't show who the visitor was.

## What we turned down

Blanking names inside gate events: breaks the rule that events are never edited.
