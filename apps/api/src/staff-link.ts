import { hashToken, newSessionToken } from "./secrets.ts";

/**
 * A one-use link to set up a passkey. Browsers never send the part after "#", so the token stays
 * out of server logs, and a chat app's preview can't use it up. We keep only its hash.
 */
export function newStaffLink(origin: string) {
  const token = newSessionToken();
  return { link: `${origin}/set-up-passkey#${token}`, inviteHash: hashToken(token) };
}
