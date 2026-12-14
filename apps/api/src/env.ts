// Environment variables for the API, validated once at start-up.
// Add every new variable here AND in the root .env.example.
import { createEnv, z } from "@xyratek/config/env";

// Load the repo-root .env when running locally. Variables already set (CI, the server) win.
try {
  process.loadEnvFile(new URL("../../../.env", import.meta.url));
} catch {
  // No .env file: rely on variables set in the environment.
}

export const env = createEnv({
  schema: {
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// or postgresql:// connection string"),
    // Browser origins allowed to call the API, comma-separated.
    CORS_ORIGINS: z
      .string()
      .default("http://localhost:3000")
      .transform((v) =>
        v
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    // Until sign-in (roadmap PR 8), development requests act on this workspace. Defaults to the seeded sample.
    DEV_WORKSPACE_ID: z.uuid().optional(),
  },
  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    API_PORT: process.env.API_PORT,
    DATABASE_URL: process.env.DATABASE_URL,
    CORS_ORIGINS: process.env.CORS_ORIGINS,
    LOG_LEVEL: process.env.LOG_LEVEL,
    DEV_WORKSPACE_ID: process.env.DEV_WORKSPACE_ID,
  },
});

export type Env = typeof env;
