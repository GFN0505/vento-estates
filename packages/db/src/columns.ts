import { customType, timestamp, uuid } from "drizzle-orm/pg-core";

// Column kinds that every table description uses.

export const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
export const time = (name: string) => timestamp(name, { withTimezone: true });
export const newId = () => uuid("id").primaryKey().defaultRandom();
export const createdAt = () => time("created_at").notNull().defaultNow();
