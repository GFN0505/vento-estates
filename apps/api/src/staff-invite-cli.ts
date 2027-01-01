import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { loadStaffEnv } from "@vento-estates/config";
import { inviteStaffBody } from "@vento-estates/contracts";
import { connect, inviteAdminByCommand } from "@vento-estates/db";
import { newStaffLink } from "./staff-link.ts";

// Invites the first admin, or a new one when nobody can sign in. Admins invite everyone else on
// the internal admin site.
const usage = `pnpm staff:invite --name "Ada Obi"
Add --lost-passkeys only if every admin has lost their device. It cancels all their passkeys.`;

const { values } = parseArgs({
  options: { name: { type: "string" }, "lost-passkeys": { type: "boolean", default: false } },
});
const person = inviteStaffBody.safeParse({
  id: randomUUID(),
  fullName: values.name,
  role: "admin",
});
if (!person.success) {
  console.error(`Give the admin's name. Example:\n${usage}`);
  process.exit(1);
}
const env = loadStaffEnv(process.env);
const { db, close } = connect(env.PLATFORM_DATABASE_URL, { max: 1 });
try {
  const { link, inviteHash } = newStaffLink(env.STAFF_ORIGIN);
  const invited = await inviteAdminByCommand(db, {
    ...person.data,
    inviteHash,
    lostPasskeys: values["lost-passkeys"],
  });
  if (invited) {
    console.log(`Open this link within 24 hours. It works once.\n${link}`);
  } else {
    console.error(
      "An admin already has a passkey, so ask them for a link. If every admin has lost their " +
        "device, run this again with --lost-passkeys.",
    );
    process.exitCode = 1;
  }
} catch (error) {
  // The full error can hold the name and the hash of the link.
  const { code } = ((error as Error).cause ?? error) as { code?: string };
  console.error(`Nobody was invited (${code ?? "unknown error"}).`);
  process.exitCode = 1;
} finally {
  await close();
}
