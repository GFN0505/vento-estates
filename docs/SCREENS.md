# Screens

Status: **planned**, **built** or **checked** (the ui-designer has reviewed it).

Every screen in both sites has the logo, and a light or dark choice at the bottom. Colours and type follow [brand](brand.md).

## Estate admin (`apps/estate-admin`)

Inside an estate, every address starts with `/e/:estateId`. All screens have loading, error and offline states. Shared parts are in `packages/ui-web`.

| Screen | Address | Who sees it | What it does | Status |
|---|---|---|---|---|
| Sign in | `/sign-in` | Anyone | Phone number, then a 6-digit code | Built |
| Choose estate | `/estates` | Signed in | Every estate this person is linked to. People land here if they lose access | Built |
| Overview | `/e/:estateId` | Contact, manager, committee | Number of homes and people, when the trial ends, and the first steps for a new estate | Built |
| Nothing for you here yet | `/e/:estateId` | Residents, staff, guards | Says so, and leads back to Choose estate | Built |
| Homes | `/homes` | Contact, manager, committee | Find a home by its name, owner or tenant. Archived homes are at the end | Built |
| Add homes | `/homes/add` | Manager | Paste one name on each line. Repeated names are listed and nothing is saved | Built |
| Home | `/homes/:homeId` | Contact, manager, committee | People now and past people. The manager can cancel a move-out, change whether the owner lives there, rename and archive. The contact and manager can correct names | Built |
| Add person | `/homes/:homeId/add-person` | Manager | Owner, main tenant or household member. Asks first if the number is saved under another name | Built |
| Move out | `/homes/:homeId/move-out/:occupancyId` | Manager | End now, or at the end of a chosen day in Lagos. Says who else stops. Called "End ownership" for an owner who lives elsewhere | Built |
| People and roles | `/people` | Contact, manager, committee | Who has a role. End roles and correct names | Built |
| Add role | `/people/add-role` | Contact, manager | Only the roles this person may give | Built |
| History | `/history` | Contact, manager, committee | Every change, newest first | Built |

Planned: Management company, Review access, Company estates and Company people (1b part 3).

## Internal admin (`apps/internal-admin`)

For platform staff only, on its own server. Every screen that loads something has loading, error and offline states. Actions a role can't use are hidden, and the server refuses them too.

| Screen | Address | Who sees it | What it does | Status |
|---|---|---|---|---|
| Sign in | `/sign-in` | Anyone | Signs in with a passkey. Says so when the browser can't use one or the prompt was closed | Checked |
| Set up passkey | `/set-up-passkey#…` | Anyone with a link | Shows whose link it is, then saves a passkey. The link's secret leaves the address bar at once | Checked |
| Estates | `/estates` | All staff | Find an estate by name or state. Shows when each trial ends | Checked |
| Set up estate | `/estates/add` | Operations, admin | Details, then a review with the contact's phone number in large type. Back keeps what was typed. After a lost answer it says what was saved | Checked |
| Estate | `/estates/:estateId` | All staff | Trial, electricity switch and contact's name. Operations and admin can change them. Never shows homes, people or history | Checked |
| Blocked numbers | `/blocked-numbers` | Operations, admin | Block or unblock a phone number. Never says whether it has an account | Checked |
| Settings | `/settings` | All staff | Default trial length and the electricity master switch. Only an admin can change them | Checked |
| Platform staff | `/staff` | Admin | Invite, change role, make a new link, replace a passkey, remove. A link is shown once, and leaving without copying it asks first. Nobody can change themselves | Checked |
| Activity | `/activity` | Admin | What every member of staff did, newest first | Checked |

Planned: Companies and Add company (1b part 3). See the [spec](specs/1b-people-and-admins.md).
