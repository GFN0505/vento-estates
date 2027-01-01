---
name: pre-commit-check
description: The checks to run before every commit. Use when work is ready to commit.
---

# Before a commit

1. `pnpm check` runs lint, types and tests. Fix causes, not symptoms. `pnpm format` fixes layout.
2. Look at `git status` and the staged diff. No `.env`, dumps, screenshots or stray files.
3. This repository is public. Search the staged diff for keys, passwords, real names, phone numbers and customer details.
4. Walk the definition of done in `docs/README.md`.
5. Commit on a branch, never on `main`. Report each result, and say what couldn't be run.
