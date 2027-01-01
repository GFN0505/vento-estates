import { migrate } from "./migrate.ts";

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) throw new Error("Set MIGRATION_DATABASE_URL");
const applied = await migrate(url);
console.log(applied.length ? `Applied ${applied.join(", ")}` : "Nothing new to apply");
