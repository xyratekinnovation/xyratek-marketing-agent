import { pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./access.js";
import { createdAt, id, workspaceIsolation } from "./common.js";
import { suppressionKind } from "./enums.js";
import { citext } from "./types.js";

/** Never contact these emails or domains. Checked before every send (compliance gate, Phase 2). */
export const suppressions = pgTable(
  "suppressions",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    kind: suppressionKind("kind").notNull(),
    value: citext("value").notNull(),
    reason: text("reason").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("suppressions_workspace_kind_value").on(t.workspaceId, t.kind, t.value),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();
