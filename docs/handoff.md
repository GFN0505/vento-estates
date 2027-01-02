# Handoff

Updated at the end of each session. Last updated 2 January 2027.

## Finished

- **Stage 1a:** sign-in, estates, roles, isolation and the audit log.
- **Stage 1b, part 1:** homes, owners, tenants and households, moving out, roles, history, and the estate admin site.
- **Stage 1b, part 2:** our internal admin. Staff passkeys and invites, setting up an estate, trial dates, electricity switches, blocked numbers, correcting an owner contact's name, and a record of which member of staff did what. Platform staff can't read homes, people, roles or estate history.
- **Stage 1b, part 3:** management companies. Our staff add a company with its first admin. An estate's contact appoints, replaces or ends it with a code, then reviews who still has access. The company's admins add people and choose who opens each estate. See [decision 0019](decisions/0019-how-a-company-reaches-an-estate.md).
- **Name and brand:** the product is now Vento Living, with the shared Vento look and dark mode on both admin sites. See [brand](brand.md) and [decision 0018](decisions/0018-name-and-brand.md).

Stage 1b is complete.

- **Stage 2a, part 1:** homes to check. The contact and managers see homes left by former role holders, and homes added by someone who has stopped managing. Every home link records who stands behind it. See the [spec](specs/2a-online-gate.md), approved by the owner, and [decision 0020](decisions/0020-who-stands-behind-a-home.md).

- **Stage 2a, part 2, server rules:** a resident can see their homes, and an owner living there or a tenant can add and remove their own household and say who answers gate requests. See [decision 0021](decisions/0021-what-a-home-lets-a-resident-do.md).

- **Stage 2a, part 2, the resident app:** sign in, choose a home, see who lives there, add and remove household members, and choose who will answer gate requests. Built with Expo for Android and iPhone. Run on a virtual Android phone only. Setting it up is in the [runbook](RUNBOOK.md), and every screen is in [screens](SCREENS.md).

## Next

**Stage 2a, part 3: passes and the visitor page.** Follow the [spec](specs/2a-online-gate.md). It touches the gate, permissions and personal data, so use the high-risk steps: an architect's plan first, then the owner's approval. Start with this message:

> Read `CLAUDE.md`, `docs/handoff.md` and `docs/specs/2a-online-gate.md`. Plan stage 2a, part 3, passes and the visitor page. Show me the plan before you build.

Know before you start:

- **After any lost or unclear answer, load the home again** and show who is in it before offering Add. A late or repeated add is a new add, so a corrected number could leave two people in the home. The app does this in `open-home.ts`. Passes need the same care.
- The list of homes can be `incomplete`. Never read a missing home as lost access then.
- `no_estate_access` and `no_home_access` both mean that they have lost the home.
- A form must send what its fields show now, not what they showed when the screen was last drawn. Keep the latest text in a ref, as Add household member does.
- Anything saved on the phone goes through the session, so a slow write can't outlive the person who signed out.
- Names may run right to left. Put them through `isolate()` when they sit beside other text, and never send those marks to the server.
- Native library versions must match `expo/bundledNativeModules.json`. Set `JAVA_HOME` and `GRADLE_USER_HOME` for every Gradle command, as the runbook says, or Gradle downloads itself again.
- Every estate request shares a lock on its estate, and waits up to four seconds while the company is being changed. Keep requests short.
- A new estate table must be hidden from a company's own view as well. The isolation tests fail until it is. See [data model](data-model.md).
- `0001` to `0009` are applied. Never edit them.

`draft/stage-1b` is an old local draft. Nobody reviewed it. Don't merge it.

## Waiting for the owner

- **Who stands behind a home:** decision 0020.
- **What a home lets a resident do:** decision 0021. Two choices were made for you: a resident can add back someone a manager removed, and an owner and a tenant each remove only their own household.
- **The confirmation rule:** the design rules ask for confirmation only when something ends access or moves money. Checking a home by itself also asks. Should the design-system skill list that exception?
- **The resident app:** whether to add **Sign out on all phones** for a lost phone, and whether to rename **My home** to **Who lives here**. The app icon is still Expo's own. The final app ID must be settled before the first store release.
- **For 2a parts 6 and 7:** a Google Firebase project, a paid Apple Developer account for iPhones, test phones, and a way to get sign-in codes to them.

- **Rescue command:** `--lost-passkeys` lets whoever holds the platform database password replace every admin's passkey, if the only admin loses their device. It is logged.
- **Staff sign-in and what staff can reach:** decisions 0016 and 0017.
- **The internal admin's web address,** before anyone is invited in production. Passkeys are tied to it.
- **How a company reaches an estate:** decision 0019. It includes three choices made for you: the contact can end a company without naming a new one, our staff can't add an admin to an existing company, and a company's people act only as managers for now.
- **Two small ideas from the design check, not built:** warn when an estate with the same name and state exists, and show the estate site's address after set-up.
- **A planned trial length can't be cancelled,** only replaced by another one for the same date.
- One owner and one main tenant per home: [decision 0015](decisions/0015-one-owner-one-tenant.md).
- On GitHub: turn on secret scanning and push protection, and a rule that `main` needs a pull request and a passing check.
- **The name:** check "Vento Living" in both app stores, as a web address and as a trademark in Nigeria, before launch.

## Needed before a pilot

- An SMS provider, a host, backups and the other steps in the [runbook](RUNBOOK.md).
- At least two admins with passkeys.
- For the resident app: a private signing key kept outside the repository, release builds made away from a personal computer, our own icon and opening screen, and names and numbers hidden in the phone's list of recent apps. Test builds use a debug key, so never give one to a resident.
- A way for a resident to end the session on a lost phone. Until then, our staff can block the number.
- Alerts on unusual sign-in activity. [Decision 0014](decisions/0014-sign-in-and-sessions.md) explains the risk that remains. Our staff can now block a number.
- More limits on requests. Each person now has at most 6 running and 20 waiting, in each server process ([decision 0021](decisions/0021-what-a-home-lets-a-resident-do.md)). Still missing: a limit on how many a person sends in a minute, one that several servers share, and one for people who aren't signed in, beyond the limits on sign-in codes. Several people together can still use up the connections.

## Small things left as they are

- **Resident app:** if a name, Enter and a number arrive faster than a person types, digits can swap or land in the name. It happened with scripted keys, never with the on-screen keyboard. React Native leaves moving between fields to JavaScript, so a real fix needs native code. Try it on real phones.
- **Resident app:** signing out with no internet clears the phone, but the server's session lasts until it expires.
- With very large text on a phone, the estate's name runs under **Sign out** in the header.
- The log line for a slow query has no request id, so it can't be matched to a person's report.

- Blocking then unblocking a number nobody uses creates an account with no estate. That person could then sign in to an empty list.
- Repeating an estate set-up after the estate renamed itself says it was set up with other details. Nothing is saved wrongly.
- Two companies can have the same name. The contact is told to get the code from the company itself. Our Add company screen doesn't warn about it.
- A company's own changes, such as adding a person, are kept on its records. No screen shows them yet.
- Lists of a company's estates and people have no search box.

## Not tested

- **Resident app:** a real phone, an iPhone, TalkBack read aloud, and a signed-in release build. The messages after a lost answer are tested with a stand-in server, and only some were seen on the virtual phone.
- Whether adding a number gives it away over a real network. On one computer, two people adding it at once could no longer tell.
- Real phones, screen readers, and a real fingerprint, face or security key prompt. Passkeys were tested with software ones in Chromium.
- The signed-in internal admin in Firefox and Safari. The estate admin's browser tests passed once in Firefox and in Safari's engine (WebKit) on 1 January 2027. CI runs them in Chromium only.
- A replacement under real load with several servers. The waiting rules were tested on one server with many requests at once.
- 1,000 homes on screen, a real SMS provider, a production proxy, and access ending at a real midnight (tested with set times instead).
