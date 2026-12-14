// Sends one model-smoke-test job and waits for the running worker to finish it.
// Usage: start the workers (pnpm dev), then run `pnpm smoke` in another terminal.
import { SAMPLE_WORKSPACE_ID } from "@xyratek/db";
import { Queue, QueueEvents } from "bullmq";
import { redis } from "./connections.js";
import { env } from "./env.js";
import { DEFAULT_JOB_OPTIONS, type JobTypes, QUEUE_PREFIX, QUEUES } from "./queues.js";

const connection = redis();
const eventsConnection = redis();
const queue = new Queue(QUEUES.system, { connection, prefix: QUEUE_PREFIX });
const events = new QueueEvents(QUEUES.system, { connection: eventsConnection, prefix: QUEUE_PREFIX });

try {
  await events.waitUntilReady();
  const data: JobTypes["model-smoke-test"]["data"] = { workspaceId: env.DEV_WORKSPACE_ID ?? SAMPLE_WORKSPACE_ID };
  const job = await queue.add("model-smoke-test", data, { ...DEFAULT_JOB_OPTIONS, attempts: 1 });
  console.warn(`Queued job ${job.id}; waiting for a worker (start one with pnpm dev)...`);
  const result = (await job.waitUntilFinished(events, 60_000)) as JobTypes["model-smoke-test"]["result"];
  console.warn(`Claude answered "${result.text}" using ${result.model} for $${result.costUsd.toFixed(6)}.`);
  console.warn(result.traceId ? `Langfuse trace: ${result.traceId}` : "Tracing is off (no Langfuse keys).");
  process.exitCode = 0;
} catch (err) {
  console.error(`Smoke test failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  // Connections passed in are ours to close; BullMQ leaves them open.
  await queue.close();
  await events.close();
  await Promise.all([connection.quit(), eventsConnection.quit()]);
}
