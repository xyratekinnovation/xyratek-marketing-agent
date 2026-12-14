import { sql } from "drizzle-orm";
import { pgPolicy, pgRole, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * The role the application acts as inside workspace transactions (see withWorkspace).
 * It cannot log in; connections switch to it with SET LOCAL ROLE, so row-level security applies.
 */
export const appRole = pgRole("xyratek_app", { createRole: false, createDb: false, inherit: true });

/** The workspace set for the current transaction, or NULL when none is set (which then matches no rows). */
export const currentWorkspace = sql`nullif(current_setting('app.workspace_id', true), '')::uuid`;

export const id = () => uuid("id").primaryKey().defaultRandom();
export const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
export const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** Rows are visible to, and writable by, the app role only inside their own workspace. */
export const workspaceIsolation = (column: { name: string }) =>
  pgPolicy("workspace_isolation", {
    as: "permissive",
    for: "all",
    to: appRole,
    using: sql`${sql.identifier(column.name)} = ${currentWorkspace}`,
    withCheck: sql`${sql.identifier(column.name)} = ${currentWorkspace}`,
  });
