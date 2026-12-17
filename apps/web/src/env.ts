// Environment variables for the web app, validated once at start-up (imported by next.config.ts).
// Add every new variable here AND in the root .env.example.
import { createEnv, z } from "@xyratek/config/env";

export const env = createEnv({
  schema: {
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
    NEXT_PUBLIC_API_URL: z.url().optional(),
    // Where the server reaches the API. On the server this is the internal address (http://api:4000);
    // falls back to NEXT_PUBLIC_API_URL for local development.
    API_URL: z.url().optional(),
    // Sentry error reports from the browser and the Next.js server. Off unless set. Same DSN as the API.
    NEXT_PUBLIC_SENTRY_DSN: z.url().optional(),
    NEXT_PUBLIC_SENTRY_ENVIRONMENT: z.string().min(1).optional(),
    // ---------- sign-in (server only; optional at build time, required to sign in) ----------
    // The database Better Auth keeps users and sessions in. Same as the API's.
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\//, "must be a postgres:// or postgresql:// connection string")
      .optional(),
    // Signs session cookies. At least 32 random characters: openssl rand -hex 32
    BETTER_AUTH_SECRET: z.string().min(32, "must be at least 32 characters").optional(),
    // From Google Cloud console, OAuth client (docs/sign-in.md).
    GOOGLE_CLIENT_ID: z.string().min(10).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(10).optional(),
    // Local development without Google: skip sign-in and act as an admin of the sample workspace.
    // Must match the API's AUTH_DEV_BYPASS. Refused in production.
    AUTH_DEV_BYPASS: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    // Build time only: uploads browser source maps so errors show real file names. Optional.
    SENTRY_AUTH_TOKEN: z.string().min(1).optional(),
    SENTRY_ORG: z.string().min(1).optional(),
    SENTRY_PROJECT: z.string().min(1).optional(),
  },
  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || undefined,
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || undefined,
    API_URL: process.env.API_URL || undefined,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN || undefined,
    NEXT_PUBLIC_SENTRY_ENVIRONMENT: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || undefined,
    DATABASE_URL: process.env.DATABASE_URL || undefined,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || undefined,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || undefined,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || undefined,
    AUTH_DEV_BYPASS: process.env.AUTH_DEV_BYPASS || undefined,
    SENTRY_AUTH_TOKEN: process.env.SENTRY_AUTH_TOKEN || undefined,
    SENTRY_ORG: process.env.SENTRY_ORG || undefined,
    SENTRY_PROJECT: process.env.SENTRY_PROJECT || undefined,
  },
});

if (env.AUTH_DEV_BYPASS && env.NODE_ENV === "production") {
  throw new Error("AUTH_DEV_BYPASS must not be set in production.");
}
