// Applies every pending migration in ./drizzle. Run with: pnpm db:migrate
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { fileURLToPath } from "node:url";
import { createDb } from "./client.js";
import { env } from "./env.js";

const { db, close } = createDb(env.DATABASE_URL, { max: 1 });
try {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  console.warn("Migrations applied.");
} finally {
  await close();
}
