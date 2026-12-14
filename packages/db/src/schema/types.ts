import { customType } from "drizzle-orm/pg-core";

/** Case-insensitive text (PostgreSQL citext extension) for emails and domains. */
export const citext = customType<{ data: string }>({
  dataType: () => "citext",
});
