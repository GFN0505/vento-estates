# 2a PR 2: resident app

**Spec:** `docs/specs/2a-online-gate.md`, criteria 6-8 and 25-27. **Next migration:** `0009`. **Decision:** 0021. **Status:** approved on the owner's standing instruction.

Two pull requests: **2a** server and estate admin wording, then **2b** the app.

## What a resident may do

- `residentCan(link, permission)` in `packages/domain` is separate from `can`. Its permissions are `home.view` (any current link) and `household.manage` (tenant, or owner living there).
- `inHome(c, homeId, permission, work)` goes through `inEstate` with no role permission. It then reads this person's current link to **this** home and passes a `HomeAccess` **without roles**. Role functions can't be called with it, and nobody's role helps them here.
- **Changes:** check the link, lock the home, then read the link again in a new statement. Strangers can't hold the lock, and someone who lost the home while waiting is refused.
- An owner living elsewhere sees the home's name and "You don't live here". No people, no changes.

## Database: `0009_residents.sql`

No new table. Two columns on `occupancies`, covered by its existing policies:

| Column | Grant | Meaning |
|---|---|---|
| `typed_name` text, null | insert | The name a resident typed. Set only on members a resident added |
| `answers_gate` boolean, default false | update | "Can answer gate requests" |

Checks: both are for household only, and the name has 1 to 120 letters. Replace `occupancy_stand_behind()`:

- **With a `typed_name`,** `app.person_id` must be the main person in `under_id`. At most 10 such links are current in a home.
- **Who stands behind them:** `added_by` and `added_at` copy the main person's latest check, or else who added them and when. `checked_*` stays empty. Copying the check itself would hide a former guard or manager whom a resident adds.
- **`answers_gate`** changes only when the person acting is the main person they are under.

The home is listed again when the main person's backer stops managing. A later check covers everyone shown, as now.

In `home-checks.ts`, a resident-added member is never "added themselves". `standsBehind` is null until someone really checks them, and a new `addedByResident` lets the screen say "Added by the owner or tenant".

## Adding someone

The new person always goes under whoever adds them. In order:

1. Lock this person's tries.
2. A repeat (same number and typed name, already added by them and current) returns success. It isn't counted or recorded again.
3. Refuse the eleventh try in an hour. Otherwise count it in `sign_in_tries`, under a keyed hash of the user, across all their homes.
4. Lock the home and read the link again. Refuse if the home is full, **before** looking at the number.
5. Run the same statements for a known and a new number: user, estate person, link, History.

Refusals after step 3 are returned, not thrown, so the try stays counted.

| Number | Answer |
|---|---|
| New, known here under any name, or blocked | The same 201. A blocked person still can't sign in |
| Their own | `own_number` |
| Already linked to this home | `already_in_home`, without saying who |

- The answer never has `personId`, whose id shows its age, or the estate's name for them.
- A new number's typed name becomes the estate's name. A known one keeps its own. Managers see the estate's name, as now.
- The resident sees the number they typed, because one wrong digit lets a stranger in.

## Removing, and the switch

An owner living there and a tenant each see everyone living in the home. **Each changes only members under them,** including those a manager added. Otherwise either could push out the other's family. Removal is immediate.

The switch starts off for everyone, including members a manager adds and anyone added again.

Adding and removing raise the home's version. The switch doesn't, or a resident could keep a manager's move-out failing with `changed`.

## API

| Route | Permission |
|---|---|
| `GET /me/homes` | Signed in. Opens each estate where they have a home through `withEstate` |
| `GET /estate/my-homes/:homeId` | `home.view` |
| `POST …/household` `{ fullName, phone }` | `household.manage`, 201 |
| `POST …/household/:id/remove` | `household.manage`, under them |
| `PATCH …/household/:id` `{ answersGate }` | `household.manage`, under them |

```ts
type MyHomes = { homes: { estateId: string; estateName: string; homeId: string;
  label: string; kind: OccupancyKind; livesHere: boolean }[];
  incomplete: boolean };                  // some estates couldn't be read, so never read a missing home as lost
type MyHomeAnswer = { home: {             // the last four routes
  id: string; label: string; canManage: boolean;
  me: { id: string; kind: OccupancyKind; livesHere: boolean;
        lastDay: LagosDate | null; answersGate: boolean };
  placesLeft: number | null;              // null unless canManage
  people: {                               // others living here; empty unless canManage
    id: string; name: string; kind: OccupancyKind; lastDay: LagosDate | null;
    since: string; addedByEstate: boolean;
    mine: { phone: string | null; answersGate: boolean } | null; // null: not under you
  }[] } };
```

`phone` is null for someone the estate added.

The switch can change 30 times an hour for each person. After that it answers `too_many_tries`.

New errors: `no_home_access` (404, the same for a home that doesn't exist), `own_number` (409), `household_full` (409). A visible person who isn't under you is `not_allowed`.

**History:** the resident is the actor. `occupancy.added` and `occupancy.ended` as now, plus `occupancy.gate_answers_changed` with `on`. No typed names.

## Two things at once

| At the same time | Result |
|---|---|
| Lost answer or double tap on Add | One link, one entry |
| Two tries when one is left | One goes ahead, the other is refused |
| Owner and tenant both add the tenth member | One works, the other gets `household_full` |
| Manager moves the main person out during an add | Add first: the new member ends with them. Move-out first: `no_home_access`, nothing saved |
| Repeated remove or switch | Success, one entry |
| Home being checked during an add | The later one waits. A check then gets `changed` |
| A wait over 0.7 seconds | `busy`, nothing saved |

## Telling the main resident

My home and Home show "The estate added Bola to your home", from `addedByEstate` and `since`. **Got it** saves the latest date on the phone. A new phone shows it again. No table or route, because PR 6 brings Notices.

## The app

- **`apps/resident`:** Expo SDK 58 (`expo` 58.1, React Native 0.88.2, React 19.3.0 exactly), Expo Router with protected routes. No native folders in Git.
- **`packages/ui-mobile`**, which the guard app also needs: request code, session storage, sign-in screen, theme, Button, Field and state views. Nothing else.
- **Colours:** `packages/config/src/colours.ts`. `styles.css` stays, and a test fails if the two differ.
- **Name:** `app.config.ts` reads `brand.displayName`.
- **Token:** `expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, which only an iPhone obeys. Android encrypts it and ties it to the phone. Sent as `Bearer`, never logged.
- **Sign out** always clears the phone, and ends the session on the server if it can.
- **Blocked number or ended session:** clear everything, then Sign in. Never say "blocked".
- **`no_home_access` or `no_estate_access`:** clear that home, reload the list, open Choose home and say who to ask. Say that the last change wasn't saved only if it was refused, and that we can't tell if its answer was lost.
- **Several homes:** grouped by estate. One home opens directly. The last choice is remembered. No homes: "No home is linked to your number", and who can add it.
- **Screens:** Sign in, Choose home, Home, My home, Add household member. Home has no empty pass buttons.

**States:** nothing is saved on the phone but the token, last home and notice date. Offline shows what is in memory with "Last updated 10:42", or an error with **Try again**. Typed details stay. Nothing is queued. After a lost answer, the home is loaded before anything else can be changed: My home offers **Check now**, and Add shows who is there.

## Tests

- **Criterion 6:** compare whole answers and the list of statements for new, known, renamed and blocked numbers. Time isn't tested, because that would fail at random.
- **Criterion 7:** household member, owner elsewhere, manager and contact without a home, another home, another estate, a company's scope. Also direct SQL against the trigger.
- **Criterion 8:** removed while signed in, including someone with another home there.
- **Standing behind:** the backer leaves; a former guard is added after a check; the list's speed tests still pass.
- **Races:** every row above, with real parallel requests.
- **App:** Vitest for request, session and wording code. `jest-expo` for every screen's states.
- **CI:** both, plus types and `expo export` for Android and iOS. No emulator yet.
- **Maestro,** on a local Android emulator: sign in, add, lost answer, remove, sign out.

## Running it locally

- API on 8797, Metro on 8091, and a separate test database, never `vento_dev`.
- The Android emulator reaches the API at `http://10.0.2.2:8797`, so it still listens only on this computer. A USB Android phone can use `adb reverse`.
- `EXPO_PUBLIC_API_URL` sets the address. A release build refuses anything but `https`.
- Codes appear in the API's terminal.

## Build order

1. **backend:** contract types, errors, `residentCan`. Commit.
2. **backend:** migration and database tests, then queries, routes and races. **frontend:** History and Homes to check wording.
3. Tester, reviewer, security, one fix pass. Merge 2a.
4. **mobile:** a bare app that imports `domain` and `config`, exports in CI and runs in the emulator. **Stop and report if this fails.**
5. **mobile:** `ui-mobile`, then screens. Tester, reviewer, security, ui-designer, one fix pass.

| Agent | Owns |
|---|---|
| backend | `packages/{domain,db,contracts}`, `apps/api`, `data-model.md`, `roles-and-permissions.md`, decision 0021. New: `residents.ts`, `resident-routes.ts` |
| frontend | `apps/estate-admin`, `e2e` |
| mobile | `apps/resident`, `packages/ui-mobile`, `colours.ts`, CI, `SCREENS.md`, `ARCHITECTURE.md`, `RUNBOOK.md`, `brand.md`, `CHANGELOG.md` |

## Risks

- A resident can add a stranger by mistake or on purpose. They get in until removed.
- `already_in_home` confirms that a number belongs to someone linked to this home, including an owner who lives elsewhere.
- A new number's estate name is whatever the resident typed, until a manager corrects it.
- Someone can still write up to 30 switch changes an hour in History.
- On iPhones the token can survive deleting the app. The session still ends after 30 days.

## Settled by the coordinator

- **Choice:** when an owner and a tenant both live in a home, each removes only their own household. The owner can widen this later.
- The spec says adding never reveals whether the estate knows a number. The one exception is a number already linked to that same home.
- Until arrival notices are built, "the app tells them" means the next time they open it.
- A `mobile` agent is added when the app itself starts, because this stage needs it.
