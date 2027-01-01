# 0010. Technology stack

**Status:** Accepted  
**Date:** 1 January 2027

## Why this came up

A small team needs one language and tools that will last.

## Decision

TypeScript with pnpm and Turborepo. Hono on Node. PostgreSQL with Drizzle 0.45. Expo SDK 58 for mobile. React and Vite for both admins. The visitor page is plain HTML from the API. Biome, Vitest, Playwright, Maestro and GitHub Actions.

## What follows from it

Rules are shared across server and apps. Production targets Node 26, the current long-term version. Drizzle 1.0 is in beta, so we expect an upgrade. Security rules are written in plain SQL.

## What we turned down

Next.js for the visitor page: more weight than one small page needs.
