# 0016. Staff sign in with passkeys, on their own server

**Status:** Proposed. Owner to confirm  
**Date:** 1 January 2027

## Why this came up

Our staff can set up estates and block phone numbers, so a stolen staff sign-in would matter more than a resident's. SMS codes can be intercepted.

## Decision

Staff sign in with a passkey on their own site. It talks to its own server process, with its own database login. The estate API never holds that login, and the staff server never holds the API's. In production each refuses to start if it is given the other's.

- An admin sends a new colleague a link that works once, for 24 hours. It sets up their one passkey.
- Sessions last 8 hours and using the site doesn't extend them. They work only while that passkey is still theirs.
- Nobody can change their own role, link or passkey, or remove themselves. So an admin always remains. A database trigger enforces it too.
- When an admin is removed, stops being one, or gets a new link for a lost device, unused links they made are cancelled. Otherwise they, or whoever has the device, could come back through one.
- A command on our server invites the first admin. It refuses while any admin has a passkey, unless it is told that every admin has lost their device. Then it cancels all admins' passkeys and every unused link. It is logged.

## What follows from it

- **Hard to reverse:** a passkey belongs to the site's host name. If the name changes, every passkey stops working. Choose the production name before inviting anyone.
- A lost device always needs another admin, so keep at least two.
- Whoever holds the platform database password can make themselves an admin with the command. They could already do as much with the password alone.

## What we turned down

- **Passwords or SMS codes for staff:** both can be tricked out of someone. A passkey works only on the real site.
- **One server for everyone:** a fault in the public API could then reach every estate's account.
- **Several passkeys each:** more to manage and to forget to cancel.
