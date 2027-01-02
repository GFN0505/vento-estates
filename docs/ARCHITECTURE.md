# Architecture

## Overview

```
Resident app ─┐
Guard app ────┤
Estate admin ─┼─▶ API (Hono, Node) ─▶ PostgreSQL ◀─ Worker (pg-boss)
Pass page ────┘        │                 ▲            │
                       │                 │            │
Internal admin ──▶ Staff server ─────────┘            │
                       └──▶ File storage ◀────────────┤
                                                      ▼
                             Paystack, SMS, push, token provider
```

One API, one staff server and one worker share the same code packages. There is one database. The staff server is a separate process in `apps/api`, so the public API never holds the platform database login, and the staff server never holds the API's. See [decision 0016](decisions/0016-staff-sign-in-and-server.md). We do not split into more services until something proves it necessary.

## Repository

```
apps/
  api/             Hono API and the separate staff server. The API also serves the visitor pass page as plain HTML
  worker/          Background jobs
  resident/        Expo app
  guard/           Expo app, Android first
  estate-admin/    React and Vite
  internal-admin/  React and Vite
packages/
  config/          Product name and checked environment settings
  contracts/       zod schemas shared by server and apps
  db/              Schema, migrations, row-level security, estate access
  domain/          Pure rules: money, permissions, passes, pricing
  ui-mobile/       Shared parts of the phone apps: requests, session, sign-in, look
  ui-web/          Shared parts of both admin sites
```

Packages are added when a stage needs them. `domain` has no database or network code, so its rules are quick to test.

## Keeping estates apart

Three layers. Any one of them should stop a leak on its own.

1. **Access check.** The client may say which estate it wants. The server looks up a current link for the signed-in person and uses the estate from that link. With no link, the answer is "not found".
2. **One way in.** Estate data is reached only through `withEstate(claim, work)`. It opens a transaction and sets the estate for that transaction only, so a pooled connection can't carry it over.
3. **Row-level security.** PostgreSQL refuses rows from any other estate. The API's database role does not own the tables and can't bypass this. With no estate set, it sees nothing.

Every estate table gets an automatic test that tries to read, change, insert and delete across estates. A further test fails the build if a table with `estate_id` lacks security rules.

Worker jobs carry an estate id created by the server and go through the same path. The staff server uses a separate database role that can see account status and can't read homes, people, roles or history. It makes its few changes to them through narrow database functions. Support access in 2c will add time-limited reading.

## Sign-in

Sessions are random tokens held as hashes in the database, so they can be ended at once. Web apps use secure, http-only cookies. Mobile apps keep the token in the phone's secure storage. Each code is tied to the request that asked for it. Codes and guesses are limited by phone number and by network address, and the reply is the same whether or not the number is known.

The phone saves only the session token, the last home chosen, and until when the person has seen whom the estate added. All three are in secure storage, are left out of backups, and are deleted on signing out or when the session ends. A save that was still running then can't come back afterwards. On an iPhone they can be read only while it is unlocked. On Android they are encrypted and tied to the phone, but can be read while it is locked. Homes and people are kept in memory only. Each request says which home it is for, and an answer that access is lost closes that home.

Platform staff sign in with a passkey, on their own site and server, for 8 hours at a time. Blocking a phone number ends its sessions for good: unblocking doesn't bring them back.

## The gate without internet

**What the phone holds.** An encrypted copy of this gate's active passes, cancelled passes, homes, guard PIN checks and public signing keys. Nothing about debt.

**What the QR holds.** Pass id, estate, intended gate, times, repeat rule, type, issue time and key id, signed with Ed25519. No visitor name. The private key stays on the server, so a stolen guard phone can't create passes.

| Situation                                | What we do                                                            | What remains                                                  |
| ---------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------- |
| QR created after last sync               | The signature proves it is ours                                       | We can't know if it was cancelled since                       |
| Short code created after last sync       | Amber. Ask for the QR or call                                         | Slower, but safe                                              |
| Pass cancelled while the gate is offline | Blocked after next sync. Resident is warned                           | It may work until then                                        |
| One-time pass at two offline gates       | It is green only at its intended gate                                 | If a guard overrides at the other gate, we flag it after sync |
| Long time offline                        | After the offline limit (12 hours by default), every pass turns amber | Guards call residents                                         |
| Phone clock changed                      | Compared with server time and the latest time seen. Turns amber       |                                                               |
| Phone lost or stolen                     | Removed by the manager. The copy locks after 72 hours without sync    | Data stays encrypted until then                               |

After 72 hours without sync, guards can still record entries and call the estate office. The gate is never fully locked out.

**Sync.** The phone asks for changes since its last position and uploads queued events. Each event has its own id and a counting number, so repeats are ignored and gaps are noticed. Events are never rewritten.

## Payments

Each estate is the merchant on its own Paystack account. Our collection charge goes to our own account set up as a split in that payment. See [decision 0001](decisions/0001-estate-owns-paystack-account.md).

1. The server works out every amount and creates the payment with our reference.
2. The resident pays on Paystack's page.
3. The webhook address holds a random integration id. We check the signature with that estate's key, store the notice, and answer quickly.
4. A job asks Paystack to confirm status, amount, currency and reference.
5. One transaction updates the payment, posts the ledger and queues the receipt.

A missed webhook is caught by a job that checks payments still pending. Settlements are matched daily and differences are listed for staff.

Estate keys are encrypted with a master key held outside the database, decrypted only when used, and never shown again after entry.

## Tokens

```
paid ─▶ getting token ─▶ ready
             │   ▲
             ▼   │ (only after a status check)
          unclear
             │
             ▼
        needs help ─▶ refund or ready
```

- A purchase can have many attempts and only one token. The database enforces it.
- After a timeout, we ask the provider for the status of the same reference before anything else.
- Assisted requests are locked to one person. The lock does not simply expire, because they may already have generated a token. A manager can release it after confirming.
- All providers sit behind one interface: check meter, issue token, get status.
- The mock provider lives outside the production build. A production start fails if it is configured.

## Notifications

Push first, with a copy in the app. SMS is for sign-in codes and a few urgent cases, because each costs money. Push messages pass through Apple and Google, so they say "Your visitor has arrived" and leave out names, amounts and tokens.

## Hosting

- Database, backups, files and logs stay in Nigeria. See [decision 0006](decisions/0006-host-in-nigeria.md).
- Everything runs in standard containers with PostgreSQL and S3-style file storage, so we can move providers.
- Separate development, test and production environments. Production data is never copied elsewhere.
- Backups daily plus continuous change logs, with a tested restore before launch.

Starting targets: lose no more than 5 minutes of data, and be back within 4 hours. The gate keeps working offline in the meantime.

## Watching the system

We track failed jobs, webhook delays, pending payments, unmatched settlements, gate phones that haven't synced, and undelivered alerts. Logs carry ids and never names, phone numbers, codes or tokens.

## Testing

| Kind                          | Covers                                        |
| ----------------------------- | --------------------------------------------- |
| Vitest, rules                 | Money, permissions, pricing, pass checks      |
| Vitest with a real PostgreSQL | Isolation, ledger, audit log, races           |
| Playwright                    | Both admins and the visitor page              |
| Jest with `jest-expo`         | Phone screens, without a phone                |
| Maestro                       | Resident and guard apps                       |
| By hand on real phones        | Low-cost Android, sunlight, night, no network |
