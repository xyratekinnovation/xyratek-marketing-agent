import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index.js";

export type Database = PostgresJsDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Opens a connection pool. Call `close()` when a script finishes. */
export function createDb(url: string, options: { max?: number } = {}) {
  const client = postgres(url, { max: options.max ?? 10, onnotice: () => {} });
  const db = drizzle(client, { schema });
  return { db, close: () => client.end() };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs `fn` in a transaction scoped to one workspace. Inside it the connection acts as the
 * xyratek_app role, so row-level security hides every row from other workspaces and rejects
 * writes into them. All application reads and writes of workspace data go through this.
 */
export async function withWorkspace<T>(db: Database, workspaceId: string, fn: (tx: Transaction) => Promise<T>) {
  if (!UUID.test(workspaceId)) throw new Error(`withWorkspace: "${workspaceId}" is not a workspace id`);
  return db.transaction(async (tx) => {
    await scopeToWorkspace(tx, workspaceId);
    return fn(tx);
  });
}

/**
 * Switches an open transaction to the app role and one workspace, for code that must first do
 * owner-level work in the same transaction (for example, creating the workspace itself).
 */
export async function scopeToWorkspace(tx: Transaction, workspaceId: string) {
  if (!UUID.test(workspaceId)) throw new Error(`scopeToWorkspace: "${workspaceId}" is not a workspace id`);
  await tx.execute(sql`set local role xyratek_app`);
  await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`);
}
