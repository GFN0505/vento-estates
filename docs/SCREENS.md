# Screens

Status: **planned**, **built** or **checked** (the ui-designer has reviewed it).

Every screen in both sites has the logo, and a light or dark choice at the bottom. Colours and type follow [brand](brand.md).

## Resident app (`apps/resident`)

For phones. Every screen has loading, error and offline states, works at 360 points and with text at twice the size, and follows the phone's light or dark setting. Coming back to the app, or getting internet again, loads the open home and the list of homes again. Shared parts are in `packages/ui-mobile`.

| Screen | Address | Who sees it | What it does | Status |
|---|---|---|---|---|
| Sign in | `/sign-in` | Anyone | Phone number, then a 6-digit code. People land here when their session ends | Built |
| Choose home | `/choose-home` | Signed in | Their homes, grouped by estate. One home, or the last one they chose, opens by itself. Says when some couldn't be loaded, and never treats those as lost. People land here if they lose a home, with a message that says who to ask, and whether their last change was saved if they had just made one | Built |
| Home | `/` | A home is open | The home, its estate, people the estate has added since they last looked, and their last day if they have one. Leads to My home, other homes and signing out | Built |
| My home | `/my-home` | A home is open | For an owner living there and the main tenant: everyone who lives there. They add and remove their own household and say who can answer gate requests. After a change with no clear answer, nothing else can be changed until **Check now** has loaded the home. Others see only their own link | Built |
| Add household member | `/add-household-member` | Owner living there, main tenant | Name and phone number. After a lost answer it loads the home and shows who is there before it offers Add again. Going back waits until the answer is in | Built |

## Estate admin (`apps/estate-admin`)

Inside an estate, every address starts with `/e/:estateId`. All screens have loading, error and offline states. Shared parts are in `packages/ui-web`.

| Screen | Address | Who sees it | What it does | Status |
|---|---|---|---|---|
| Sign in | `/sign-in` | Anyone | Phone number, then a 6-digit code | Built |
| Choose estate | `/estates` | Signed in | Every estate this person is linked to, then any company they are an admin of. People land here if they lose access to an estate or company | Checked |
| Overview | `/e/:estateId` | Contact, manager, committee | Number of homes and people, when the trial ends, homes to check (contact and manager), the management company (contact only), and the first steps for a new estate | Checked |
| Nothing for you here yet | `/e/:estateId` | Residents, staff, guards | Says so, and leads back to Choose estate | Built |
| Homes | `/homes` | Contact, manager, committee | Find a home by its name, owner or tenant. Archived homes are at the end | Built |
| Add homes | `/homes/add` | Manager | Paste one name on each line. Repeated names are listed and nothing is saved | Built |
| Homes to check | `/homes-to-check` | Contact, manager | Homes where someone lost manager access or their last role, or where the manager who added or last checked someone has stopped managing. Adding yourself doesn't list a home, but once listed it is checked alone, as is one with a former role. These ask first, an agreed exception to confirming only what ends access or moves money. The rest are ticked, up to 50 at a time. Ticks stay after opening a home, and after a refusal unless that home changed. What happened stays in a bar at the bottom. Opens from Overview and Review access | Built |
| Home | `/homes/:homeId` | Contact, manager, committee | People now and past people. The manager can cancel a move-out, change whether the owner lives there, rename and archive. The contact and manager can correct names | Built |
| Add person | `/homes/:homeId/add-person` | Manager | Owner, main tenant or household member. Asks first if the number is saved under another name | Built |
| Move out | `/homes/:homeId/move-out/:occupancyId` | Manager | End now, or at the end of a chosen day in Lagos. Says who else stops. Called "End ownership" for an owner who lives elsewhere | Built |
| People and roles | `/people` | Contact, manager, committee | Who has a role, and who is a manager for the company. End roles, which says if the person also has a home, and correct names. Only the company can end its own people's access | Checked |
| Add role | `/people/add-role` | Contact, manager | Only the roles this person may give | Built |
| History | `/history` | Contact, manager, committee | Every change, newest first | Checked |
| Management company | `/company` | Contact | Who it is and whom it has chosen. Replace it or end it. Empty: appoint one | Checked |
| Appoint or replace a company | `/company/change` | Contact | Type the company's code, then check its name, who loses access straight away and who stays. After a lost answer it looks at what was saved before offering anything again | Built |
| Review access | `/review-access` | Contact | Everyone with a role and the company here when it was given. End roles. Links to Homes to check with the count. Opens after appointing, replacing or ending | Checked |

A company's own addresses start with `/c/:companyId` and are only for its admins. Its other people use Choose estate.

| Screen | Address | Who sees it | What it does | Status |
|---|---|---|---|---|
| Estates (company) | `/c/:companyId` | Company admin | Estates that appointed the company, who can open each, and the code to give a contact | Checked |
| People (company) | `/people` | Company admin | Everyone in the company and the estates they can open. Remove people. Advises a second admin | Checked |
| Add company person | `/people/add` | Company admin | Name, phone number, and whether they are an admin. Then leads to their estates | Checked |
| Estates for a person | `/people/:memberId` | Company admin | Give or end access to each estate | Checked |

## Internal admin (`apps/internal-admin`)

For platform staff only, on its own server. Every screen that loads something has loading, error and offline states. Actions a role can't use are hidden, and the server refuses them too.

| Screen | Address | Who sees it | What it does | Status |
|---|---|---|---|---|
| Sign in | `/sign-in` | Anyone | Signs in with a passkey. Says so when the browser can't use one or the prompt was closed | Checked |
| Set up passkey | `/set-up-passkey#…` | Anyone with a link | Shows whose link it is, then saves a passkey. The link's secret leaves the address bar at once | Checked |
| Estates | `/estates` | All staff | Find an estate by name or state. Shows when each trial ends | Checked |
| Set up estate | `/estates/add` | Operations, admin | Details, then a review with the contact's phone number in large type. Back keeps what was typed. After a lost answer it says what was saved | Checked |
| Estate | `/estates/:estateId` | All staff | Trial, electricity switch and contact's name. Operations and admin can change them. Never shows homes, people or history | Checked |
| Companies | `/companies` | All staff | Find a management company by name or code. Never shows its people or estates | Checked |
| Add company | `/companies/add` | Operations, admin | Details, then a review with the first admin's phone number in large type. Back keeps what was typed. After a lost answer it says what was saved | Checked |
| Blocked numbers | `/blocked-numbers` | Operations, admin | Block or unblock a phone number. Never says whether it has an account | Checked |
| Settings | `/settings` | All staff | Default trial length and the electricity master switch. Only an admin can change them | Checked |
| Platform staff | `/staff` | Admin | Invite, change role, make a new link, replace a passkey, remove. A link is shown once, and leaving without copying it asks first. Nobody can change themselves | Checked |
| Activity | `/activity` | Admin | What every member of staff did, newest first | Checked |

See the [spec](specs/1b-people-and-admins.md).
