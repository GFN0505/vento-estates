import { parseArgs } from "node:util";
import { normalisePhone } from "@vento-estates/domain";
import { connect } from "./client.ts";
import { createEstate } from "./estates.ts";

// Stands in for the internal admin until stage 1b.
const usage = `pnpm estate:create --name "Palm Court" --state Lagos --type association \\
  --contact "Ada Obi" --phone 08031234567`;

const { values } = parseArgs({
  options: {
    name: { type: "string" },
    state: { type: "string" },
    type: { type: "string" },
    contact: { type: "string" },
    phone: { type: "string" },
  },
});
const url = process.env.PLATFORM_DATABASE_URL;
if (!url) throw new Error("Set PLATFORM_DATABASE_URL");
const phone = normalisePhone(values.phone ?? "");
const { name, state, type, contact } = values;
if (!name || !state || !contact || !phone || (type !== "association" && type !== "manager")) {
  console.error(`Missing or wrong details. Example:\n${usage}`);
  process.exit(1);
}
const { db, close } = connect(url, { max: 1 });
try {
  const { estateId } = await createEstate(db, {
    name,
    state,
    managementType: type,
    principal: { fullName: contact, phone },
  });
  console.log(`Created estate ${estateId}`);
} catch (error) {
  // The full error can hold the contact's name and phone number.
  const { code } = ((error as Error).cause ?? error) as { code?: string };
  console.error(`The estate was not created (${code ?? "unknown error"}).`);
  process.exitCode = 1;
} finally {
  await close();
}
