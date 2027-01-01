# 2a PR 1: homes to check

**Spec:** `docs/specs/2a-online-gate.md`, criteria 1-5 and 25-27. **Next migration:** `0008`. **Decision:** 0020. **Status:** approved on the owner's standing instruction.

## Who stands behind a home

No new table. Each home link (`occupancies` row) stores who added the person and who last checked them. History keeps the permanent list of checks.

**Managing** means holding the `manager` or `principal` role, or having company access while the access, appointment and membership are all current. Each person's dated rows are joined with `range_agg(tstzrange(start, end))`. Any gap is a stop, so coming back never hides one. Company access ends at its own `ended_at`, or else at the earlier end of the appointment or membership.

A home is listed if, for any current link in it, either is true:

1. **Nobody stands behind it.** The last checker, or else the adder, has not managed without a break from that moment until now: `not managing @> tstzrange(since, null)`. An unknown adder counts as nobody.
2. **The person lost manager access or their last role** and has not been checked since. "Last role" is a gap in all their roles joined together. Only a check clears this.

So a check holds until its checker stops managing or the person loses access again. A check by someone who loses their role half way never counts.

**Groups**, by the strictest person in the home:

| Group | When | Check |
|---|---|---|
| `one_by_one` | Someone here ever lost manager access or their last role, or added themselves | Alone |
| `recent` | `since` is within 90 days (90 × 24 hours) before the person behind it first stopped | Up to 50 |
| `other` | The rest | Up to 50 |

## Database: `0008_homes_to_check.sql`

| New on `occupancies` | Set by |
|---|---|
| `added_by`, `added_at` | Trigger. No grant |
| `checked_by` | Trigger. No grant |
| `checked_at` | Trigger, from the clock. `vento_app` gets `update (checked_at)` only to ask for a check |

- Both people link through `(estate_id, person)`. Existing policies, including `not_for_companies`, already cover the columns.
- **Who is acting:** `readAccess` sets `app.person_id` from the verified person. Every scope clears it, including the staff one.
- **Trigger `occupancies_stand_behind`** runs after `occupancies_rules`. A link that replaces one ended in the same transaction (the lives-here change) copies all four columns. Otherwise the adder is `app.person_id`, or null, which means listed.
- **Own home:** the trigger refuses a check by anyone with a current link to that home, except the contact (`occupancies_not_own_check`).
- **Person lock:** a small trigger takes an advisory lock on the person before a role or company access ends. It must sort by name before the triggers that set the time. Without it, a check could be dated after a loss it never saw.
- **Backfill:** match each link to its `occupancy.added` entry. For a link made by a lives-here change, use the latest such entry for the same home, person and kind at or before its start. Take `added_at` from that first link's start. Links with no entry stay null. The owner can't see rows while security is forced, so lift it on `occupancies` and `audit_log`, disable user triggers on `occupancies`, then restore both. Use `lock_timeout` 5s.

## API

New permission `homes.check`: contact and manager. Not committee, staff or guard.

`GET /estate/homes-to-check?limit=100` (0 to 1,000; Overview sends 0)

```ts
type HomesToCheck = { total: number; homes: HomeToCheck[] };
type HomeToCheck = {
  homeId: string; label: string;
  seen: string;       // send back unchanged
  group: "one_by_one" | "recent" | "other";
  mayCheck: boolean;  // false for your own home, unless you are the contact
  people: {           // everyone current; household under `underId`
    id: string; fullName: string; kind: OccupancyKind; livesHere: boolean;
    underId: string | null; lastDay: LagosDate | null;
    reasons: ("was_manager" | "had_role" | "added_themselves" | "nobody_stands_behind")[];
    standsBehind: { did: "added" | "checked"; name: string; at: string;
                    companyThen: { name: string } | null } | null;
  }[];
};
```

Order: group, then home name.

`POST /estate/homes-to-check/check` `{ homes: { homeId, seen }[] }` (1 to 50, no repeats). Answers 204.

| Error | When |
|---|---|
| `changed` | Any home differs from what was shown, or is off the list |
| `check_one_by_one` (new, 409) | More than one home, and any is `one_by_one` |
| `own_home` (new, 409) | Your own home, and you aren't the contact |
| `not_found` | Not in this estate |

All are saved or none.

- **`seen`** is a hash of the home's version, its current links, their reasons, latest loss and who stands behind them.
- **Order of work:** lock the homes in id order, lock their people in id order, read the lines again, compare, then update links, versions and History.
- `RoleHolder` adds `homes: { id, label }[] | null`. Null without `homes.check`.
- `AccessReview` loses `homes`, and `ReviewedHome` goes.

## Two things at once

| At the same time | Result |
|---|---|
| Lost answer, double tap, or two checkers | One check and one entry. The second gets `changed` |
| Someone added or moved out, or a last day passes | `changed`, and the new list is shown |
| The person's role ends | The check waits, then gets `changed`. If the check was first, the home is listed again |
| The checker's role ends | The running request may finish, but the home stays listed. The next request is refused |
| Company replaced | Replacement waits for the check, then the home is listed again |
| A wait over half a second | `busy`, nothing saved |

## Screens

- **Homes to check** (`/homes-to-check`): the three groups, **Show more**, and **Open home** on each line. Tick boxes only outside `one_by_one`. Your own home says who to ask. After `changed`, keep ticks only where `seen` is the same.
- **Wording:** "Added by [name] while [company] managed the estate". The company comes only from the date. For people who added themselves, `companyThen` is null and the line says "Added themselves". `was_manager` shows "Used to be a manager here" and never names a company.
- **Overview:** the count, for contact and managers.
- **Review access:** the former managers section becomes one link with the count.
- **End role dialog:** "They also have a home: House 4. It still opens the estate for them", with a link. It reads `RoleHolder.homes`. If that hasn't loaded, say we couldn't check. Company screens and answers don't change, and a company's scope can't read homes.

## Speed

Start from the short role and access tables, then make one pass over the estate's current links. Get ids and groups for all listed homes first. Read names only for the lines shown. No lookup per person.

Test with 1,000 homes and 5,000 people, all listed, beside four other estates. Target: 200 ms on a laptop for the list, the count and a check of 50. Record the real figures in the pull request. CI fails over one second, or if the plan repeats a scan for each person.

## History

`home.checked`, target the home, with the link ids covered. Screens don't get those ids.

## Tests

- **Criteria 1-5:** each former role; a colleague never chosen; the checker leaves and comes back; own home; batches by direct call; lives-here changes before and after a check.
- **Migration:** in `setup.ts`, apply to `0007`, add an added link, a changed link and one with no entry, then apply `0008`.
- **Database:** nobody can set who added or checked. The scope is cleared. Trigger order holds.
- **Access:** another estate, committee, staff, guard, resident, and a company's own scope.
- **Races:** every row above, with real parallel requests.
- **Privacy:** no answer links a resident to a company. History holds no names.
- **Gaps:** role lost and regained; company to individual manager with and without a gap; the 90-day edge.
- **E2E:** all states at 360 px. Move the old review tests here.

## Build order

1. **backend:** contract types, error codes, `homes.check`. Commit.
2. **Together:** **backend** does the migration and database tests, then queries, routes and speed. **frontend** builds screens against the types.
3. **frontend:** join up and e2e. Then tester, reviewer, security, ui-designer and one fix pass.

| Agent | Owns |
|---|---|
| backend | `packages/{domain,db,contracts}`, `apps/api`, `data-model.md`, `roles-and-permissions.md`, decisions 0019 (risks) and 0020. New: `packages/db/src/home-checks.ts`, `apps/api/src/home-check-routes.ts` |
| frontend | `apps/estate-admin`, `packages/ui-web`, `e2e`, `SCREENS.md`, `CHANGELOG.md`. New: `pages/homes-to-check.tsx` |

The coordinator applies `0008` to `vento_dev` only after the merge.

## Risks

- Replacing a company can list every home it added. At 50 a time, 1,000 homes take 20 requests.
- A home under another number, or a contact's wrong check, still gets through.
- The server tells the database who is acting, as it does for History.

## Settled by the coordinator

- Someone who lost a role before they were given a home is listed until checked, as criterion 1 says.
- **For PR 2:** a household member added by a resident must take who stands behind them from their main person. Otherwise their home would be listed at once.
