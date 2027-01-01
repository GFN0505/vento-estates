# 0004. Passes carry a signed QR code for offline checks

**Status:** Accepted  
**Date:** 1 January 2027

## Why this came up

Gates lose internet, and passes are created while they are offline.

## Decision

The server signs each QR code with an Ed25519 private key for that estate. Guard phones hold only public keys. Unknown short codes offline are never shown as valid. A one-time pass is green offline only at its intended gate.

## What follows from it

New passes work at offline gates. Recent cancellations can't be known until sync, so we warn the resident and limit time offline. Residents need internet to create a pass.

## What we turned down

A shared secret on guard phones: a stolen phone could create passes. Linking gates by local network: unreliable and hard to support.
