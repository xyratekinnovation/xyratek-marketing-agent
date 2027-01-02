import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users, workspaces } from "./access.js";
import { createdAt, id, updatedAt, workspaceIsolation } from "./common.js";
import {
  campaignLeadStatus,
  campaignStatus,
  country,
  messageStatus,
  offer,
  replyKind,
  replySort,
  tier,
} from "./enums.js";
import { icps } from "./offer.js";
import { companies, contacts } from "./prospects.js";
import { leads } from "./qualification.js";

/** One step of a campaign's sequence: on which day after the first email, by which channel, and its goal. */
export type CampaignStep = { day: number; channel: "email" | "linkedin_task"; goal: string };

/** The strategist agent's suggestion for a campaign. Public data only: brands, never people. */
export type CampaignPlan = {
  summary: string;
  suggestedSteps: CampaignStep[];
  warnings: string[];
};

/** One offer, sent to one chosen group of brands, with a set sequence. Created as a draft. */
export const campaigns = pgTable(
  "campaigns",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    offer: offer("offer").notNull(),
    /** The ideal customer profile the audience was chosen by; null means any brand scored for the offer. */
    icpId: uuid("icp_id").references(() => icps.id, { onDelete: "set null" }),
    countries: country("countries").array().notNull(),
    tiers: tier("tiers").array().notNull(),
    /** Empty means every category. */
    categories: text("categories")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    steps: jsonb("steps").$type<CampaignStep[]>().notNull(),
    dailyCap: integer("daily_cap").notNull().default(15),
    status: campaignStatus("status").notNull().default("draft"),
    plan: jsonb("plan").$type<CampaignPlan>(),
    /** "ok", or "rules" when the strategist worked without AI. */
    planStatus: text("plan_status"),
    /** Rules version plus model, e.g. "rules-v1+gemini-3.1-flash-lite". */
    planModel: text("plan_model"),
    planRequestedAt: timestamp("plan_requested_at", { withTimezone: true }),
    /** Someone pressed "Write first emails": the drafting agent keeps about two days of drafts ready. */
    draftsRequestedAt: timestamp("drafts_requested_at", { withTimezone: true }),
    plannedAt: timestamp("planned_at", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("campaigns_daily_cap_range", sql`${t.dailyCap} between 1 and 200`),
    index("campaigns_workspace_status").on(t.workspaceId, t.status),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();

/** A brand chosen for a campaign, in the order to contact them, with the strategist's angle. */
export const campaignLeads = pgTable(
  "campaign_leads",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    /** 1 is contacted first. */
    position: integer("position").notNull(),
    /** The fit score for the campaign's offer when the brand was chosen. */
    score: smallint("score").notNull(),
    /** One line on what to lead with for this brand, from the strategist. Public facts only. */
    angle: text("angle"),
    status: campaignLeadStatus("status").notNull().default("planned"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("campaign_leads_campaign_company").on(t.campaignId, t.companyId),
    index("campaign_leads_company").on(t.companyId),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();

/**
 * A mailbox emails are sent from, connected by an admin with Google sign-in. The refresh token is encrypted
 * with MAILBOX_TOKEN_KEY (AES-256-GCM); without that key it cannot be read, so a copy of the database alone
 * cannot send mail.
 */
export const mailboxes = pgTable(
  "mailboxes",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("gmail"),
    email: text("email").notNull(),
    /** The name shown as the sender. */
    displayName: text("display_name").notNull(),
    refreshTokenEnc: text("refresh_token_enc").notNull(),
    /** "connected", or "error" when Google refused (for example the access was removed): reconnect. */
    status: text("status").notNull().default("connected"),
    /** First emails this mailbox may send in 24 hours (the lower of this and SENDING_DAILY_LIMIT applies). */
    dailyLimit: integer("daily_limit").notNull().default(15),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    /** Replies and bounces are read up to here (PR 24). */
    inboxCheckedAt: timestamp("inbox_checked_at", { withTimezone: true }),
    /** The last problem in words; never a token or a message. */
    lastError: text("last_error"),
    /** An admin asked for a test email to the mailbox itself (PR 25); the sender sends it within a minute. */
    testRequestedAt: timestamp("test_requested_at", { withTimezone: true }),
    testSentAt: timestamp("test_sent_at", { withTimezone: true }),
    connectedByUserId: uuid("connected_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("mailboxes_workspace_email").on(t.workspaceId, t.email),
    check("mailboxes_daily_limit_range", sql`${t.dailyLimit} between 1 and 50`),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();

/** A finding an email is based on, with the page it came from. */
export type MessageCitation = { signalId: string; label: string; sourceUrl: string };

/**
 * One email to one person at a brand, for one step of a campaign. The template holds placeholders such as
 * {first_name}; the AI only ever sees and writes the template. Code fills in the person's details.
 */
export const messages = pgTable(
  "messages",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    campaignLeadId: uuid("campaign_lead_id")
      .notNull()
      .references(() => campaignLeads.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    /** Null only when skipped for want of a contact. */
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    /** Index into the campaign's steps; 0 is the first email. */
    step: smallint("step").notNull(),
    status: messageStatus("status").notNull().default("drafted"),
    subjectTemplate: text("subject_template").notNull().default(""),
    bodyTemplate: text("body_template").notNull().default(""),
    /** The template with the person's details filled in: what would be sent. */
    subject: text("subject").notNull().default(""),
    body: text("body").notNull().default(""),
    citations: jsonb("citations").$type<MessageCitation[]>().notNull().default([]),
    /** Things a reviewer should look at, in words. */
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    /** "template-v1", or "drafts-v1+<model>" when AI wrote it. */
    model: text("model").notNull(),
    /** Who approved or rejected it, and when. Nothing is sent without this (AGENTS.md rule 5). */
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    /** Why it was rejected: wrong_facts, wrong_person, tone, not_a_fit, do_not_contact or other. */
    reviewReason: text("review_reason"),
    /** The reviewer's words. May name people: never sent to AI or written to the audit log. */
    reviewNote: text("review_note"),
    /** A person changed the subject or body before approving. */
    edited: boolean("edited").notNull().default(false),
    /** When it went out (PR 23). The compliance gate counts these for the daily limits. */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** The mailbox it went out from, and Gmail's ids for it (to find replies in PR 24). */
    mailboxId: uuid("mailbox_id").references(() => mailboxes.id, { onDelete: "set null" }),
    providerMessageId: text("provider_message_id"),
    providerThreadId: text("provider_thread_id"),
    /** The Message-ID header we set, so replies can be matched. */
    rfcMessageId: text("rfc_message_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("messages_campaign_lead_step").on(t.campaignLeadId, t.step),
    index("messages_campaign_status").on(t.campaignId, t.status),
    index("messages_company").on(t.companyId),
    index("messages_workspace_sent").on(t.workspaceId, t.sentAt),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();

/**
 * An admin's confirmation that a country's sending rules were checked (for example by a privacy lawyer).
 * The compliance gate sends nothing to a country without one. Deleting it stops sending there again.
 */
export const countryApprovals = pgTable(
  "country_approvals",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    country: country("country").notNull(),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Who checked the rules and what they said, in the admin's words. */
    note: text("note").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("country_approvals_workspace_country").on(t.workspaceId, t.country),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();

/**
 * An email that came back in a thread we started: a reply, an out-of-office, a bounce or an opt-out. Only
 * emails in our own threads are stored; the rest of the mailbox is never read into the app. The text may hold
 * a person's details: it never goes to AI, the audit log or error reports.
 */
export const replies = pgTable(
  "replies",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** Our email it answers. */
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    mailboxId: uuid("mailbox_id").references(() => mailboxes.id, { onDelete: "set null" }),
    /** Gmail's id for the incoming email; stops it being stored twice. */
    providerMessageId: text("provider_message_id").notNull(),
    providerThreadId: text("provider_thread_id").notNull(),
    kind: replyKind("kind").notNull(),
    fromEmail: text("from_email").notNull(),
    subject: text("subject").notNull().default(""),
    /** The new text only, without the quoted email, up to 20,000 characters. */
    bodyText: text("body_text").notNull().default(""),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    /** How a person sorted it; null until then (bounces and auto-replies need no sorting). */
    sortedAs: replySort("sorted_as"),
    sortedByUserId: uuid("sorted_by_user_id").references(() => users.id, { onDelete: "set null" }),
    sortedAt: timestamp("sorted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("replies_workspace_provider_message").on(t.workspaceId, t.providerMessageId),
    index("replies_workspace_received").on(t.workspaceId, t.receivedAt),
    index("replies_company").on(t.companyId),
    workspaceIsolation(t.workspaceId),
  ],
).enableRLS();
