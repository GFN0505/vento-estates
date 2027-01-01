# 0007. Launch without electricity, then add modes in order

**Status:** Accepted  
**Date:** 1 January 2027

## Why this came up

The law on estates reselling power is unclear, and token providers are not chosen.

## Decision

Electricity is off at launch. We add month-end billing, then assisted prepaid, then an automatic provider. Direct waits for a signed provider and its own payment route. Each central mode needs written legal clearance.

## What follows from it

The gate and billing can launch without waiting. Estates that mainly want prepaid power will wait longer.

## What we turned down

Prepaid first: higher demand, but it carries the most legal and technical risk.
