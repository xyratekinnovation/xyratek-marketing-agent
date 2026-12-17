import { type Database, schema, withWorkspace } from "@xyratek/db";
import { gte, sql } from "drizzle-orm";
import type { CallRecord, CallStore } from "./types.js";

/** Stores call records in model_calls, inside the call's workspace (row-level security applies). */
export class DbCallStore implements CallStore {
  constructor(private readonly db: Database) {}

  async record(call: CallRecord) {
    await withDbErrors("save the model call record", () =>
      withWorkspace(this.db, call.workspaceId, (tx) =>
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
      ),
    );
  }

  async monthToDateMicroUsd(workspaceId: string) {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [row] = await withDbErrors("read this month's model spend", () =>
      withWorkspace(this.db, workspaceId, (tx) =>
        tx
          .select({ total: sql<string>`coalesce(sum(${schema.modelCalls.costMicroUsd}), 0)` })
          .from(schema.modelCalls)
          .where(gte(schema.modelCalls.createdAt, monthStart)),
      ),
    );
    return Number(row?.total ?? 0);
  }
}

/**
 * Database errors from Drizzle carry the whole SQL query in their message and the real reason in
 * their cause. Rethrow with the reason first, and a hint when the table is missing.
 */
async function withDbErrors<T>(action: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const cause = (err as { cause?: { message?: string; code?: string } }).cause;
    const reason = cause?.message ?? (err instanceof Error ? err.message.split("\n")[0] : String(err));
    // 42P01 = undefined_table: the database is behind the code.
    const hint = cause?.code === "42P01" ? " Run pnpm db:migrate." : "";
    throw new Error(`Could not ${action}: ${reason}.${hint}`, { cause: err });
  }
}
