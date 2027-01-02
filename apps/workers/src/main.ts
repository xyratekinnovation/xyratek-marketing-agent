// Worker process. Start error reporting and tracing first, so nothing runs unobserved.
import { Sentry } from "./sentry.js";
import { startTracing } from "./tracing.js";
import { createDb } from "@xyratek/db";
import { Queue, Worker } from "bullmq";
import { createFetcher } from "./crawler/fetch.js";
import { createGateway, redis } from "./connections.js";
import { env } from "./env.js";
import { logger } from "./logger.js";
import { agentsProcessor, sendingProcessor, crawlProcessor, systemProcessor } from "./processor.js";
import { DEFAULT_JOB_OPTIONS, QUEUE_PREFIX, QUEUES } from "./queues.js";
import { GmailTransport } from "./sending/gmail.js";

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

// Agents: research needs an AI key (free Gemini, or Claude Haiku as fallback); scoring and the strategist work
// without one, from the rules alone. One job at a time keeps within the free Gemini rate. The strategist always
// runs: people wait for it on the campaign page.
const aiConfigured = Boolean(env.GEMINI_API_KEY || env.ANTHROPIC_API_KEY);
const agentsQueue = new Queue(QUEUES.agents, {
  connection,
  prefix: QUEUE_PREFIX,
  defaultJobOptions: DEFAULT_JOB_OPTIONS,
});
const researchOn = env.CRAWL_ENABLED && aiConfigured && env.RESEARCH_PER_SWEEP > 0;
const scoringOn = env.CRAWL_ENABLED && env.SCORE_PER_SWEEP > 0;
const agentsWorker = new Worker(
  QUEUES.agents,
  agentsProcessor({
    db,
    gateway: aiConfigured ? gateway : null,
    fetcher: createFetcher(),
    queue: agentsQueue,
    perSweep: env.RESEARCH_PER_SWEEP,
    scorePerSweep: env.SCORE_PER_SWEEP,
    draftPerSweep: env.DRAFT_PER_SWEEP,
  }),
  { connection, prefix: QUEUE_PREFIX, concurrency: 1 },
);
for (const [name, on] of [
  ["research-sweep", researchOn],
  ["score-sweep", scoringOn],
] as const) {
  if (on) await agentsQueue.upsertJobScheduler(name, { every: 10 * 60_000 }, { name, data: {} });
  else await agentsQueue.removeJobScheduler(name);
}
await agentsQueue.upsertJobScheduler("plan-sweep", { every: 60_000 }, { name: "plan-sweep", data: {} });
if (env.DRAFT_PER_SWEEP > 0) {
  await agentsQueue.upsertJobScheduler("draft-sweep", { every: 2 * 60_000 }, { name: "draft-sweep", data: {} });
} else await agentsQueue.removeJobScheduler("draft-sweep");

// Sending: needs the Google client (to refresh each mailbox's access) and MAILBOX_TOKEN_KEY (to read it).
const sendingQueue = new Queue(QUEUES.sending, {
  connection,
  prefix: QUEUE_PREFIX,
  // A sweep that fails is simply run again a minute later.
  defaultJobOptions: { ...DEFAULT_JOB_OPTIONS, attempts: 1 },
});
const sendingOn = Boolean(
  env.SENDING_ENABLED && env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.MAILBOX_TOKEN_KEY,
);
const sendingWorker = sendingOn
  ? new Worker(
      QUEUES.sending,
      sendingProcessor({
        db,
        transport: new GmailTransport(env.GMAIL_CLIENT_ID!, env.GMAIL_CLIENT_SECRET!),
        opts: {
          dailyLimit: env.SENDING_DAILY_LIMIT,
          gapMinutes: env.SEND_GAP_MINUTES,
          tokenKey: env.MAILBOX_TOKEN_KEY!,
        },
      }),
      { connection, prefix: QUEUE_PREFIX, concurrency: 1 },
    )
  : null;
for (const [name, every] of [
  ["send-sweep", 60_000],
  ["inbox-sweep", 5 * 60_000],
] as const) {
  if (sendingOn) await sendingQueue.upsertJobScheduler(name, { every }, { name, data: {} });
  else await sendingQueue.removeJobScheduler(name);
}

for (const w of [worker, crawlWorker, agentsWorker, sendingWorker]) {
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
    research: researchOn ? `on (${env.RESEARCH_PER_SWEEP} per sweep)` : aiConfigured ? "off" : "off (no AI key)",
    scoring: scoringOn
      ? `on (${env.SCORE_PER_SWEEP} per sweep, ${aiConfigured ? "rules and AI" : "rules only"})`
      : "off",
    strategist: aiConfigured ? "on (rules and AI)" : "on (rules only)",
    drafting: env.DRAFT_PER_SWEEP > 0 ? (aiConfigured ? "on (AI, template fallback)" : "on (template only)") : "off",
    sending: sendingOn
      ? `on (up to ${env.SENDING_DAILY_LIMIT} first emails a day, ${env.SEND_GAP_MINUTES} minutes apart; replies read every 5 minutes)`
      : env.SENDING_ENABLED
        ? "off (set GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and MAILBOX_TOKEN_KEY)"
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
  await agentsWorker.close();
  await agentsQueue.close();
  await sendingWorker?.close();
  await sendingQueue.close();
  await tracing.shutdown();
  await Sentry.close(2000);
  await closeDb();
  await connection.quit();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
