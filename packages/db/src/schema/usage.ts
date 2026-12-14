import { bigint, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./access.js";
import { createdAt, id, workspaceIsolation } from "./common.js";
import { dataClass, modelCallStatus, modelProvider } from "./enums.js";

/**
 * One row per model call made through the model gateway: what it cost, what it was for and how it went.
 * Feeds the agent console, the monthly budget check and cost reports. Prompts and outputs are not
 * stored here (they can hold personal data); the Langfuse trace has them when tracing is on.
 */
export const modelCalls = pgTable(
  "model_calls",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** What the call was for, e.g. "smoke_test", "company_research". */
    purpose: text("purpose").notNull(),
    /** Agent that made the call, if any. */
    agent: text("agent"),
    provider: modelProvider("provider").notNull(),
    model: text("model").notNull(),
    dataClass: dataClass("data_class").notNull(),
    status: modelCallStatus("status").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    /** Cost in millionths of a US dollar, so sums stay exact. */
    costMicroUsd: bigint("cost_micro_usd", { mode: "number" }).notNull().default(0),
    latencyMs: integer("latency_ms"),
    /** Short reason when status is error or refused. Never contains prompt text. */
    error: text("error"),
    /** Langfuse / OpenTelemetry trace id, when tracing is on. */
    traceId: text("trace_id"),
    /** BullMQ job id, when the call ran in a worker. */
    jobId: text("job_id"),
    createdAt: createdAt(),
  },
  (t) => [index("model_calls_workspace_created").on(t.workspaceId, t.createdAt), workspaceIsolation(t.workspaceId)],
).enableRLS();
