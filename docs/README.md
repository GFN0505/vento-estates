# Documentation map

New here? Read PRODUCT, then DOMAIN, then the journeys.

| Document | What it answers | Update when |
|---|---|---|
| [PRODUCT](PRODUCT.md) | What we build, for whom, and what is out | The owner changes scope |
| [DOMAIN](DOMAIN.md) | The agreed words | A new term appears |
| [Brand](brand.md) | The name, logo, colours, type and layout | The owner changes the brand |
| [Roles and permissions](roles-and-permissions.md) | Who can do what | A permission changes |
| [Journeys](journeys/README.md) | The main tasks, step by step | A flow changes |
| [SCREENS](SCREENS.md) | Every screen and its status | A screen is added or changed |
| [ARCHITECTURE](ARCHITECTURE.md) | How the system fits together | Structure changes |
| [Data model](data-model.md) | What we store and the rules on it | A table changes |
| [RUNBOOK](RUNBOOK.md) | Running, releasing and recovering | Setup changes |
| [Specs](specs/) and [plans](plans/) | What a feature does, and how we build it | Before building |
| [Decisions](decisions/README.md) | Why big choices were made | A choice is hard to reverse |
| [Delivery plan](delivery-plan.md) | Stages and when each is done | The owner changes it |
| [Open questions](open-questions.md) | What is not settled | A question opens or closes |
| [Handoff](handoff.md) | Where the last session stopped | Each session ends |
| [Changelog](../CHANGELOG.md) | What users will notice | Every visible change |

Help articles will live in `docs/help/` once there are screens for customers.

## Definition of done

In the same pull request:

1. Tests pass, including another estate, lower roles, repeats and races.
2. The journey and SCREENS match what was built.
3. New words, tables and permissions are in their documents.
4. Hard-to-reverse choices have a decision record.
5. Visible changes are in the changelog, and new settings are in `.env.example`.
6. What wasn't tested is stated.
