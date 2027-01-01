---
name: testing-patterns
description: How tests are written here. Use when writing or fixing tests.
---

# Tests

| Kind | Where | Database |
|---|---|---|
| Rules | `packages/domain/test` | None |
| Isolation, ledger, database rules | `packages/db/test` | `vento_test_db` |
| API | `apps/api/test` | `vento_test_api` |
| Screens | `e2e/` (from stage 1b) | its own |

- Use the real PostgreSQL. Never mock it. Each suite resets its own database, so suites run at the same time.
- Each test makes its own estate and people. Never depend on another test's rows.
- Every new action needs: it works; a lower role is refused; another estate gets "not found"; a repeat is harmless; two at once are safe.
- Money tests also cover part payment, overpayment, rounding, and entries adding up to zero.
- In screens, find things by role and label. Never wait a fixed time.
- Check that an important test can fail: break the rule, see it go red, restore it.
- Never skip or weaken a test to get a pass.
