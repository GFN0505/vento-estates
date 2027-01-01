---
name: review-checklist
description: The checklist for reviewing a change. Use when reviewing or auditing code.
---

# Review checklist

Start from the diff against the base branch, then read each caller.

1. **Estates apart.** Does the estate come from a verified link? Is every new table forced, with a policy? Could two policies together show too much? Do other estates' ids give "not found"?
2. **Permissions.** Is every route checked on the server? Can someone raise their own access, or keep it after it ends?
3. **Money** (when present). Whole kobo, separate funds, balanced entries, no edits, no double posting, recorder differs from approver.
4. **Twice, or at once.** What happens on a repeat, a race, or a crash half way?
5. **Gate** (when present). Can an unverified pass look valid? Is debt anywhere near it?
6. **Privacy.** Any names, phones, codes or tokens in logs, errors, audit details or push messages? Is anything collected without need?
7. **Sign-in.** Limits, expiry, and answers that reveal who has an account.
8. **Public repository.** Any secret, customer detail or private plan?
9. **Scope.** Anything the spec didn't ask for?
10. **Docs.** Do the docs still match? Is a decision record missing?
