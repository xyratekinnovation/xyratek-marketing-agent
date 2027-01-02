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
    // The monthly AI spend limit per workspace (the workers enforce it); shown in the agent console.
    MODEL_MONTHLY_BUDGET_USD: z.coerce.number().min(0).default(5),
    SENDING_DAILY_LIMIT: z.coerce.number().int().min(1).max(500).default(15),
    // A separate Google OAuth client, in its own Google Cloud project set to "Internal" (your Workspace only),
    // used only to connect sending mailboxes. Not the sign-in client: that one must stay External. See docs/sending.md.
    GMAIL_CLIENT_ID: z.string().min(10).optional(),
    GMAIL_CLIENT_SECRET: z.string().min(10).optional(),
    // 32 random bytes, base64: encrypts mailbox tokens in the database. Without it, mailboxes cannot be connected.
    MAILBOX_TOKEN_KEY: z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 random bytes, base64 encoded")
      .optional(),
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
    // Local development without Google sign-in: requests with no session act as an admin of
    // DEV_WORKSPACE_ID (the seeded sample by default). Refused in production.
    AUTH_DEV_BYPASS: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    DEV_WORKSPACE_ID: z.uuid().optional(),
    // Sentry error reports. Off unless set. One DSN serves the web app, API and workers.
    SENTRY_DSN: z.url().optional(),
    SENTRY_ENVIRONMENT: z.string().min(1).optional(),
    // Usually the git commit, set by the deploy, so errors show which version they came from.
    SENTRY_RELEASE: z.string().min(1).optional(),
  },
  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    API_PORT: process.env.API_PORT,
    DATABASE_URL: process.env.DATABASE_URL,
    MODEL_MONTHLY_BUDGET_USD: process.env.MODEL_MONTHLY_BUDGET_USD,
    SENDING_DAILY_LIMIT: process.env.SENDING_DAILY_LIMIT,
    GMAIL_CLIENT_ID: process.env.GMAIL_CLIENT_ID || undefined,
    GMAIL_CLIENT_SECRET: process.env.GMAIL_CLIENT_SECRET || undefined,
    MAILBOX_TOKEN_KEY: process.env.MAILBOX_TOKEN_KEY || undefined,
    CORS_ORIGINS: process.env.CORS_ORIGINS,
    LOG_LEVEL: process.env.LOG_LEVEL,
    AUTH_DEV_BYPASS: process.env.AUTH_DEV_BYPASS || undefined,
    DEV_WORKSPACE_ID: process.env.DEV_WORKSPACE_ID || undefined,
    SENTRY_DSN: process.env.SENTRY_DSN || undefined,
    SENTRY_ENVIRONMENT: process.env.SENTRY_ENVIRONMENT || undefined,
    SENTRY_RELEASE: process.env.SENTRY_RELEASE || undefined,
  },
});

export type Env = typeof env;

if (env.AUTH_DEV_BYPASS && env.NODE_ENV === "production") {
  throw new Error("AUTH_DEV_BYPASS must not be set in production.");
}
