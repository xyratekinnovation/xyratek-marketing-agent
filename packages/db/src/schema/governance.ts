import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./access.js";
import { createdAt, id, workspaceIsolation } from "./common.js";
import { actorType } from "./enums.js";

/**
 * Append-only record of every write, export, approval and send.
 * A database trigger (migration 0001) rejects UPDATE and DELETE on this table.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actorType: actorType("actor_type").notNull(),
    /** User id, agent name or "system". */
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_workspace_created").on(t.workspaceId, t.createdAt), workspaceIsolation(t.workspaceId)],
).enableRLS();
