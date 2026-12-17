// Worker process. Start error reporting and tracing first, so nothing runs unobserved.
import { Sentry } from "./sentry.js";
import { startTracing } from "./tracing.js";
import { createDb } from "@xyratek/db";
import { Worker } from "bullmq";
import { createGateway, redis } from "./connections.js";
import { env } from "./env.js";
import { logger } from "./logger.js";
import { systemProcessor } from "./processor.js";
import { QUEUE_PREFIX, QUEUES } from "./queues.js";

const tracing = startTracing();
const connection = redis();
const { db, close: closeDb } = createDb(env.DATABASE_URL, { max: env.WORKER_CONCURRENCY + 2 });
const gateway = createGateway(db, tracing.tracer);

const worker = new Worker(QUEUES.system, systemProcessor(gateway), {
  connection,
  prefix: QUEUE_PREFIX,
  concurrency: env.WORKER_CONCURRENCY,
});

worker.on("completed", (job) => logger.info({ queue: job.queueName, job: job.name, jobId: job.id }, "job completed"));
worker.on("failed", (job, err) => {
  logger.warn(
    { queue: job?.queueName, job: job?.name, jobId: job?.id, attempt: job?.attemptsMade, err: err.message },
    "job failed",
  );
  // Report a job once, when it has given up: after its last attempt, or at once if it cannot succeed.
  const finalAttempt = !job || err.name === "UnrecoverableError" || job.attemptsMade >= (job.opts.attempts ?? 1);
  if (finalAttempt) {
    Sentry.captureException(err, { tags: { queue: job?.queueName, job: job?.name, jobId: job?.id } });
  }
});
worker.on("error", (err) => {
  logger.error({ err }, "worker error");
  Sentry.captureException(err);
});

logger.info(
  {
    queues: Object.values(QUEUES),
    concurrency: env.WORKER_CONCURRENCY,
    claude: env.ANTHROPIC_API_KEY ? "on" : "off (no ANTHROPIC_API_KEY)",
    gemini: env.GEMINI_API_KEY
      ? `on (${env.GEMINI_TIER} tier, max ${env.GEMINI_MAX_RPM}/min)`
      : "off (no GEMINI_API_KEY)",
    tracing: tracing.enabled ? "langfuse" : "off",
    monthlyBudgetUsd: env.MODEL_MONTHLY_BUDGET_USD,
  },
  "workers started",
);

// Finish running jobs, send waiting traces, then close connections.
let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "workers stopping");
  await worker.close();
  await tracing.shutdown();
  await Sentry.close(2000);
  await closeDb();
  await connection.quit();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
