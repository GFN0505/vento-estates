---
name: db-migration
description: How to add or change database tables safely. Use for any change in packages/db/migrations.
---

# Database migration

1. Add the next numbered file in `packages/db/migrations`. Never edit one that has been applied or merged. Only one person writes migrations at a time.
2. An estate table needs all of these:
   - `id uuid primary key default uuidv7()` and `estate_id uuid not null references estates (id)`.
   - `unique (estate_id, id)` if anything links to it, and links that include `estate_id`.
   - Row-level security enabled **and** forced, with a `this_estate` policy that has both `using` and `with check`.
   - Narrow grants to `vento_app`. Grant `update` by column. Avoid `delete`.
3. Put rules in the database too: checks, unique indexes, and "the approver differs from the recorder".
4. Records that matter are ended with a date, not deleted. Logs and ledgers refuse change with a trigger.
5. Money is `bigint` kobo with a `currency` beside it. Times are `timestamptz`; calendar days are `date`.
6. Describe the table in `packages/db/src/schema.ts` and `docs/data-model.md`.
7. Create a row for it in the isolation test's seed. That test finds new tables by itself and fails without one.

Policies for the same command are combined with OR. Before adding one, check that it can't widen an existing rule.
