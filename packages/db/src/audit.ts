// Writes to the append-only audit log (migration 0001 blocks updates and deletes).
// Record what changed and who changed it; never prompts, message bodies or a person's details.
import type { Transaction } from "./client.js";
import * as s from "./schema/index.js";

export interface AuditEntry {
  workspaceId: string;
  actorType: "user" | "agent" | "system";
  /** User id, agent name or "system". */
  actorId: string;
  /** Dotted verb, e.g. "service.updated", "icp.created". */
  action: string;
  entityType?: string;
  entityId?: string;
  data?: Record<string, unknown>;
}

/** Adds an audit entry in the same transaction as the change it records. */
export async function recordAudit(tx: Transaction, entry: AuditEntry) {
  await tx.insert(s.auditLog).values({
    workspaceId: entry.workspaceId,
    actorType: entry.actorType,
    actorId: entry.actorId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    data: entry.data ?? {},
  });
}
