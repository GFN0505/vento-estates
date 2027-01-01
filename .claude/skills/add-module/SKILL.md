---
name: add-module
description: Steps to add a feature to the server: rules, queries, routes and tests. Use when building an API feature.
---

# Add a server feature

1. **Rules** in `packages/domain`: pure functions and permissions, with quick tests.
2. **Tables** with the `db-migration` skill.
3. **Queries** in `packages/db`. Estate queries take the access object from `withEstate` and still filter by `estateId`.
4. **Audit** in the same transaction. Add the action to the typed list in `audit.ts`. Ids only, never names, phones or free text.
5. **Input** in `packages/contracts`, using strict objects.
6. **Route** in `apps/api`. Every estate route goes through `inEstate` with a permission.
7. **Answers:** another estate's record is "not found", never "not allowed".
8. **Tests:** see `testing-patterns`.
