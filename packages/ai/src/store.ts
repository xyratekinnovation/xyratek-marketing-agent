import { type Database, schema, withWorkspace } from "@xyratek/db";
import { gte, sql } from "drizzle-orm";
import type { CallRecord, CallStore } from "./types.js";

/** Stores call records in model_calls, inside the call's workspace (row-level security applies). */
export class DbCallStore implements CallStore {
  constructor(private readonly db: Database) {}

  async record(call: CallRecord) {
    await withWorkspace(this.db, call.workspaceId, (tx) =>
      tx.insert(schema.modelCalls).values({
        workspaceId: call.workspaceId,
        purpose: call.purpose,
        agent: call.agent,
        provider: call.provider,
        model: call.model,
        dataClass: call.dataClass,
        status: call.status,
        inputTokens: call.usage.inputTokens,
        outputTokens: call.usage.outputTokens,
        cacheReadTokens: call.usage.cacheReadTokens,
        cacheWriteTokens: call.usage.cacheWriteTokens,
        costMicroUsd: call.costMicroUsd,
        latencyMs: call.latencyMs,
        error: call.error,
        traceId: call.traceId,
        jobId: call.jobId,
      }),
    );
  }

  async monthToDateMicroUsd(workspaceId: string) {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [row] = await withWorkspace(this.db, workspaceId, (tx) =>
      tx
        .select({ total: sql<string>`coalesce(sum(${schema.modelCalls.costMicroUsd}), 0)` })
        .from(schema.modelCalls)
        .where(gte(schema.modelCalls.createdAt, monthStart)),
    );
    return Number(row?.total ?? 0);
  }
}
