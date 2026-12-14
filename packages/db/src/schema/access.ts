import { citext } from "./types.js";
import { pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, workspaceIsolation } from "./common.js";
import { membershipRole } from "./enums.js";

/** A workspace is one business using the platform: Xyratek first, client brands later. */
export const workspaces = pgTable(
  "workspaces",
  {
    id: id(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [workspaceIsolation(t.id)],
).enableRLS();

/** People who sign in. Global: one person can belong to several workspaces. */
export const users = pgTable("users", {
  id: id(),
  email: citext("email").notNull().unique(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: membershipRole("role").notNull().default("viewer"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("memberships_workspace_user").on(t.workspaceId, t.userId), workspaceIsolation(t.workspaceId)],
).enableRLS();
