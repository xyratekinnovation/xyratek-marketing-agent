// Worker process. Start error reporting and tracing first, so nothing runs unobserved.
import { Sentry } from "./sentry.js";
import { startTracing } from "./tracing.js";
import { createDb } from "@xyratek/db";
import { Queue, Worker } from "bullmq";
import { createFetcher } from "./crawler/fetch.js";
import { createGateway, redis } from "./connections.js";
import { env } from "./env.js";
import { logger } from "./logger.js";
import { crawlProcessor, systemProcessor } from "./processor.js";
import { DEFAULT_JOB_OPTIONS, QUEUE_PREFIX, QUEUES } from "./queues.js";

const tracing = startTracing();
const connection = redis();
const { db, close: closeDb } = createDb(env.DATABASE_URL, { max: env.WORKER_CONCURRENCY + 2 });
const gateway = createGateway(db, tracing.tracer);

const worker = new Worker(QUEUES.system, systemProcessor(gateway), {
  connection,
  prefix: QUEUE_PREFIX,
  concurrency: env.WORKER_CONCURRENCY,
});

// The crawler: a sweep every 5 minutes queues due brands. At most 6 brands a minute (each about 3 to 6 page reads).
const crawlQueue = new Queue(QUEUES.crawl, {
  connection,
  prefix: QUEUE_PREFIX,
  defaultJobOptions: DEFAULT_JOB_OPTIONS,
});
const crawlWorker = env.CRAWL_ENABLED
  ? new Worker(
      QUEUES.crawl,
      crawlProcessor({
        db,
        fetcher: createFetcher(),
        queue: crawlQueue,
        perSweep: env.CRAWL_PER_SWEEP,
        refreshDays: env.CRAWL_REFRESH_DAYS,
      }),
      { connection, prefix: QUEUE_PREFIX, concurrency: 2, limiter: { max: 6, duration: 60_000 } },
    )
  : null;
if (env.CRAWL_ENABLED) {
  await crawlQueue.upsertJobScheduler("crawl-sweep", { every: 5 * 60_000 }, { name: "crawl-sweep", data: {} });
} else {
  await crawlQueue.removeJobScheduler("crawl-sweep");
}

for (const w of [worker, crawlWorker]) {
  if (!w) continue;
  w.on("completed", (job) => logger.info({ queue: job.queueName, job: job.name, jobId: job.id }, "job completed"));
  w.on("failed", (job, err) => {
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
  w.on("error", (err) => {
    logger.error({ err }, "worker error");
    Sentry.captureException(err);
  });
}

logger.info(
  {
    queues: Object.values(QUEUES),
    crawler: env.CRAWL_ENABLED
      ? `on (${env.CRAWL_PER_SWEEP} per sweep, refresh every ${env.CRAWL_REFRESH_DAYS} days)`
      : "off",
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
  await crawlWorker?.close();
  await crawlQueue.close();
  await tracing.shutdown();
  await Sentry.close(2000);
  await closeDb();
  await connection.quit();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
