// Test environment: the database tests use the repo-root .env, like packages/db.
import { createEnv, z } from "@xyratek/config/env";

try {
  process.loadEnvFile(new URL("../../../.env", import.meta.url));
} catch {
  // No .env file: rely on variables set in the environment.
}

export const env = createEnv({
  schema: { DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//) },
  runtimeEnv: { DATABASE_URL: process.env.DATABASE_URL },
});
