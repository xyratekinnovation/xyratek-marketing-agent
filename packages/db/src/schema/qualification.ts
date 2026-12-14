import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, smallint, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users, workspaces } from "./access.js";
import { createdAt, id, updatedAt, workspaceIsolation } from "./common.js";
import { leadStatus, offer, tier } from "./enums.js";
import { icps } from "./offer.js";
import { companies } from "./prospects.js";

/** A company being worked for one ICP. */
export const leads = pgTable(
  "leads",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    icpId: uuid("icp_id").references(() => icps.id, { onDelete: "set null" }),
    status: leadStatus("status").notNull().default("discovered"),
    tier: tier("tier"),
    recommendedOffer: offer("recommended_offer"),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("leads_workspace_company_icp").on(t.workspaceId, t.companyId, t.icpId),
    index("leads_workspace_status").on(t.workspaceId, t.status),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();

export type ScoreReason = { text: string; signalId?: string };

/** One fit score per offer per scoring run. Versioned, never overwritten, so runs can be compared. */
export const leadScores = pgTable(
  "lead_scores",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    offer: offer("offer").notNull(),
    score: smallint("score").notNull(),
    reasons: jsonb("reasons").$type<ScoreReason[]>().notNull().default([]),
    /** Rules version plus model, e.g. "rules-v1+claude-sonnet-5-5". */
    modelVersion: text("model_version").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("lead_scores_score_range", sql`${t.score} between 0 and 100`),
    index("lead_scores_lead_offer").on(t.leadId, t.offer, t.createdAt),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();
