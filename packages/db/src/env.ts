// Environment for database scripts and anything that opens a database connection.
import { createEnv, z } from "@xyratek/config/env";

// Scripts run from packages/db, so load the repo-root .env if there is one.
// Variables already set (for example in CI) are not overwritten.
try {
  process.loadEnvFile(new URL("../../../.env", import.meta.url));
} catch {
  // No .env file: rely on variables set in the environment.
}

export const env = createEnv({
  schema: {
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// or postgresql:// connection string"),
  },
  runtimeEnv: { DATABASE_URL: process.env.DATABASE_URL },
});
