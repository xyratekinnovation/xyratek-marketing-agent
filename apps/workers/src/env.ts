// Environment variables for the workers, validated once at start-up.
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
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// or postgresql:// connection string"),
    REDIS_URL: z.string().regex(/^rediss?:\/\//, "must be a redis:// or rediss:// connection string"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    // How many jobs one worker process runs at once.
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(2),
    // Claude API key. Without it, model calls are refused (and recorded as refused).
    ANTHROPIC_API_KEY: z.string().startsWith("sk-ant-").optional(),
    // Gemini API key from Google AI Studio. Without it, "bulk" calls go to Claude Haiku instead.
    GEMINI_API_KEY: z.string().min(10).optional(),
    // "free": $0, but Google may use inputs to improve its products, so personal data never goes there.
    // "paid": billed (needs billing on the Google project), not used for training.
    GEMINI_TIER: z.enum(["free", "paid"]).default("free"),
    // Stay under this many Gemini requests per minute. Check your project's limit in Google AI Studio.
    GEMINI_MAX_RPM: z.coerce.number().int().min(1).max(10_000).default(10),
    // Spend limit per workspace per calendar month, in US dollars, across all model calls.
    MODEL_MONTHLY_BUDGET_USD: z.coerce.number().min(0).default(5),
    // Langfuse tracing. Off unless both keys are set.
    LANGFUSE_PUBLIC_KEY: z.string().startsWith("pk-lf-").optional(),
    LANGFUSE_SECRET_KEY: z.string().startsWith("sk-lf-").optional(),
    LANGFUSE_BASE_URL: z.url().default("https://cloud.langfuse.com"),
    // The store crawler: reads brands' public websites. "false" stops it (for example on a laptop).
    CRAWL_ENABLED: z
      .enum(["true", "false"])
      .default("true")
      .transform((v) => v === "true"),
    // Brands queued per sweep (every 5 minutes), across all workspaces.
    CRAWL_PER_SWEEP: z.coerce.number().int().min(1).max(500).default(20),
    // Read each website again after this many days.
    CRAWL_REFRESH_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    // The research agent: brands researched per sweep (every 10 minutes). Runs only when an AI key is set.
    RESEARCH_PER_SWEEP: z.coerce.number().int().min(0).max(200).default(5),
    // Lead scoring: brands scored per sweep (every 10 minutes). Works without AI (rules only).
    SCORE_PER_SWEEP: z.coerce.number().int().min(0).max(500).default(20),
    DRAFT_PER_SWEEP: z.coerce.number().int().min(0).max(100).default(30),
    // Sending (PR 23). Off unless GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and MAILBOX_TOKEN_KEY are set.
    SENDING_ENABLED: z
      .enum(["true", "false"])
      .default("true")
      .transform((v) => v === "true"),
    // First emails the workspace (and each mailbox) may send in 24 hours.
    SENDING_DAILY_LIMIT: z.coerce.number().int().min(1).max(500).default(15),
    // Minutes between two emails from the same mailbox.
    SEND_GAP_MINUTES: z.coerce.number().int().min(1).max(120).default(4),
    // The mailbox OAuth client (see docs/sending.md), to refresh each mailbox's access.
    GMAIL_CLIENT_ID: z.string().min(10).optional(),
    GMAIL_CLIENT_SECRET: z.string().min(10).optional(),
    MAILBOX_TOKEN_KEY: z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 random bytes, base64 encoded")
      .optional(),
    // Until sign-in (PR 8), jobs started from the command line act on this workspace (default: the seeded sample).
    DEV_WORKSPACE_ID: z.uuid().optional(),
    // Sentry error reports. Off unless set. One DSN serves the web app, API and workers.
    SENTRY_DSN: z.url().optional(),
    SENTRY_ENVIRONMENT: z.string().min(1).optional(),
    // Usually the git commit, set by the deploy, so errors show which version they came from.
    SENTRY_RELEASE: z.string().min(1).optional(),
  },
  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    REDIS_URL: process.env.REDIS_URL,
    LOG_LEVEL: process.env.LOG_LEVEL,
    WORKER_CONCURRENCY: process.env.WORKER_CONCURRENCY,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || undefined,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
    GEMINI_TIER: process.env.GEMINI_TIER || undefined,
    GEMINI_MAX_RPM: process.env.GEMINI_MAX_RPM || undefined,
    MODEL_MONTHLY_BUDGET_USD: process.env.MODEL_MONTHLY_BUDGET_USD,
    LANGFUSE_PUBLIC_KEY: process.env.LANGFUSE_PUBLIC_KEY || undefined,
    LANGFUSE_SECRET_KEY: process.env.LANGFUSE_SECRET_KEY || undefined,
    LANGFUSE_BASE_URL: process.env.LANGFUSE_BASE_URL || undefined,
    CRAWL_ENABLED: process.env.CRAWL_ENABLED || undefined,
    CRAWL_PER_SWEEP: process.env.CRAWL_PER_SWEEP || undefined,
    CRAWL_REFRESH_DAYS: process.env.CRAWL_REFRESH_DAYS || undefined,
    RESEARCH_PER_SWEEP: process.env.RESEARCH_PER_SWEEP || undefined,
    SCORE_PER_SWEEP: process.env.SCORE_PER_SWEEP || undefined,
    DRAFT_PER_SWEEP: process.env.DRAFT_PER_SWEEP || undefined,
    SENDING_ENABLED: process.env.SENDING_ENABLED || undefined,
    SENDING_DAILY_LIMIT: process.env.SENDING_DAILY_LIMIT || undefined,
    SEND_GAP_MINUTES: process.env.SEND_GAP_MINUTES || undefined,
    GMAIL_CLIENT_ID: process.env.GMAIL_CLIENT_ID || undefined,
    GMAIL_CLIENT_SECRET: process.env.GMAIL_CLIENT_SECRET || undefined,
    MAILBOX_TOKEN_KEY: process.env.MAILBOX_TOKEN_KEY || undefined,
    DEV_WORKSPACE_ID: process.env.DEV_WORKSPACE_ID || undefined,
    SENTRY_DSN: process.env.SENTRY_DSN || undefined,
    SENTRY_ENVIRONMENT: process.env.SENTRY_ENVIRONMENT || undefined,
    SENTRY_RELEASE: process.env.SENTRY_RELEASE || undefined,
  },
});
