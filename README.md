# Vento Estates

An app for gated residential estates in Nigeria: visitor access, bills, electricity, estate accounts and daily operations.

Residents see the name **Vento**. Inside the company and in code this product is **Vento Estates**. It is separate from Vento Real Estate ERP, with its own repository and database.

| Document                                               | What it covers                                           |
| ------------------------------------------------------ | -------------------------------------------------------- |
| [Product brief](docs/PRODUCT.md)                 | What we are building, for whom, and what is out          |
| [Glossary](docs/DOMAIN.md)                           | The one agreed word for each thing                       |
| [Roles and permissions](docs/roles-and-permissions.md) | Who can do what                                          |
| [User journeys](docs/journeys/README.md)                 | The main tasks, step by step                             |
| [Data model](docs/data-model.md)                       | What we store and the rules on it                        |
| [Architecture](docs/ARCHITECTURE.md)                   | How the system fits together                             |
| [Decision records](docs/decisions/README.md)           | Choices made and why                                     |
| [Delivery plan](docs/delivery-plan.md)                 | Stages and their definition of done                      |
| [Documentation map](docs/README.md) | Every document and when to update it |
| [Open questions](docs/open-questions.md)               | What the owner, a lawyer or a provider must still settle |
| [CLAUDE.md](CLAUDE.md)                                 | Working rules for anyone writing code here               |

## Run it locally

You need Docker, pnpm 12 and Node 24 or newer. Production targets Node 26.

1. Run `pnpm install`.
2. Copy `.env.example` to `.env` and fill in `AUTH_SECRET`.
3. Run `pnpm db:up`, then `pnpm db:migrate`.
4. Run `pnpm dev:staff-api`, and `pnpm dev:internal-admin` in a second terminal.
5. Run `pnpm staff:invite --name "Ada Obi"`. Open the link it prints, set up a passkey and sign in. Then set up an estate.
6. Run `pnpm dev:api`. Sign-in codes for estate people are printed in its terminal.
7. In another terminal, run `pnpm dev:estate-admin` and open http://localhost:5173. If that port is taken, run `SITE_PORT=5174 pnpm dev:estate-admin` and open http://localhost:5174.

`pnpm check` runs the linter, type checks and tests. `pnpm e2e` tests both sites in a real browser. Before its first run, install the browser with `pnpm --filter @vento-estates/e2e exec playwright install chromium`.

## Progress

Stage 1a is built: sign-in, estates, roles, isolation and the audit log. So are two parts of 1b: homes and people with the estate admin site, and our internal admin. Management companies come next. No SMS provider is connected yet, so the API refuses to start in production.
