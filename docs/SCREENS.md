# Screens

Status: **planned**, **built** or **checked** (the ui-designer has reviewed it).

## Estate admin (`apps/estate-admin`)

Inside an estate, every address starts with `/e/:estateId`. All screens have loading, error and offline states. Shared parts are in `packages/ui-web`.

| Screen | Address | Who sees it | What it does | Status |
|---|---|---|---|---|
| Sign in | `/sign-in` | Anyone | Phone number, then a 6-digit code | Built |
| Choose estate | `/estates` | Signed in | Every estate this person is linked to. People land here if they lose access | Built |
| Overview | `/e/:estateId` | Contact, manager, committee | Number of homes and people, and the first steps for a new estate | Built |
| Nothing for you here yet | `/e/:estateId` | Residents, staff, guards | Says so, and leads back to Choose estate | Built |
| Homes | `/homes` | Contact, manager, committee | Find a home by its name, owner or tenant. Archived homes are at the end | Built |
| Add homes | `/homes/add` | Manager | Paste one name on each line. Repeated names are listed and nothing is saved | Built |
| Home | `/homes/:homeId` | Contact, manager, committee | People now and past people. The manager can cancel a move-out, change whether the owner lives there, rename and archive. The contact and manager can correct names | Built |
| Add person | `/homes/:homeId/add-person` | Manager | Owner, main tenant or household member. Asks first if the number is saved under another name | Built |
| Move out | `/homes/:homeId/move-out/:occupancyId` | Manager | End now, or at the end of a chosen day in Lagos. Says who else stops. Called "End ownership" for an owner who lives elsewhere | Built |
| People and roles | `/people` | Contact, manager, committee | Who has a role. End roles and correct names | Built |
| Add role | `/people/add-role` | Contact, manager | Only the roles this person may give | Built |
| History | `/history` | Contact, manager, committee | Every change, newest first | Built |

Planned: trial end date on Overview (1b part 2); Management company, Review access, Company estates and Company people (1b part 3).

## Internal admin

Planned for 1b parts 2 and 3. See the [spec](specs/1b-people-and-admins.md).
