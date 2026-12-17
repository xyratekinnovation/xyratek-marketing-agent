// Sends one model-smoke-test job per model role and waits for the running worker to finish them.
// Usage: start the workers (pnpm dev), then run `pnpm smoke` in another terminal.
import { SAMPLE_WORKSPACE_ID } from "@xyratek/db";
import { Queue, QueueEvents } from "bullmq";
import { redis } from "./connections.js";
import { env } from "./env.js";
import { DEFAULT_JOB_OPTIONS, type JobTypes, QUEUE_PREFIX, QUEUES } from "./queues.js";

type Smoke = JobTypes["model-smoke-test"];

const connection = redis();
const eventsConnection = redis();
const queue = new Queue(QUEUES.system, { connection, prefix: QUEUE_PREFIX });
const events = new QueueEvents(QUEUES.system, { connection: eventsConnection, prefix: QUEUE_PREFIX });

const ROLES = [
  { role: "fast", label: "fast (Claude Haiku)" },
  { role: "bulk", label: "bulk (free Gemini, Claude as fallback)" },
] as const;

let failures = 0;
let skipped = 0;
try {
  await events.waitUntilReady();
  for (const { role, label } of ROLES) {
    const data: Smoke["data"] = { workspaceId: env.DEV_WORKSPACE_ID ?? SAMPLE_WORKSPACE_ID, role };
    const job = await queue.add("model-smoke-test", data, { ...DEFAULT_JOB_OPTIONS, attempts: 1 });
    try {
      const result = (await job.waitUntilFinished(events, 60_000)) as Smoke["result"];
      if (result.skipped) {
        skipped++;
        console.warn(`${label}: skipped. ${result.reason}`);
        continue;
      }
      console.warn(
        `${label}: "${result.text}" from ${result.provider} ${result.model}, cost $${result.costUsd.toFixed(6)}`,
      );
      if (result.traceId) console.warn(`  Langfuse trace: ${result.traceId}`);
    } catch (err) {
      failures++;
      console.error(`${label}: failed. ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (failures === ROLES.length)
    console.error("Is the worker running (pnpm dev), and is the database migrated (pnpm db:migrate)?");
  if (skipped === ROLES.length)
    console.error("No model API keys are set. Add GEMINI_API_KEY (free) to .env; see docs/workers.md.");
} finally {
  // Connections passed in are ours to close; BullMQ leaves them open.
  await queue.close();
  await events.close();
  await Promise.all([connection.quit(), eventsConnection.quit()]);
}
// Skipped roles (no API key yet) are fine; it fails only if a call failed or nothing could be tested.
process.exitCode = failures > 0 || skipped === ROLES.length ? 1 : 0;
